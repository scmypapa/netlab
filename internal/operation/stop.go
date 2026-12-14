package operation

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"netlab.local/core/api"
	"netlab.local/core/db/queries"
	"netlab.local/core/internal/environment"
)

// Targets are the immutable scope of the original operation. A retry authorizes
// at most a subset; it must not rewrite the original denominator or reservations.
type stopAttempt struct {
	Observed   map[string]time.Time `json:"observed,omitempty"`
	RetryIDs   []string             `json:"retryIds,omitempty"`
	Dispatched bool                 `json:"dispatched,omitempty"`
}

func beginStop(actual []queries.RuntimeAsset) *stopAttempt {
	attempt := &stopAttempt{Observed: make(map[string]time.Time, len(actual))}
	for _, a := range actual {
		if a.Current && a.ObservedAt.Valid {
			attempt.Observed[a.InstanceID] = a.ObservedAt.Time
		}
	}
	return attempt
}

// Compare a node with its own previous observation, never with the controller's
// wall clock. JSON timestamps are rounded to microseconds by PostgreSQL.
func (p *Payload) stopEvidence(a queries.ListRuntimeAssetStatesRow, r api.ExecutionResult) bool {
	if a.Error != "" || !a.ObservedAt.Valid || a.ObservedAt.Time.IsZero() {
		return false
	}
	at := a.ObservedAt.Time
	if p.Stop != nil {
		if baseline, ok := p.Stop.Observed[a.InstanceID]; ok {
			if !at.After(baseline) {
				return false
			}
			if r.InstanceId == "" {
				return true // a later event from the same instance
			}
		}
	}
	// A legacy operation without a baseline needs a matching receipt.
	if r.AssetId != a.AssetID || r.InstanceId != a.InstanceID || r.NodeId == nil || *r.NodeId != a.NodeID ||
		(r.EnvironmentId != nil && *r.EnvironmentId != a.EnvironmentID) || r.ObservedAt.IsZero() {
		return false
	}
	// PostgreSQL can round a half-microsecond tie in either direction.
	delta := at.Sub(r.ObservedAt)
	return delta > time.Microsecond/2 || (delta >= -time.Microsecond/2 && r.Error == nil && r.State == a.State)
}

func owns(t Target, a queries.ListRuntimeAssetStatesRow, env string) bool {
	return a.Current && a.EnvironmentID == env && a.AssetID == t.Execution.Asset.Id &&
		a.InstanceID != "" && a.InstanceID == t.Execution.InstanceId && a.NodeID != "" && a.NodeID == t.NodeID
}

func (p *Payload) stopProgress(op queries.Operation, current map[string]queries.ListRuntimeAssetStatesRow, retry bool) api.StopProgress {
	progress := api.StopProgress{OperationId: op.ID, ConfirmedAssetIds: []string{}, PendingAssetIds: []string{}, RetryAssetIds: []string{}}
	scope := make(map[string]Target, len(p.Targets))
	for _, t := range p.Targets {
		id := t.Execution.Asset.Id
		if op.AssetID == nil || *op.AssetID == id {
			scope[id] = t
		}
	}
	// A lost runtime row must not shrink a six-asset stop to "5/5".
	if p.BeforeSpec != nil {
		for _, a := range p.BeforeSpec.Assets {
			if _, ok := scope[a.Id]; !ok && (op.AssetID == nil || *op.AssetID == a.Id) {
				scope[a.Id] = Target{}
			}
		}
	}
	receipts := make(map[string]api.ExecutionResult, len(p.Results))
	for _, r := range p.Results {
		receipts[r.InstanceId] = r
	}
	for id, t := range scope {
		a := current[id]
		if op.EnvironmentID != nil && owns(t, a, *op.EnvironmentID) && p.stopEvidence(a, receipts[a.InstanceID]) {
			if matches(a.State, "stopped") {
				progress.ConfirmedAssetIds = append(progress.ConfirmedAssetIds, id)
				continue
			}
			if retry && (a.State == "running" || a.State == "suspended") {
				progress.RetryAssetIds = append(progress.RetryAssetIds, id)
			}
		}
		progress.PendingAssetIds = append(progress.PendingAssetIds, id)
	}
	slices.Sort(progress.ConfirmedAssetIds)
	slices.Sort(progress.PendingAssetIds)
	slices.Sort(progress.RetryAssetIds)
	return progress
}

