package operation

import (
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"netlab.local/core/api"
	"netlab.local/core/db/queries"
	"netlab.local/core/internal/environment"
)

func stopFixture(t *testing.T) (Payload, queries.Operation, queries.Environment, []queries.ListRuntimeAssetStatesRow) {
	t.Helper()
	ambient := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	env := queries.Environment{ID: "orders", Revision: 7, Status: "unknown"}
	op := queries.Operation{ID: "stop-one", EnvironmentID: &env.ID, ExpectedRevision: env.Revision, State: "failed", Kind: "stop", Phase: "control"}
	env.OperationID = &op.ID
	p := Payload{BeforeSpec: &api.EnvironmentSpec{}}
	var previous []queries.RuntimeAsset
	var rows []queries.ListRuntimeAssetStatesRow
	for _, id := range []string{"app-01", "web-01", "web-02", "queue-01", "db-01", "db-02"} {
		node, state := "kvm-a", "stopped"
		if id == "db-02" {
			node, state = "kvm-b", "stopping"
		}
		asset := api.Asset{Id: id, Name: id}
		instance := "inst-" + id
		p.BeforeSpec.Assets = append(p.BeforeSpec.Assets, asset)
		p.Targets = append(p.Targets, Target{NodeID: node, Execution: api.AssetExecution{Asset: asset, InstanceId: instance}})
		previous = append(previous, queries.RuntimeAsset{AssetID: id, NodeID: node, Current: true, InstanceID: instance, ObservedAt: pgtype.Timestamptz{Time: ambient, Valid: true}})
		rows = append(rows, queries.ListRuntimeAssetStatesRow{EnvironmentID: env.ID, AssetID: id, InstanceID: instance, NodeID: node, Current: true, ObservedAt: pgtype.Timestamptz{Time: ambient.Add(time.Second), Valid: true}, State: state})
	}
	p.Stop = beginStop(previous)
	var err error
	if op.Payload, err = json.Marshal(p); err != nil {
		t.Fatal(err)
	}
	return p, op, env, rows
}

func TestStopProgressRequiresEvidence(t *testing.T) {
	for _, tc := range []struct {
		name             string
		edit             func(*queries.ListRuntimeAssetStatesRow)
		confirmed, retry bool
	}{
		{"stopped", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "stopped" }, true, false},
		{"running", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "running" }, false, true},
		{"suspended", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "suspended" }, false, true},
		{"still shutting down", func(a *queries.ListRuntimeAssetStatesRow) {}, false, false},
		{"not observed", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "stopped"; a.ObservedAt.Valid = false }, false, false},
		{"old running", func(a *queries.ListRuntimeAssetStatesRow) {
			a.State = "running"
			a.ObservedAt.Time = a.ObservedAt.Time.Add(-time.Second)
		}, false, false},
		{"retired", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "stopped"; a.Current = false }, false, false},
		{"different instance", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "running"; a.InstanceID = "new" }, false, false},
		{"different node", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "stopped"; a.NodeID = "kvm-a" }, false, false},
		{"different environment", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "running"; a.EnvironmentID = "other" }, false, false},
		{"offline", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "unknown"; a.Error = "offline" }, false, false},
		{"cleanup failed", func(a *queries.ListRuntimeAssetStatesRow) { a.State = "stopped"; a.Error = "cleanup" }, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, op, env, rows := stopFixture(t)
			tc.edit(&rows[5])
			progress, err := StopProgress(op, env, environment.CurrentInstances(rows), true)
			if err != nil || progress == nil || len(progress.ConfirmedAssetIds)+len(progress.PendingAssetIds) != 6 ||
				(len(progress.ConfirmedAssetIds) == 6) != tc.confirmed || slices.Contains(progress.PendingAssetIds, "db-02") == tc.confirmed ||
				slices.Contains(progress.RetryAssetIds, "db-02") != tc.retry {
				t.Fatalf("progress=%+v, err=%v", progress, err)
			}
		})
	}
}

