package environment

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/netip"
	"reflect"
	"slices"
	"strings"

	"netlab.local/core/api"
	"netlab.local/core/db/queries"
)

// Keep the persisted spelling of an unchanged address. In particular, changing
// only the spelling of an IPv6 DNS address must not replace Cloudbase-Init VMs.
// The candidate belongs to the request, never to the stored snapshot.
func preserveAddresses(before, candidate api.EnvironmentSpec) {
	type key struct{ asset, port, network string }
	old := make(map[key]string)
	for _, a := range before.Assets {
		for _, nic := range a.Interfaces {
			old[key{a.Id, nic.Id, nic.NetworkId}] = nic.Address
		}
	}
	for _, a := range candidate.Assets {
		for i := range a.Interfaces {
			nic := &a.Interfaces[i]
			address := old[key{a.Id, nic.Id, nic.NetworkId}]
			if address == "" || address == nic.Address {
				continue
			}
			previous, err := netip.ParseAddr(address)
			if err == nil && previous.String() == nic.Address {
				nic.Address = address
			}
		}
	}
}

// Only an in-place edit of existing ports can use this narrower review. Adding
// objects may generate MACs/UUIDs, so keep the ordinary design workflow there.
func addressOnly(before, after api.EnvironmentSpec) bool {
	if len(before.Assets) != len(after.Assets) {
		return false
	}
	same := after
	same.Assets = slices.Clone(after.Assets)
	changed := false
	for i, a := range before.Assets {
		next := &same.Assets[i]
		if a.Id != next.Id || len(a.Interfaces) != len(next.Interfaces) {
			return false
		}
		for j, nic := range a.Interfaces {
			candidate := next.Interfaces[j]
			if nic.Id == "" || nic.Id != candidate.Id || nic.NetworkId != candidate.NetworkId {
				return false
			}
			changed = changed || nic.Address != candidate.Address
			candidate.Address = nic.Address
			if candidate != nic {
				return false
			}
		}
		next.Interfaces = a.Interfaces
	}
	return changed && reflect.DeepEqual(before, same)
}

// RuntimeEffect is shared with the worker: the applied JSON alone cannot tell
// whether a newer template revision will replace an existing system disk.
func RuntimeEffect(template api.Template, old api.AssetExecution, desired api.Asset, interfaces []api.ResolvedInterface) (api.ChangeItemEffect, bool) {
	networkChanged := !reflect.DeepEqual(old.Interfaces, interfaces)
	if old.Template.Version != template.Version || RequiresReplacement(template, old.Asset, desired, networkChanged) {
		return api.Replace, true
	}
	if !networkChanged && reflect.DeepEqual(old.Asset, desired) {
		return "", false
	}
	return api.Update, networkChanged || RequiresStop(template.Kind, old.Asset, desired)
}

// AddressPreview attaches an optimistic precondition to the actual affected
// instances. It is not an authorization mechanism. Live power states and times
// are deliberately excluded: they are not configuration or placement changes.
// Saving a draft does not increment the revision. Bind it independently.
func AddressPreview(environment queries.Environment, spec api.EnvironmentSpec, templates map[string]api.Template, rows []queries.RuntimeAsset) (api.ChangePreview, error) {
	preview := api.ChangePreview{Revision: int(environment.Revision), Changes: []api.ChangeItem{}}
	type member struct {
		Node, Instance, Pool, DataSet string
		CurrentVersion, NextVersion   int
	}
	members := make(map[string]member, len(rows))
	desired := make(map[string]api.Asset, len(spec.Assets))
	for _, a := range spec.Assets {
		desired[a.Id] = a
	}
	if len(rows) != len(desired) {
		return preview, ErrConflict
	}
	for _, row := range rows {
		a, exists := desired[row.AssetID]
		t, found := templates[a.TemplateId]
		if !row.Current || row.EnvironmentID != environment.ID || row.NodeID == "" || !exists || !found {
			return preview, ErrConflict
		}
		delete(desired, row.AssetID)
		var old api.AssetExecution
		if err := json.Unmarshal(row.Execution, &old); err != nil {
			return preview, err
		}
		if old.Asset.Id != row.AssetID || old.InstanceId == "" || old.InstanceId != row.InstanceID {
			return preview, ErrConflict
		}
		a.Volumes = ResolveVolumeDefaults(t, a.Volumes)
		next := Resolve(spec, a, old.Interfaces)
		effect, stop := RuntimeEffect(t, old, a, next)
		m := member{Node: row.NodeID, Instance: old.InstanceId, DataSet: old.DataSetId, CurrentVersion: old.Template.Version, NextVersion: t.Version}
		if old.StoragePoolId != nil {
			m.Pool = *old.StoragePoolId
		}
		members[row.AssetID] = m
		if effect == "" {
			continue
		}
		item := api.ChangeItem{Id: a.Id, Name: a.Name, Kind: api.ChangeItemKindAsset, Effect: effect, RequiresStop: &stop}
		if effect == api.Replace {
			detail := "重建系统盘，保留数据卷"
			item.DataEffect = &detail
		}
		preview.Changes = append(preview.Changes, item)
	}
	slices.SortFunc(preview.Changes, func(a, b api.ChangeItem) int { return strings.Compare(a.Id, b.Id) })
	raw, err := json.Marshal(struct {
		Environment string
		DraftDigest [sha256.Size]byte
		Spec        api.EnvironmentSpec
		Members     map[string]member
		Preview     api.ChangePreview
	}{environment.ID, sha256.Sum256(environment.Draft), spec, members, preview})
	if err != nil {
		return preview, err
	}
	digest := sha256.Sum256(raw)
	id := hex.EncodeToString(digest[:])
	preview.ImpactId = &id
	return preview, nil
}

// Recompute with the same transaction that locked the environment and templates.
func verifyAddressImpact(ctx context.Context, q *queries.Queries, row queries.Environment, spec api.EnvironmentSpec, expected string) error {
	templates, err := Templates(ctx, q, spec.Assets)
	if err != nil {
		return err
	}
	rows, err := q.ListRuntimeAssets(ctx, row.ID)
	if err != nil {
		return err
	}
	preview, err := AddressPreview(row, spec, templates, rows)
	if err != nil {
		return err
	}
	if preview.ImpactId == nil || *preview.ImpactId != expected {
		return ErrConflict
	}
	return nil
}
