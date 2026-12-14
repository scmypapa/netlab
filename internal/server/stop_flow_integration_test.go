package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"netlab.local/core/api"
	"netlab.local/core/db/queries"
	"netlab.local/core/internal/access"
	"netlab.local/core/internal/operation"
	"netlab.local/core/internal/transport"
)

// Stop tests use ordinary handler inputs, SQL persistence and the actual worker.
// Only node I/O is simulated, in memory. No VM, node or listener is required.
type orderNodes struct {
	mu        sync.Mutex
	at        time.Time
	remaining string
	commands  []string
	info      *api.NodeInfo
	bindings  []api.NodeServiceBinding
}

func (n *orderNodes) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.Body != nil {
		defer req.Body.Close()
	}
	if req.URL.Path == "/node/v1/info" && req.URL.Host == "kvm-a.invalid" && n.info != nil {
		return orderNodeReply(req, n.info)
	}
	if req.URL.Path != "/node/v1/plans" || (req.URL.Host != "kvm-a.invalid" && req.URL.Host != "kvm-b.invalid") {
		return nil, fmt.Errorf("not a test node: %v", req.URL)
	}
	var plan api.NodePlan
	if err := json.NewDecoder(req.Body).Decode(&plan); err != nil {
		return nil, err
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	n.at = n.at.Add(time.Second)
	var reply api.NodeResult
	if plan.Phase == api.NodePlanPhaseServices && plan.Services != nil {
		n.bindings = slices.Clone(*plan.Services)
		for i := range n.bindings {
			if n.bindings[i].ListenPort == 0 {
				n.bindings[i].ListenPort = 18080
			}
		}
		reply.Services = &n.bindings
	}
	for _, a := range plan.Assets {
		n.commands = append(n.commands, string(plan.Phase)+":"+a.Asset.Id)
		r := api.ExecutionResult{AssetId: a.Asset.Id, InstanceId: a.InstanceId, ObservedAt: n.at, State: "stopped"}
		if n.info != nil {
			if plan.Phase != api.NodePlanPhaseStop && plan.Phase != api.NodePlanPhaseUpdate {
				r.State = "running"
			}
		} else if a.Asset.Id == "db-02" {
			switch plan.Phase {
			case api.NodePlanPhaseStop:
				if n.remaining == "stopping" {
					timeout := "guest has not completed normal shutdown"
					r.State, r.Error = n.remaining, &timeout
				}
			case api.NodePlanPhaseInspect:
				r.State = n.remaining
				r.Execution = &a
			}
		}
		reply.Results = append(reply.Results, r)
	}
	return orderNodeReply(req, reply)
}

func orderNodeReply(req *http.Request, reply any) (*http.Response, error) {
	raw, err := json.Marshal(reply)
	if err != nil {
		return nil, err
	}
	return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(raw)), Request: req}, nil
}

func callLifecycle(t *testing.T, handle endpoint, actor access.Identity, id, method, path, input string, code int, output any) {
	t.Helper()
	req := httptest.NewRequest(method, "/api/v1/"+path, bytes.NewBufferString(input))
	req.SetPathValue("id", id)
	w := httptest.NewRecorder()
	if err := handle(w, req, actor); err != nil {
		writeError(w, req, err)
	}
	if w.Code != code {
		t.Fatalf("%s %s returned %d, want %d: %s", method, path, w.Code, code, w.Body.String())
	}
	if output != nil {
		if err := json.Unmarshal(w.Body.Bytes(), output); err != nil {
			t.Fatal(err)
		}
	}
}

