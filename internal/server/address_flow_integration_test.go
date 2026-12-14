package server

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"netlab.local/core/api"
	"netlab.local/core/db/queries"
	"netlab.local/core/internal/access"
	"netlab.local/core/internal/environment"
	"netlab.local/core/internal/operation"
	"netlab.local/core/internal/transport"
)

func TestAddressFlowWithPostgreSQL(t *testing.T) {
	ctx := context.Background()
	pool := apiTestPool(t, ctx)
	storage := &api.StorageInfo{Filesystem: "synthetic", Path: "/test", AvailableBytes: 128 << 30, CapacityBytes: 256 << 30}
	nodes := &orderNodes{at: time.Now().UTC().Add(time.Minute), info: &api.NodeInfo{
		Id: "kvm-a", Name: "A", Storage: storage, ContainerStorage: storage, Capabilities: []string{"network", "container", "vm"},
		Capacity:       api.Resources{Cpu: 64, MemoryMiB: 65536, DiskGiB: 256},
		ServiceNetwork: &api.ServiceNetwork{Cidr: "192.0.2.0/24", Address: "192.0.2.1"},
	}}
	s := New(pool, &transport.Client{HTTP: &http.Client{Transport: nodes}}, nil)
	admin := access.Identity{Principal: queries.Principal{ID: "owner", Kind: "user", Administrator: true}}
	viewer := access.Identity{Principal: queries.Principal{ID: "reader", Kind: "user"}, Grants: []queries.Grant{{ScopeKind: "environment", ScopeID: "orders", Permissions: []string{"read"}}}}
	ready, init := api.TemplateStateReady, api.CloudbaseInit
	templates := map[string]api.Template{
		"app": {Id: "app", Name: "App", Version: 1, Kind: api.Container, State: &ready, Resources: api.Resources{Cpu: 1, MemoryMiB: 512, DiskGiB: 2}},
		"db":  {Id: "db", Name: "Database", Version: 1, Kind: api.Vm, State: &ready, Initialization: &init, Resources: api.Resources{Cpu: 1, MemoryMiB: 512, DiskGiB: 2}},
	}
	marshal := func(v any) []byte {
		t.Helper()
		raw, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	for _, tmpl := range templates {
		exec(`INSERT INTO templates(id,definition) VALUES($1,$2)`, tmpl.Id, marshal(tmpl))
	}
	exec(`INSERT INTO nodes(id,name,endpoint,info) VALUES('kvm-a','A','https://kvm-a.invalid',$1)`, marshal(nodes.info))
	dns := "app-01"
	asset := func(id, tpl, net, ip string) api.Asset {
		return api.Asset{Id: id, Name: id, TemplateId: tpl, Interfaces: []api.Interface{{Id: id + "-main", NetworkId: net, Address: ip, Primary: true}}}
	}
	initial := api.EnvironmentSpec{
		Networks: []api.Network{{Id: "entry", Name: "入口网", Cidr: "10.42.10.0/24", DnsAssetId: &dns}, {Id: "data", Name: "数据网", Cidr: "10.42.20.0/24"}},
		Assets: []api.Asset{
			asset("app-01", "app", "entry", "10.42.10.21"),
			asset("web-01", "app", "entry", "10.42.10.11"),
			asset("web-02", "app", "entry", "10.42.10.12"),
			asset("queue-01", "app", "data", "10.42.20.30"),
			asset("db-01", "db", "data", "10.42.20.41"),
			asset("db-02", "db", "data", "10.42.20.42"),
		},
		Services: &[]api.ServiceExposure{{Id: "service", AssetId: "app-01", InterfaceId: "app-01-main", Protocol: "tcp", TargetPort: 8080}},
	}
	initial.Assets[0].Interfaces = append(initial.Assets[0].Interfaces, api.Interface{Id: "app-01-data", NetworkId: "data", Address: "10.42.20.21"})
	before, err := environment.Normalize(initial, templates)
	if err != nil {
		t.Fatal(err)
	}
	raw := marshal(before)
	exec(`INSERT INTO environments(id,project_id,name,spec,applied_spec,status,revision,network_node_id) VALUES('orders','default','订单联调',$1,$1,'running',7,'kvm-a')`, raw)
	for _, a := range before.Assets {
		execution := api.AssetExecution{Asset: a, Template: templates[a.TemplateId], InstanceId: "inst-" + a.Id, Interfaces: environment.Resolve(before, a, nil)}
		exec(`INSERT INTO runtime_assets(environment_id,asset_id,instance_id,node_id,execution,cpu,memory_mib,disk_gib,current,state) VALUES('orders',$1,$2,'kvm-a',$3,1,512,2,true,'running')`, a.Id, execution.InstanceId, marshal(execution))
	}
	change := func(asset, port int, value string) api.ChangeRequest {
		t.Helper()
		req := api.ChangeRequest{ExpectedRevision: 7}
		if err := json.Unmarshal(raw, &req.Spec); err != nil {
			t.Fatal(err)
		}
		req.Spec.Assets[asset].Interfaces[port].Address = value
		return req
	}
	call := func(actor access.Identity, req api.ChangeRequest, status int, out any) {
		t.Helper()
		callLifecycle(t, s.environmentChanges, actor, "orders", "POST", "environments/orders/changes", string(marshal(req)), status, out)
	}
	preview := func(req api.ChangeRequest, ids ...string) api.ChangePreview {
		t.Helper()
		var p api.ChangePreview
		call(admin, req, 200, &p)
		got := []string{}
		for _, item := range p.Changes {
			if item.Kind != api.ChangeItemKindAsset || item.RequiresStop == nil || !*item.RequiresStop {
				t.Fatalf("bad stop impact: %+v", item)
			}
			got = append(got, item.Id)
		}
		if p.Revision != req.ExpectedRevision || !slices.Equal(got, ids) || (len(ids) > 0) != (p.ImpactId != nil) {
			t.Fatalf("preview=%+v wanted=%v", p, ids)
		}
		return p
	}
	preview(change(0, 0, "10.42.10.21")) // no edits: no action, no disk impact
	for _, ip := range []string{"10.42.10.11", "10.42.10.254", "10.42.10.1", "10.42.20.31", "10.42.10.31/24"} {
		call(admin, change(0, 0, ip), 400, nil)
	}
	preview(change(0, 1, "10.42.20.31"), "app-01")
	win := preview(change(5, 0, "10.42.20.52"), "db-02")
	if win.Changes[0].Effect != api.Replace || win.Changes[0].DataEffect == nil {
		t.Fatal("Cloudbase-Init disk replacement was hidden")
	}
	main := change(0, 0, "10.42.10.31")
	call(viewer, main, 403, nil)
	stale := main
	stale.ExpectedRevision--
	call(admin, stale, 409, nil)
	p := preview(main, "app-01", "web-01", "web-02")
	for _, item := range p.Changes {
		if item.Effect != api.Update || item.DataEffect != nil {
			t.Fatalf("unexpected disk impact: %+v", item)
		}
	}
	if again := preview(main, "app-01", "web-01", "web-02"); *again.ImpactId != *p.ImpactId {
		t.Fatal("identical preview returned different preconditions")
	}
	automatic := change(0, 0, "")
	autoA := preview(automatic, "app-01", "web-01", "web-02")
	autoB := preview(automatic, "app-01", "web-01", "web-02")
	if *autoA.ImpactId != *autoB.ImpactId {
		t.Fatal("automatic address selection changed review")
	}
	var jobs int
	if err := pool.QueryRow(ctx, "SELECT count(*)::int FROM operations WHERE environment_id='orders'").Scan(&jobs); err != nil || jobs != 0 {
		t.Fatalf("preview performed work: %d %v", jobs, err)
	}
	key := "address-1"
	main.Apply, main.ExpectedImpactId, main.ClientRequestId = true, p.ImpactId, &key
	call(viewer, main, 403, nil)
	changed := change(0, 0, "10.42.10.35")
	changed.Apply, changed.ExpectedImpactId = true, p.ImpactId
	call(admin, changed, 409, nil)
	// No environment revision change: a new database template would broaden
	// a three-asset network edit into two additional disk replacements.
	version := func(v int) {
		tmpl := templates["db"]
		tmpl.Version = v
		exec(`UPDATE templates SET definition=$1 WHERE id='db'`, marshal(tmpl))
	}
	version(2)
	call(admin, main, 409, nil)
	wider := preview(change(0, 0, "10.42.10.31"), "app-01", "db-01", "db-02", "web-01", "web-02")
	if wider.Changes[1].Effect != api.Replace || wider.Changes[2].Effect != api.Replace || *p.ImpactId == *wider.ImpactId {
		t.Fatal("broader impact was not exposed")
	}
	version(1)
	// Saving from another tab does not increment the revision. Reject the
	// stale confirmation, then preserve that other draft even after re-review.
	other := api.Draft{BaseRevision: 7, Spec: change(0, 1, "10.42.20.38").Spec}
	callLifecycle(t, s.saveDraft, admin, "orders", "PUT", "environments/orders/draft", string(marshal(other)), 204, nil)
	call(admin, main, 409, nil)
	p = preview(change(0, 0, "10.42.10.31"), "app-01", "web-01", "web-02")
	main.ExpectedImpactId = p.ImpactId
	var accepted, again api.Operation
	call(admin, main, 202, &accepted)
	call(admin, main, 202, &again)
	if accepted.Id == "" || again.Id != accepted.Id {
		t.Fatal("request was not idempotent")
	}
	stored, err := s.Queries.GetOperation(ctx, accepted.Id)
	if err != nil {
		t.Fatal(err)
	}
	var payload operation.Payload
	if err = json.Unmarshal(stored.Payload, &payload); err != nil {
		t.Fatal(err)
	}
	if payload.ImpactID == nil || *payload.ImpactID != *p.ImpactId || !reflect.DeepEqual(payload.Spec, main.Spec) {
		t.Fatal("queued payload changed other ports, mappings, or asset details")
	}
	version(2)
	runLifecycle(t, ctx, s, accepted.Id)
	stored, err = s.Queries.GetOperation(ctx, accepted.Id)
	if err != nil || stored.State != "failed" || stored.Error == nil || !strings.Contains(*stored.Error, environment.ErrConflict.Error()) || len(nodes.commands) > 0 {
		t.Fatalf("worker did not stop before changed impact: %s %v %v %v", stored.State, stored.Error, nodes.commands, err)
	}
	// A generic operation retry must not throw away the reviewed scope.
	retry := func() {
		t.Helper()
		callLifecycle(t, s.retryOperation, admin, accepted.Id, "POST", "operations/"+accepted.Id+"/retry", "", 202, nil)
		runLifecycle(t, ctx, s, accepted.Id)
	}
	retry()
	if len(nodes.commands) != 0 {
		t.Fatalf("retry dropped review: %v", nodes.commands)
	}
	version(1)
	retry()
	stored, err = s.Queries.GetOperation(ctx, accepted.Id)
	if err != nil {
		t.Fatal(err)
	}
	if stored.State != "succeeded" {
		if stored.Error != nil {
			t.Fatal(*stored.Error)
		}
		t.Fatalf("normal confirmation did not finish: %s/%s", stored.State, stored.Phase)
	}
	var applied api.Environment
	callLifecycle(t, s.getEnvironment, admin, "orders", "GET", "environments/orders", "", 200, &applied)
	if applied.Revision != 8 || applied.AppliedSpec == nil || !reflect.DeepEqual(*applied.AppliedSpec, main.Spec) {
		t.Fatalf("expected only the reviewed address edit at revision 8, got %d", applied.Revision)
	}
	if applied.Draft == nil || !reflect.DeepEqual(*applied.Draft, other) {
		t.Fatal("reviewed address edit cleared or rewrote another tab's draft")
	}
	var updates, stops []string
	for _, cmd := range nodes.commands {
		if strings.HasPrefix(cmd, "update:") {
			updates = append(updates, strings.TrimPrefix(cmd, "update:"))
		}
		if strings.HasPrefix(cmd, "stop:") {
			stops = append(stops, strings.TrimPrefix(cmd, "stop:"))
		}
		if strings.HasPrefix(cmd, "destroy:") || strings.HasPrefix(cmd, "force-stop:") {
			t.Fatalf("unreviewed destructive command %s", cmd)
		}
	}
	slices.Sort(updates)
	slices.Sort(stops)
	if !slices.Equal(stops, []string{"app-01", "web-01", "web-02"}) || !slices.Equal(updates, stops) {
		t.Fatalf("worker and preview affected different guests: %v", nodes.commands)
	}
	if len(nodes.bindings) != 1 || nodes.bindings[0].Id != "service" || nodes.bindings[0].TargetAddress != "10.42.10.31" {
		t.Fatalf("service did not follow new address: %+v", nodes.bindings)
	}
	// The matching draft from the full editor is consumed normally. This
	// time only the data NIC changes and the DNS clients must stay untouched.
	main = api.ChangeRequest{ExpectedRevision: 8, Spec: applied.Spec}
	main.Spec.Assets[0].Interfaces[1].Address = "10.42.20.31"
	matching := api.Draft{BaseRevision: 8, Spec: main.Spec}
	callLifecycle(t, s.saveDraft, admin, "orders", "PUT", "environments/orders/draft", string(marshal(matching)), 204, nil)
	main.ExpectedImpactId = preview(main, "app-01").ImpactId
	main.Apply = true
	call(admin, main, 202, &accepted)
	nodes.commands = nil
	runLifecycle(t, ctx, s, accepted.Id)
	var second api.Environment
	callLifecycle(t, s.getEnvironment, admin, "orders", "GET", "environments/orders", "", 200, &second)
	if second.Revision != 9 || second.Draft != nil || !reflect.DeepEqual(second.Spec, main.Spec) {
		t.Fatalf("reviewed, matching draft not consumed: rev %d", second.Revision)
	}
	for _, cmd := range nodes.commands {
		if (strings.HasPrefix(cmd, "stop:") || strings.HasPrefix(cmd, "update:")) && !strings.HasSuffix(cmd, ":app-01") {
			t.Fatalf("secondary interface edit also touched %s", cmd)
		}
	}
	// A prior client may not know the optional precondition.
	main.ExpectedRevision, main.ExpectedImpactId = 9, nil
	main.Spec.Assets[0].Interfaces[1].Address = "10.42.20.32"
	call(admin, main, 202, &again)
	if again.Id == accepted.Id {
		t.Fatal("legacy submission was not accepted")
	}
}