func stopMayRetry(op queries.Operation, env queries.Environment) bool {
	return op.Kind == "stop" && op.State == "failed" && (op.Phase == "control" || op.Phase == "settle") &&
		op.EnvironmentID != nil && *op.EnvironmentID == env.ID && env.OperationID != nil && *env.OperationID == op.ID &&
		op.ExpectedRevision == env.Revision && env.Status != "destroyed"
}

// StopProgress is returned only for the current operation, after the caller has
// checked read access and (separately) the permission to retry.
func StopProgress(op queries.Operation, env queries.Environment, current map[string]queries.ListRuntimeAssetStatesRow, mayRetry bool) (*api.StopProgress, error) {
	if op.Kind != "stop" || op.EnvironmentID == nil || *op.EnvironmentID != env.ID || env.OperationID == nil || *env.OperationID != op.ID || op.Phase == "queued" {
		return nil, nil
	}
	var p Payload
	if err := json.Unmarshal(op.Payload, &p); err != nil {
		return nil, err
	}
	progress := p.stopProgress(op, current, mayRetry && stopMayRetry(op, env))
	if len(progress.ConfirmedAssetIds)+len(progress.PendingAssetIds) == 0 {
		return nil, nil
	}
	return &progress, nil
}

func (p *Payload) planStopRetry(op queries.Operation, env queries.Environment, rows []queries.ListRuntimeAssetStatesRow, request *api.StopRetryRequest) error {
	if !stopMayRetry(op, env) {
		return environment.ErrConflict
	}
	progress := p.stopProgress(op, environment.CurrentInstances(rows), true)
	if request != nil {
		// Compare only. Never use client-provided IDs as execution targets.
		expected := slices.Clone(request.ExpectedAssetIds)
		slices.Sort(expected)
		if !slices.Equal(expected, progress.RetryAssetIds) {
			return environment.ErrConflict
		}
	}
	if len(progress.PendingAssetIds) == 0 {
		return environment.Invalid("已确认全部停止，无需重试")
	}
	if len(progress.RetryAssetIds) == 0 {
		return environment.Invalid("尚无可确认仍在运行的目标，请先核对状态")
	}
	if p.Stop == nil {
		p.Stop = &stopAttempt{}
	}
	p.Stop.RetryIDs = progress.RetryAssetIds
	p.Stop.Dispatched = false
	return nil
}

func (p *Payload) stopSubset(ids []string) []Target {
	allowed := make(map[string]bool, len(ids))
	for _, id := range ids {
		allowed[id] = true
	}
	var subset []Target
	for _, t := range p.Targets {
		if allowed[t.Execution.Asset.Id] {
			subset = append(subset, t)
		}
	}
	return subset
}

func (w Worker) stopSnapshot(ctx context.Context, op *queries.Operation, p *Payload) (api.StopProgress, error) {
	rows, err := w.Queries.ListRuntimeAssetStates(ctx, *op.EnvironmentID)
	if err != nil {
		return api.StopProgress{}, fmt.Errorf("%w: %v", errPersistence, err)
	}
	return p.stopProgress(*op, environment.CurrentInstances(rows), true), nil
}

// A probe may run after a lease handoff or a lost reply. Read only the same
// instances, retain cleanup errors, and require fresh evidence on each node's
// own clock before treating its answer as a new observation.
func (w Worker) stopProbes(ctx context.Context, env string, requested []Target) ([]Target, map[string]time.Time, error) {
	rows, err := w.Queries.ListRuntimeAssetStates(ctx, env)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %v", errPersistence, err)
	}
	current := environment.CurrentInstances(rows)
	probes := make([]Target, 0, len(requested))
	after := make(map[string]time.Time, len(requested))
	for _, target := range requested {
		a := current[target.Execution.Asset.Id]
		if !owns(target, a, env) || (matches(a.State, "stopped") && a.Error != "") {
			continue
		}
		probes = append(probes, target)
		if a.ObservedAt.Valid {
			after[a.InstanceID] = a.ObservedAt.Time
		}
	}
	return probes, after, nil
}

// An inspection may remove a target, never add one. Require a positive, clean
// reply for the original instance on this pass, not just a cached running state.
func (p *Payload) retryTargets(progress api.StopProgress, inspected []api.ExecutionResult) []Target {
	running := make(map[string]bool, len(inspected))
	for _, r := range inspected {
		if r.Error == nil && (r.State == "running" || r.State == "suspended") {
			running[r.InstanceId] = true
		}
	}
	eligible := make(map[string]bool, len(progress.RetryAssetIds))
	for _, id := range progress.RetryAssetIds {
		eligible[id] = true
	}
	return slices.DeleteFunc(p.stopSubset(p.Stop.RetryIDs), func(t Target) bool {
		return !eligible[t.Execution.Asset.Id] || !running[t.Execution.InstanceId]
	})
}