func TestStopFlowWithPostgreSQL(t *testing.T) {
	ctx := context.Background()
	pool := apiTestPool(t, ctx)
	// Exercise a half-microsecond boundary across JSON receipts and PostgreSQL timestamps.
	nodes := &orderNodes{at: time.Date(2026, 1, 1, 0, 0, 0, 500, time.UTC), remaining: "stopping"}
	s := New(pool, &transport.Client{HTTP: &http.Client{Transport: nodes}}, nil)
	admin := access.Identity{Principal: queries.Principal{ID: "operator", Kind: "user", Administrator: true}}
	readonly := access.Identity{Principal: queries.Principal{ID: "observer", Kind: "user"}, Grants: []queries.Grant{{ScopeKind: "environment", ScopeID: "orders", Permissions: []string{"read"}}}}
	ids := []string{"app-01", "web-01", "web-02", "queue-01", "db-01", "db-02"}
	spec := api.EnvironmentSpec{Assets: []api.Asset{}, Networks: []api.Network{}}
	for _, id := range ids {
		spec.Assets = append(spec.Assets, api.Asset{Id: id, Name: id})
	}
	raw, err := json.Marshal(spec)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO nodes(id,name,endpoint,info) VALUES('kvm-a','A','https://kvm-a.invalid','{}'),('kvm-b','B','https://kvm-b.invalid','{}')`); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO environments(id,project_id,name,spec,applied_spec,status,revision) VALUES('orders','default','订单联调',$1,$1,'running',7)`, raw); err != nil {
		t.Fatal(err)
	}
	for _, asset := range spec.Assets {
		node := "kvm-a"
		if asset.Id == "db-02" {
			node = "kvm-b"
		}
		execution := api.AssetExecution{Asset: asset, InstanceId: "inst-" + asset.Id}
		raw, err := json.Marshal(execution)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, `INSERT INTO runtime_assets(environment_id,asset_id,instance_id,node_id,execution,cpu,memory_mib,disk_gib,current,state,observed_at) VALUES('orders',$1,$2,$3,$4,1,512,1,true,'running',$5)`, asset.Id, execution.InstanceId, node, raw, nodes.at); err != nil {
			t.Fatal(err)
		}
	}
	var submitted api.Operation
	callLifecycle(t, s.environmentAction, admin, "orders", "POST", "environments/orders/actions", `{"action":"stop","expectedRevision":7,"clientRequestId":"stop-orders-once"}`, 202, &submitted)
	check := func(actor access.Identity, status string, confirmed int, retry ...string) {
		t.Helper()
		var state api.EnvironmentState
		callLifecycle(t, s.environmentState, actor, "orders", "GET", "environments/orders/state", "", 200, &state)
		p := state.StopProgress
		if state.Status != status || state.Operation == nil || state.Operation.State != "failed" || state.Operation.Retryable != (len(retry) > 0) || p == nil || p.OperationId != submitted.Id ||
			len(p.ConfirmedAssetIds) != confirmed || len(p.PendingAssetIds) != 6-confirmed || !slices.Equal(p.RetryAssetIds, retry) {
			t.Fatalf("state=%s operation=%+v progress=%+v", state.Status, state.Operation, p)
		}
		var record api.Environment
		callLifecycle(t, s.getEnvironment, actor, "orders", "GET", "environments/orders", "", 200, &record)
		if string(record.Status) != state.Status {
			t.Fatalf("environment %s, workbench %s", record.Status, state.Status)
		}
		if actor.Administrator() {
			var list []api.EnvironmentSummary
			var counts api.EnvironmentCounts
			callLifecycle(t, s.listEnvironments, actor, "", "GET", "environments?status="+status, "", 200, &list)
			callLifecycle(t, s.environmentCounts, actor, "", "GET", "environments/summary", "", 200, &counts)
			if len(list) != 1 || list[0].Id != "orders" || string(list[0].Status) != status || counts.Total != 1 || counts.Statuses[status] != 1 {
				t.Fatalf("list=%+v counts=%+v detail=%s", list, counts, status)
			}
		}
		for _, r := range *state.Operation.Results {
			if r.Execution != nil {
				t.Fatal("inspection published guest configuration")
			}
		}
	}
	projection := operation.Service{Pool: pool, Queries: s.Queries}
	observe := func(id, node, state string, offset time.Duration) {
		t.Helper()
		env := "orders"
		nodes.mu.Lock()
		nodes.at = nodes.at.Add(time.Second)
		at := nodes.at.Add(offset)
		nodes.mu.Unlock()
		raw, err := json.Marshal([]api.ExecutionResult{{EnvironmentId: &env, AssetId: id, InstanceId: "inst-" + id, ObservedAt: at, State: state}})
		if err != nil {
			t.Fatal(err)
		}
		affected, err := s.Queries.ApplyNodeObservationEvents(ctx, queries.ApplyNodeObservationParams{NodeID: node, ObservedAt: pgtype.Timestamptz{Time: at, Valid: true}, Results: raw})
		if err != nil {
			t.Fatal(err)
		}
		if offset < 0 && len(affected) != 0 {
			t.Fatal("old observation emitted a new projection")
		}
		if err = projection.ReconcileStops(ctx, affected); err != nil {
			t.Fatal(err)
		}
	}
	retry := func(actor access.Identity, body string, status int) {
		t.Helper()
		callLifecycle(t, s.retryOperation, actor, submitted.Id, "POST", "operations/"+submitted.Id+"/retry", body, status, nil)
	}
	runLifecycle(t, ctx, s, submitted.Id)
	check(admin, "unknown", 5)
	retry(admin, "", 400) // old client, nothing safely retryable
	const expected = `{"expectedAssetIds":["db-02"]}`
	retry(admin, expected, 409)
	observe("db-02", "kvm-b", "running", 0)
	check(admin, "running", 5, "db-02")
	check(readonly, "running", 5)
	retry(readonly, expected, 403)
	retry(admin, `{"expectedAssetIds":[]}`, 400)
	retry(admin, `{"expectedAssetIds":["db-02","db-02"]}`, 400)
	observe("app-01", "kvm-a", "running", 0)
	retry(admin, expected, 409) // scope changed before confirmation
	observe("app-01", "kvm-a", "stopped", 0)
	// A responding node may still send a stale view. Do not use the earlier
	// running observation as authority to dispatch a new stop.
	retry(admin, expected, 202)
	nodes.mu.Lock()
	latest := nodes.at
	nodes.at, nodes.remaining, nodes.commands = latest.Add(-time.Minute), "running", nil
	nodes.mu.Unlock()
	runLifecycle(t, ctx, s, submitted.Id)
	nodes.mu.Lock()
	stale := slices.Clone(nodes.commands)
	nodes.at = latest
	nodes.mu.Unlock()
	if !slices.Equal(stale, []string{"inspect:db-02"}) {
		t.Fatalf("stale inspection issued a command: %v", stale)
	}
	check(admin, "running", 5, "db-02")
	retry(admin, expected, 202)
	retry(admin, expected, 202)              // repeated click does not start another worker
	observe("app-01", "kvm-a", "running", 0) // after queue: cannot widen
	nodes.mu.Lock()
	nodes.remaining = "running"
	nodes.commands = nil
	nodes.mu.Unlock()
	runLifecycle(t, ctx, s, submitted.Id)
	check(admin, "running", 5, "app-01")
	nodes.mu.Lock()
	commands := slices.Clone(nodes.commands)
	nodes.mu.Unlock()
	if !slices.Equal(commands, []string{"inspect:db-02", "stop:db-02"}) {
		t.Fatalf("retry command scope changed: %v", commands)
	}
	t.Run("late stop updates list and counts exactly once", func(t *testing.T) {
		observe("app-01", "kvm-a", "stopped", 0)
		first, err := s.Queries.GetEnvironment(ctx, "orders")
		if err != nil {
			t.Fatal(err)
		}
		if first.Error != nil {
			t.Fatalf("late confirmation left a live environment error: %s", *first.Error)
		}
		// Existing installations can already have the right status and a stale error.
		if _, err := pool.Exec(ctx, "UPDATE environments SET error='old timeout' WHERE id='orders'"); err != nil {
			t.Fatal(err)
		}
		var record api.Environment
		callLifecycle(t, s.getEnvironment, admin, "orders", "GET", "environments/orders", "", 200, &record)
		if record.Error != nil {
			t.Fatalf("recovered environment returned a historical failure: %s", *record.Error)
		}
		observe("app-01", "kvm-a", "stopped", 0)
		first, err = s.Queries.GetEnvironment(ctx, "orders")
		if err != nil || first.Error != nil {
			t.Fatalf("same-state confirmation did not clear the error: %v, %v", first.Error, err)
		}
		observe("app-01", "kvm-a", "running", -10*time.Second)
		observe("app-01", "kvm-a", "stopped", 0)
		again, err := s.Queries.GetEnvironment(ctx, "orders")
		if err != nil || !first.UpdatedAt.Time.Equal(again.UpdatedAt.Time) {
			t.Fatal("same state touched environment again")
		}
		check(admin, "stopped", 6) // current observation, previous failure preserved
		retry(admin, "", 400)
		affected, err := s.Queries.MarkObservedNodeOfflineEvents(ctx, "kvm-b")
		if err != nil {
			t.Fatal(err)
		}
		if err = projection.ReconcileStops(ctx, affected); err != nil {
			t.Fatal(err)
		}
		check(admin, "unknown", 5)
	})
	t.Run("new operation revision or instance supersedes pending projection", func(t *testing.T) {
		// Keep an event pending; its target becomes available before projection.
		raw := []byte(`[{"environmentId":"orders","assetId":"db-02","instanceId":"inst-db-02","observedAt":"2026-01-02T00:00:00Z","state":"stopped"}]`)
		affected, err := s.Queries.ApplyNodeObservationEvents(ctx, queries.ApplyNodeObservationParams{NodeID: "kvm-b", ObservedAt: pgtype.Timestamptz{Time: time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC), Valid: true}, Results: raw})
		if err != nil || !slices.Equal(affected, []string{"orders"}) {
			t.Fatalf("affected=%v %v", affected, err)
		}
		guard := func(sql, want string) {
			t.Helper()
			if _, err := pool.Exec(ctx, sql); err != nil {
				t.Fatal(err)
			}
			if err := projection.ReconcileStops(ctx, affected); err != nil {
				t.Fatal(err)
			}
			row, err := s.Queries.GetEnvironment(ctx, "orders")
			if err != nil || row.Status != want {
				t.Fatalf("late event overwrote %s with %s (%v)", want, row.Status, err)
			}
		}
		guard("UPDATE environments SET revision=8 WHERE id='orders'", "unknown")
		guard("UPDATE environments SET revision=7,status='destroyed' WHERE id='orders'", "destroyed")
		guard("UPDATE environments SET status='unknown' WHERE id='orders'; UPDATE runtime_assets SET instance_id='next-db-02' WHERE asset_id='db-02'", "unknown")
		guard("UPDATE runtime_assets SET instance_id='inst-db-02' WHERE asset_id='db-02'; UPDATE environments SET status='changing' WHERE id='orders'; UPDATE operations SET state='queued' WHERE kind='stop'", "changing")
		guard("UPDATE operations SET state='running' WHERE kind='stop'", "changing")
		guard("UPDATE environments SET operation_id='next-operation',status='running' WHERE id='orders'", "running")
	})
}

func runLifecycle(t *testing.T, ctx context.Context, s *Server, id string) {
	worker := operation.Worker{Pool: s.Pool, Queries: s.Queries, Client: s.Nodes}

	t.Helper()
	lifetime, cancel := context.WithTimeout(ctx, 15*time.Second)
	done := make(chan struct{})
	go func() { defer close(done); worker.Run(lifetime) }()
	defer func() { cancel(); <-done }()
	ticker := time.NewTicker(20 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-lifetime.Done():
			t.Fatal("worker did not settle")
		case <-ticker.C:
			op, err := s.Queries.GetOperation(ctx, id)
			if err != nil {
				t.Fatal(err)
			}
			if op.State == "failed" || op.State == "succeeded" {
				return
			}
		}
	}
}
