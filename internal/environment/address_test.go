package environment

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"netlab.local/core/api"
	"netlab.local/core/db/queries"
)

func TestNICAddressOwnership(t *testing.T) {
	templates := map[string]api.Template{"c": {Kind: api.Container, Resources: api.Resources{Cpu: 1, MemoryMiB: 512, DiskGiB: 1}}}
	gateway, access := "10.42.10.10", "10.42.10.254"
	for _, tc := range []struct {
		name, input string
		valid       bool
	}{
		{"gateway without logical router", gateway, false},
		{"management", access, false},
		{"other port", "10.42.10.11", false},
		{"outside", "10.42.11.31", false},
		{"network", "10.42.10.0", false},
		{"broadcast", "10.42.10.255", false},
		{"prefix", "10.42.10.31/24", false},
		{"sibling isolated network", "10.42.10.21", true},
		{"manual", "10.42.10.31", true},
		{"automatic", "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			spec := api.EnvironmentSpec{
				Routers:  &[]api.LogicalRouter{},
				Networks: []api.Network{{Id: "blue", Name: "Blue", Cidr: "10.42.10.0/24", Gateway: &gateway, AccessAddress: &access}, {Id: "green", Name: "Green", Cidr: "10.42.10.0/24"}},
				Assets: []api.Asset{{Id: "app", TemplateId: "c", Interfaces: []api.Interface{
					{Id: "main", NetworkId: "blue", Address: tc.input},
					{Id: "other", NetworkId: "blue", Address: "10.42.10.11"},
					{Id: "isolated", NetworkId: "green", Address: "10.42.10.21"},
				}}},
			}
			normalized, err := Normalize(spec, templates)
			if tc.valid != (err == nil) {
				t.Fatalf("valid=%v, error=%v", tc.valid, err)
			}
			if tc.input == "" && normalized.Assets[0].Interfaces[0].Address != "10.42.10.1" {
				t.Fatal("automatic allocation failed")
			}
		})
	}
}

func TestNICEquivalentIPv6KeepsOriginalDNSAndDisk(t *testing.T) {
	for _, method := range []api.TemplateInitialization{api.CloudInit, api.CloudbaseInit, api.None} {
		t.Run(string(method), func(t *testing.T) {
			templates := map[string]api.Template{"vm": {Kind: api.Vm, Initialization: &method, Resources: api.Resources{Cpu: 1, MemoryMiB: 512, DiskGiB: 1}}}
			spec := routingSpec(t, `{"networks":[{"id":"lan","name":"LAN","cidr":"fd12:34::/64","dnsAssetId":"a"}],"routers":[],"assets":[{"id":"a","name":"A","templateId":"vm","interfaces":[{"id":"nic","networkId":"lan","address":"fd12:34::1"}]},{"id":"b","name":"B","templateId":"vm","interfaces":[{"id":"dep","networkId":"lan","address":"fd12:34::2"}]}]}`)
			before, err := Normalize(spec, templates)
			if err != nil {
				t.Fatal(err)
			}
			// Existing persisted environments can predate canonical IP spelling.
			before.Assets[0].Interfaces[0].Address = "fd12:34:0:0:0:0:0:1"
			raw, err := json.Marshal(before)
			if err != nil {
				t.Fatal(err)
			}
			after := routingSpec(t, string(raw))
			after.Assets[0].Interfaces[0].Address = "fd12:34::1"
			after, err = Normalize(after, templates)
			if err != nil {
				t.Fatal(err)
			}
			preserveAddresses(before, after)
			if !reflect.DeepEqual(before, after) || addressOnly(before, after) || len(Diff(7, before, after, templates).Changes) != 0 {
				t.Fatal("equivalent spelling produced a change")
			}
			after.Assets[0].Interfaces[0].Address = "fd12:34::3"
			if !addressOnly(before, after) {
				t.Fatal("a real address edit was lost")
			}
			after.Assets[0].Interfaces[0].Id = "new-port"
			if addressOnly(before, after) {
				t.Fatal("new port was treated as an in-place edit")
			}
		})
	}
}

func TestAddressImpactBoundToCurrentInstance(t *testing.T) {
	templates := map[string]api.Template{"c": {Version: 1, Kind: api.Container, Resources: api.Resources{Cpu: 1, MemoryMiB: 512, DiskGiB: 1}}}
	spec := routingSpec(t, `{"networks":[{"id":"lan","name":"LAN","cidr":"10.42.10.0/24"}],"assets":[{"id":"app","name":"App","templateId":"c","interfaces":[{"id":"nic","networkId":"lan","address":"10.42.10.21"}]}]}`)
	before, err := Normalize(spec, templates)
	if err != nil {
		t.Fatal(err)
	}
	a := before.Assets[0]
	execution := api.AssetExecution{InstanceId: "inst", Template: templates["c"], Asset: a, Interfaces: Resolve(before, a, nil)}
	raw, err := json.Marshal(execution)
	if err != nil {
		t.Fatal(err)
	}
	rows := []queries.RuntimeAsset{{EnvironmentID: "orders", InstanceID: "inst", AssetID: "app", NodeID: "kvm-a", Execution: raw, Current: true}}
	before.Assets[0].Interfaces[0].Address = "10.42.10.31"
	check := func(env string, revision int) string {
		t.Helper()
		v, err := AddressPreview(queries.Environment{ID: env, Revision: int32(revision)}, before, templates, rows)
		if err != nil || v.ImpactId == nil || len(v.Changes) != 1 {
			t.Fatalf("%+v: %v", v, err)
		}
		return *v.ImpactId
	}
	start := check("orders", 7)
	rows[0].State = "running"
	if check("orders", 7) != start {
		t.Fatal("power state changed the configuration review")
	}
	if check("orders", 8) == start {
		t.Fatal("revision not bound")
	}
	rows[0].NodeID = "kvm-b"
	if check("orders", 7) == start {
		t.Fatal("placement not bound")
	}
	if _, err := AddressPreview(queries.Environment{ID: "other", Revision: 7}, before, templates, rows); !errors.Is(err, ErrConflict) {
		t.Fatal("wrong environment accepted")
	}
	rows[0].InstanceID = "replaced"
	if _, err := AddressPreview(queries.Environment{ID: "orders", Revision: 7}, before, templates, rows); !errors.Is(err, ErrConflict) {
		t.Fatal("replaced instance accepted")
	}
}