func (w Worker) stopControl(ctx context.Context, op *queries.Operation, p *Payload) error {
	targets := p.Targets
	if p.Stop == nil || p.Stop.Dispatched {
		// A previous lease holder may have sent the command and died before
		// recording a reply. Inspect only. A fresh user action can retry later.
		progress, err := w.stopSnapshot(ctx, op, p)
		if err != nil {
			return err
		}
		_, err = w.batch(ctx, op, p, api.NodePlanPhaseInspect, p.stopSubset(progress.PendingAssetIds))
		return err
	}
	if len(p.Stop.RetryIDs) > 0 {
		progress, err := w.stopSnapshot(ctx, op, p)
		if err != nil {
			return err
		}
		// An offline, replaced or already stopped instance is no longer eligible.
		candidates := p.stopSubset(p.Stop.RetryIDs)
		eligible := make(map[string]bool, len(progress.RetryAssetIds))
		for _, id := range progress.RetryAssetIds {
			eligible[id] = true
		}
		candidates = slices.DeleteFunc(candidates, func(t Target) bool { return !eligible[t.Execution.Asset.Id] })
		inspected, err := w.batch(ctx, op, p, api.NodePlanPhaseInspect, candidates)
		if err != nil {
			return err
		}
		progress, err = w.stopSnapshot(ctx, op, p)
		if err != nil {
			return err
		}
		targets = p.retryTargets(progress, inspected)
	}
	p.Stop.Dispatched = true
	if err := w.phase(ctx, op, p, "control"); err != nil {
		return err
	}
	results, err := w.batch(ctx, op, p, api.NodePlanPhaseStop, targets)
	if errors.Is(err, errPersistence) || ctx.Err() != nil {
		return err
	}
	// A timeout or lost reply is ambiguous. Probe once, never issue another
	// shutdown and never overwrite a cleanup error on an already stopped guest.
	remaining := make(map[string]bool, len(targets))
	for _, t := range targets {
		remaining[t.Execution.InstanceId] = true
	}
	for _, r := range results {
		if matches(r.State, "stopped") {
			delete(remaining, r.InstanceId)
		}
	}
	if len(remaining) > 0 {
		probe := slices.DeleteFunc(slices.Clone(targets), func(t Target) bool { return !remaining[t.Execution.InstanceId] })
		_, probeErr := w.batch(ctx, op, p, api.NodePlanPhaseInspect, probe)
		err = errors.Join(err, probeErr)
	}
	return err
}

// Finish stop status and task in the same transaction. The final lease CAS in
// FinishOperation rolls both back if a new worker has taken over.
func finishStop(ctx context.Context, q *queries.Queries, op queries.Operation, p *Payload, detail *string) (*string, error) {
	locked, err := q.LockOperation(ctx, op.ID)
	if err != nil {
		return nil, err
	}
	if locked.State != "running" || locked.LeaseOwner == nil || op.LeaseOwner == nil || *locked.LeaseOwner != *op.LeaseOwner {
		return nil, errPersistence
	}
	env, err := q.LockEnvironment(ctx, *op.EnvironmentID)
	if err != nil {
		return nil, err
	}
	if env.OperationID == nil || *env.OperationID != op.ID {
		return nil, errPersistence
	}
	rows, err := q.ListRuntimeAssetStates(ctx, env.ID)
	if err != nil {
		return nil, err
	}
	current := environment.CurrentInstances(rows)
	status := environment.RuntimeStatus(current, p.Spec.Assets)
	if len(current) == 0 && env.AppliedSpec == nil {
		status = "draft"
	}
	progress := p.stopProgress(op, current, false)
	if n := len(progress.PendingAssetIds); n > 0 {
		if status == "stopped" {
			status = "unknown"
		}
		if detail == nil {
			message := fmt.Sprintf("还有 %d 个实例未确认停止，请核对当前状态", n)
			detail = &message
		}
	}
	liveError := detail
	if len(progress.ConfirmedAssetIds) > 0 && len(progress.PendingAssetIds) == 0 && (op.Phase == "control" || op.Phase == "settle") {
		liveError = nil
	}
	return detail, q.SetEnvironmentState(ctx, queries.SetEnvironmentStateParams{ID: env.ID, Status: status, Error: liveError})
}
