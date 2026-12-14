package environment

import (
	"netlab.local/core/api"
	"netlab.local/core/db/queries"
)

// CurrentInstances never promotes a retired instance to a current observation.
// Ambiguous ownership is unknown, not a reason to choose a convenient result.
func CurrentInstances(rows []queries.ListRuntimeAssetStatesRow) map[string]queries.ListRuntimeAssetStatesRow {
	current := make(map[string]queries.ListRuntimeAssetStatesRow, len(rows))
	for _, row := range rows {
		if !row.Current {
			continue
		}
		if _, duplicate := current[row.AssetID]; duplicate {
			row.InstanceID, row.NodeID, row.State = "", "", "unknown"
		}
		current[row.AssetID] = row
	}
	return current
}

// RuntimeStatus summarizes the live instances, not the last task. Node readiness
// is already folded into ListRuntimeAssetStates. An empty applied topology may
// legitimately be stopped; an expected but missing instance may not.
func RuntimeStatus(current map[string]queries.ListRuntimeAssetStatesRow, expected []api.Asset) string {
	for _, a := range expected {
		if _, ok := current[a.Id]; !ok {
			return "unknown"
		}
	}
	status := "stopped"
	for _, a := range current {
		if a.Error != "" {
			return "unknown"
		}
		switch a.State {
		case "running":
			status = "running"
		case "suspended":
			if status != "running" {
				status = "suspended"
			}
		case "stopped", "created", "prepared":
		default:
			// In particular, 5 stopped + 1 stopping is not stopped.
			return "unknown"
		}
	}
	return status
}
