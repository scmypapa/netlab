package environment

import (
	"testing"

	"netlab.local/core/api"
	"netlab.local/core/db/queries"
)

func TestRuntimeStatusNeedsEveryInstance(t *testing.T) {
	var rows []queries.ListRuntimeAssetStatesRow
	var expected []api.Asset
	for _, id := range []string{"web-01", "web-02", "app-01", "queue-01", "db-01", "db-02"} {
		rows = append(rows, queries.ListRuntimeAssetStatesRow{AssetID: id, Current: true, State: "stopped"})
		expected = append(expected, api.Asset{Id: id})
	}
	for _, tc := range []struct{ last, want string }{
		{"stopping", "unknown"}, {"restarting", "unknown"}, {"crashed", "unknown"}, {"unknown", "unknown"}, {"absent", "unknown"}, {"reserved", "unknown"},
		{"running", "running"}, {"suspended", "suspended"}, {"prepared", "stopped"}, {"created", "stopped"}, {"stopped", "stopped"},
	} {
		rows[5].State = tc.last
		if status := RuntimeStatus(CurrentInstances(rows), expected); status != tc.want {
			t.Fatalf("5 stopped + 1 %s -> %s; want %s", tc.last, status, tc.want)
		}
	}
	rows[5].Current = false
	if status := RuntimeStatus(CurrentInstances(rows), expected); status != "unknown" {
		t.Fatalf("retired instance stood in for missing one: %s", status)
	}
	rows[5].Current = true
	rows[5].Error = "offline"
	if status := RuntimeStatus(CurrentInstances(rows), expected); status != "unknown" {
		t.Fatalf("errored asset stood in for confirmed stop: %s", status)
	}
}