func TestStopScopeAndLegacyReceipts(t *testing.T) {
	p, op, env, rows := stopFixture(t)
	a := &rows[5]
	op.AssetID = &a.AssetID
	a.State = "running"
	progress, err := StopProgress(op, env, environment.CurrentInstances(rows), false)
	if err != nil || progress == nil || len(progress.ConfirmedAssetIds) != 0 || len(progress.PendingAssetIds) != 1 || len(progress.RetryAssetIds) != 0 {
		t.Fatalf("read-only single asset: %+v %v", progress, err)
	}
	op.State = "succeeded"
	progress, err = StopProgress(op, env, environment.CurrentInstances(rows), true)
	if err != nil || progress == nil || len(progress.RetryAssetIds) != 0 {
		t.Fatalf("historical success exposed new retry: %+v %v", progress, err)
	}
	other := "different"
	env.OperationID = &other
	if progress, err = StopProgress(op, env, environment.CurrentInstances(rows), true); err != nil || progress != nil {
		t.Fatalf("old operation: %+v %v", progress, err)
	}
	p.Stop = nil
	if p.stopEvidence(*a, api.ExecutionResult{}) {
		t.Fatal("legacy plan without any receipts is not evidence")
	}
	receipt := api.ExecutionResult{AssetId: a.AssetID, InstanceId: a.InstanceID, NodeId: &a.NodeID, ObservedAt: a.ObservedAt.Time.Add(-250 * time.Nanosecond), State: "running"}
	if !p.stopEvidence(*a, receipt) {
		t.Fatal("PostgreSQL rounds the node timestamp to microseconds")
	}
	receipt.Error = &other
	if p.stopEvidence(*a, receipt) {
		t.Fatal("an errored receipt is not evidence")
	}
	a.ObservedAt.Time = a.ObservedAt.Time.Add(time.Second)
	a.State = "stopped"
	if !p.stopEvidence(*a, receipt) {
		t.Fatal("newer clean observation must supersede failure")
	}
}

func TestStopRetryIsMonotone(t *testing.T) {
	p, op, env, rows := stopFixture(t)
	request := &api.StopRetryRequest{ExpectedAssetIds: []string{"db-02"}}
	if err := p.planStopRetry(op, env, rows, nil); err == nil {
		t.Fatal("legacy request must not retry uncertain state")
	}
	rows[5].State = "running"
	rows[0].State = "running"
	if err := p.planStopRetry(op, env, rows, request); !errors.Is(err, environment.ErrConflict) {
		t.Fatalf("stale confirmation widened to another asset: %v", err)
	}
	rows[0].State = "stopped"
	if err := p.planStopRetry(op, env, rows, request); err != nil {
		t.Fatal(err)
	}
	request.ExpectedAssetIds[0] = "app-01"
	rows[0].State = "running"
	progress := p.stopProgress(op, environment.CurrentInstances(rows), true)
	inspect := []api.ExecutionResult{{InstanceId: rows[5].InstanceID, State: "running"}, {InstanceId: rows[0].InstanceID, State: "running"}}
	retry := p.retryTargets(progress, inspect)
	if len(retry) != 1 || retry[0].Execution.Asset.Id != "db-02" || len(p.Targets) != 6 {
		t.Fatalf("changed scope: %v", retry)
	}
	for _, state := range []string{"stopped", "stopping", "unknown", "crashed", "absent", "restarting"} {
		inspect[0].State = state
		if got := p.retryTargets(progress, inspect); len(got) != 0 {
			t.Fatalf("retried %s", state)
		}
	}
	inspect[0].State = "running"
	rows[5].State = "stopped"
	if got := p.retryTargets(p.stopProgress(op, environment.CurrentInstances(rows), true), inspect); len(got) != 0 {
		t.Fatal("late stop between inspection and dispatch did not shrink the queue")
	}
	rows[0].State = "stopped"
	if err := p.planStopRetry(op, env, rows, nil); err == nil {
		t.Fatal("already stopped was retried")
	}
	rows[5].State = "running"
	env.Revision++
	if err := p.planStopRetry(op, env, rows, nil); !errors.Is(err, environment.ErrConflict) {
		t.Fatal("revision was not rechecked")
	}
}

func TestStopMissingTargetDoesNotShrinkDenominator(t *testing.T) {
	p, op, _, rows := stopFixture(t)
	p.Targets = p.Targets[:5]
	progress := p.stopProgress(op, environment.CurrentInstances(rows[:5]), true)
	if len(progress.ConfirmedAssetIds) != 5 || !slices.Equal(progress.PendingAssetIds, []string{"db-02"}) || len(progress.RetryAssetIds) > 0 {
		t.Fatalf("unexpected progress: %+v", progress)
	}
}
