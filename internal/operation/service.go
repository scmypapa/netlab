package operation

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"netlab.local/core/api"
	"netlab.local/core/db/queries"
	"netlab.local/core/internal/access"
	"netlab.local/core/internal/environment"
)

type Service struct {
	Pool    *pgxpool.Pool
	Queries *queries.Queries
}

func Retryable(identity access.Identity, row queries.Operation, environment queries.Environment) bool {
	if row.Phase == "cancelled" || row.State != "failed" && row.State != "partially_applied" {
		return false
	}
	if row.EnvironmentID == nil {
		if environment.OperationID == nil || *environment.OperationID != row.ID {
			return false
		}
		return identity.Administrator()
	}
	asset := ""
	if row.AssetID != nil {
		asset = *row.AssetID
	}
	current := row.Kind == "refresh-network" || environment.OperationID != nil && *environment.OperationID == row.ID
	return current && authorizedOperation(identity, row, environment, asset) == nil
}

func (s Service) CurrentOperationID(ctx context.Context, row queries.Operation, current *string) (*string, error) {
	var err error
	switch row.ScopeKind {
	case "template":
		rows, readErr := s.Queries.GetTemplates(ctx, []string{row.ScopeID})
		if readErr != nil {
			return nil, readErr
		}
		if len(rows) == 0 {
			return nil, nil
		}
		var template api.Template
		if err = json.Unmarshal(rows[0].Definition, &template); err != nil {
			return nil, err
		}
		current = template.OperationId
	case "node":
		var latest queries.Operation
		latest, err = s.Queries.NodeOperation(ctx, row.ScopeID)
		current = &latest.ID
	case "volume":
		var volume queries.PersistentVolume
		volume, err = s.Queries.GetPersistentVolume(ctx, row.ScopeID)
		current = volume.OperationID
	case "backup":
		var backup queries.Backup
		backup, err = s.Queries.GetBackup(ctx, row.ScopeID)
		current = &backup.OperationID
	case "backup-repository":
		var repository queries.BackupRepository
		repository, err = s.Queries.GetBackupRepository(ctx, row.ScopeID)
		current = repository.OperationID
	case "storage-pool":
		var storage queries.StoragePool
		storage, err = s.Queries.GetStoragePool(ctx, row.ScopeID)
		current = storage.OperationID
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return current, err
}

func authorizedOperation(identity access.Identity, row queries.Operation, runtime queries.Environment, asset string) error {
	if row.Kind == "capture-template" && !identity.Administrator() {
		return access.ErrForbidden
	}
	runtime.ID = *row.EnvironmentID
	if row.Kind == "change" {
		var p Payload
		if err := json.Unmarshal(row.Payload, &p); err != nil {
			return err
		}
		if p.BeforeSpec != nil {
			return environment.AuthorizeChange(identity, runtime, *p.BeforeSpec, p.Spec)
		}
	}
	if !identity.Allows(access.OperationPermission(row.Kind), runtime.ProjectID, *row.EnvironmentID, asset, runtime.OwnerID) {
		return access.ErrForbidden
	}
	return nil
}

func Readable(identity access.Identity, row queries.Operation, runtime queries.Environment) bool {
	asset := ""
	if row.AssetID != nil {
		asset = *row.AssetID
	}
	if identity.Allows("read", runtime.ProjectID, runtime.ID, asset, runtime.OwnerID) {
		return true
	}
	if row.Kind == "vpn-create" || row.Kind == "vpn-revoke" {
		return identity.Allows("access", runtime.ProjectID, runtime.ID, "", runtime.OwnerID)
	}
	if row.Kind != "change" {
		return false
	}
	var p Payload
	if json.Unmarshal(row.Payload, &p) != nil || p.BeforeSpec == nil || !environment.ServiceOnly(*p.BeforeSpec, p.Spec) {
		return false
	}
	assets := environment.ChangedServiceAssets(*p.BeforeSpec, p.Spec)
	if len(assets) == 0 {
		return false
	}
	for id := range assets {
		if !identity.Allows("read", runtime.ProjectID, runtime.ID, id, runtime.OwnerID) {
			return false
		}
	}
	return true
}

func (s Service) Retry(ctx context.Context, identity access.Identity, id string) (api.Operation, error) {
	return s.RetryWithExpectation(ctx, identity, id, nil)
}

func (s Service) RetryWithExpectation(ctx context.Context, identity access.Identity, id string, request *api.StopRetryRequest) (api.Operation, error) {
	if request != nil {
		seen := map[string]bool{}
		for _, asset := range request.ExpectedAssetIds {
			if asset == "" || seen[asset] {
				return api.Operation{}, environment.Invalid("请提供不重复的停止目标")
			}
			seen[asset] = true
		}
		if len(seen) == 0 {
			return api.Operation{}, environment.Invalid("请选择待补停的资产")
		}
	}
	row, err := s.Queries.GetOperation(ctx, id)
	if err != nil {
		return api.Operation{}, err
	}
	if row.EnvironmentID == nil {
		if !identity.Administrator() {
			return api.Operation{}, access.ErrForbidden
		}
	} else {
		runtime, readErr := s.Queries.GetEnvironment(ctx, *row.EnvironmentID)
		if readErr != nil {
			return api.Operation{}, readErr
		}
		asset := ""
		if row.AssetID != nil {
			asset = *row.AssetID
		}
		if err = authorizedOperation(identity, row, runtime, asset); err != nil {
			return api.Operation{}, err
		}
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return api.Operation{}, err
	}
	defer tx.Rollback(ctx)
	q := s.Queries.WithTx(tx)
	// Claim also locks the operation before its scope. Recheck state under that
	// lock so a repeated retry cannot invert the order against a newly claimed task.
	row, err = q.LockOperation(ctx, id)
	if err != nil {
		return api.Operation{}, err
	}
	if request != nil && (row.Kind != "stop" || row.ScopeKind != "environment" || row.Phase == "queued") {
		return api.Operation{}, environment.ErrConflict
	}
	if row.State == "queued" || row.State == "running" {
		if row.Kind == "refresh-network" {
			return environment.Operation(row)
		}
		var current *string
		if row.EnvironmentID != nil {
			runtime, err := q.GetEnvironment(ctx, *row.EnvironmentID)
			if err != nil {
				return api.Operation{}, err
			}
			current = runtime.OperationID
		}
		current, err = (Service{Queries: q}).CurrentOperationID(ctx, row, current)
		if err != nil {
			return api.Operation{}, err
		}
		if current == nil || *current != id {
			return api.Operation{}, environment.ErrConflict
		}
		return environment.Operation(row)
	}
	if row.State != "failed" && row.State != "partially_applied" {
		return api.Operation{}, environment.Invalid("当前任务不需要重试")
	}
	var p Payload
	if err = json.Unmarshal(row.Payload, &p); err != nil {
		return api.Operation{}, err
	}
	revision := row.ExpectedRevision
	if row.ScopeKind == "environment" {
		e, readErr := q.LockEnvironment(ctx, *row.EnvironmentID)
		if readErr != nil {
			return api.Operation{}, readErr
		}
		if row.Kind != "refresh-network" && (e.OperationID == nil || *e.OperationID != id) {
			return api.Operation{}, environment.ErrConflict
		}
		if row.Kind == "refresh-network" {
			if err = environment.RequireIdle(ctx, q, e.ID); err != nil {
				return api.Operation{}, err
			}
		}
		if row.Kind == "stop" && row.Phase != "queued" {
			asset := ""
			if row.AssetID != nil {
				asset = *row.AssetID
			}
			if err = authorizedOperation(identity, row, e, asset); err != nil {
				return api.Operation{}, err
			}
			rows, readErr := q.ListRuntimeAssetStates(ctx, e.ID)
			if readErr != nil {
				return api.Operation{}, readErr
			}
			if err = p.planStopRetry(row, e, rows, request); err != nil {
				return api.Operation{}, err
			}
		}
		revision = e.Revision
	} else if row.ScopeKind == "node" {
		node, lockErr := q.LockNode(ctx, row.ScopeID)
		if lockErr != nil {
			return api.Operation{}, lockErr
		}
		if row.Kind == "retire-node" && (!node.Retiring || row.Phase == "cancelled") {
			return api.Operation{}, environment.ErrConflict
		}
		if row.Kind == "configure-node-storage" && (node.State != "ready" || node.Retiring) {
			return api.Operation{}, environment.ErrConflict
		}
		latest, err := q.NodeOperation(ctx, row.ScopeID)
		if err != nil {
			return api.Operation{}, err
		}
		if latest.ID != id {
			return api.Operation{}, environment.ErrConflict
		}
	} else if row.ScopeKind == "storage-pool" {
		storage, err := q.LockStoragePool(ctx, row.ScopeID)
		if err != nil {
			return api.Operation{}, err
		}
		if storage.OperationID == nil || *storage.OperationID != id {
			return api.Operation{}, environment.ErrConflict
		}
	} else if row.ScopeKind == "volume" {
		rows, err := q.LockPersistentVolumes(ctx, []string{row.ScopeID})
		if err != nil {
			return api.Operation{}, err
		}
		if len(rows) != 1 || rows[0].OperationID == nil || *rows[0].OperationID != id {
			return api.Operation{}, environment.ErrConflict
		}
		state := "creating"
		if row.Kind == "resize-volume" {
			state = "resizing"
		} else if row.Kind == "delete-volume" {
			state = "deleting"
		}
		if err = q.SetVolumeOperation(ctx, queries.SetVolumeOperationParams{ID: row.ScopeID, State: state, OperationID: &id}); err != nil {
			return api.Operation{}, err
		}
	} else if row.ScopeKind == "backup" {
		backup, err := q.LockBackup(ctx, row.ScopeID)
		if err != nil {
			return api.Operation{}, err
		}
		if backup.OperationID != id {
			return api.Operation{}, environment.ErrConflict
		}
		if row.Kind == "create-backup" {
			if err = q.MarkBackupCreating(ctx, backup.ID); err != nil {
				return api.Operation{}, err
			}
		}
	} else if row.ScopeKind == "backup-repository" {
		repository, err := q.LockBackupRepository(ctx, row.ScopeID)
		if err != nil {
			return api.Operation{}, err
		}
		if repository.OperationID == nil || *repository.OperationID != id {
			return api.Operation{}, environment.ErrConflict
		}
		if err = q.CompleteBackupRepository(ctx, queries.CompleteBackupRepositoryParams{ID: repository.ID, State: "connecting", NativeID: repository.NativeID}); err != nil {
			return api.Operation{}, err
		}
	}
	if row.Kind == "change" {
		assets := append([]api.Asset{}, p.Spec.Assets...)
		if p.BeforeSpec != nil {
			assets = append(assets, p.BeforeSpec.Assets...)
		}
		if err = environment.ReferenceResources(ctx, q, assets); err != nil {
			return api.Operation{}, err
		}
	}
	if p.Template != nil {
		templateRow, err := q.LockTemplate(ctx, p.Template.Id)
		if err != nil {
			return api.Operation{}, err
		}
		var template api.Template
		if err = json.Unmarshal(templateRow.Definition, &template); err != nil {
			return api.Operation{}, err
		}
		if template.State != nil && *template.State == api.TemplateStateDeleting && row.Kind != "delete-template" {
			return api.Operation{}, environment.Invalid("模板正在删除")
		}
		if template.OperationId == nil || *template.OperationId != id {
			return api.Operation{}, environment.ErrConflict
		}
		state := api.TemplateStateImporting
		if row.Kind == "delete-template" {
			state = api.TemplateStateDeleting
		} else if row.Kind == "trim-template-cache" {
			state = api.TemplateStateReady
		}
		template.State, template.Error, template.OperationId = &state, nil, &id
		raw, err := json.Marshal(template)
		if err != nil {
			return api.Operation{}, err
		}
		if err = q.UpdateTemplate(ctx, queries.UpdateTemplateParams{ID: template.Id, Definition: raw}); err != nil {
			return api.Operation{}, err
		}
	}
	phase := row.Phase
	if row.Kind == "stop" && p.Stop != nil {
		phase = "control"
	}
	if restoresData(row.Kind) && p.BackupID != nil {
		backup, err := q.LockBackup(ctx, *p.BackupID)
		if err != nil {
			return api.Operation{}, err
		}
		if backup.State != "ready" {
			return api.Operation{}, environment.Invalid("备份尚不可用")
		}
	} else if restoresData(row.Kind) || row.Kind == "create-backup" {
		point, err := q.LockRecoveryPoint(ctx, queries.LockRecoveryPointParams{ID: p.Recovery.ID, EnvironmentID: p.Recovery.EnvironmentID})
		if err != nil {
			return api.Operation{}, err
		}
		if point.State != "ready" {
			return api.Operation{}, environment.Invalid("恢复点尚不可用")
		}
	}
	if p.Recovery != nil && row.Kind == "capture-recovery" {
		if _, err = q.LockRecoveryPoint(ctx, queries.LockRecoveryPointParams{ID: p.Recovery.ID, EnvironmentID: *row.EnvironmentID}); err != nil {
			return api.Operation{}, err
		}
		if err = q.MarkRecoveryCapturing(ctx, p.Recovery.ID); err != nil {
			return api.Operation{}, err
		}
		if phase == "recovery-complete" {
			p.Failure, p.Recovery.Bytes, phase = nil, 0, "recovery-reset"
		}
	}
	if phase == "rolled-back" || phase == "queued" || row.Kind == "prepare-template" {
		if p.Migration != nil {
			p.Migration = &Migration{RequestedNode: p.Migration.RequestedNode, RequestedPool: p.Migration.RequestedPool}
			p.Recovery = nil
		}
		p = Payload{Spec: p.Spec, ImpactID: p.ImpactID, BeforeStatus: p.BeforeStatus, Template: p.Template, TemplateCredentials: p.TemplateCredentials, TemplateCapture: p.TemplateCapture, BeforeSpec: p.BeforeSpec, VPNChange: p.VPNChange, StoragePool: p.StoragePool, StorageDevice: p.StorageDevice, CephDevices: p.CephDevices, CephReplicas: p.CephReplicas, CephJoinNodes: p.CephJoinNodes, Recovery: p.Recovery, Run: p.Run, BackupID: p.BackupID, BackupInitialize: p.BackupInitialize, Migration: p.Migration, Volume: p.Volume, VolumeNode: p.VolumeNode}
		phase = "queued"
	}
	raw, err := json.Marshal(p)
	if err != nil {
		return api.Operation{}, err
	}
	if row.Kind == "refresh-network" {
		phase, raw = "queued", []byte("{}")
	}
	row, err = q.RetryOperation(ctx, queries.RetryOperationParams{ID: id, Phase: phase, Payload: raw, ExpectedRevision: revision})
	if err != nil {
		return api.Operation{}, err
	}
	if row.ScopeKind == "environment" && row.Kind != "refresh-network" {
		if row.Kind == "delete-recovery" {
			err = q.SetRecoveryDeleteOperation(ctx, queries.SetRecoveryDeleteOperationParams{ID: *row.EnvironmentID, OperationID: &id})
		} else {
			state := "changing"
			if row.Kind == "destroy" {
				state = "destroying"
			}
			err = q.SetEnvironmentOperation(ctx, queries.SetEnvironmentOperationParams{ID: *row.EnvironmentID, OperationID: &id, Status: state})
		}
		if err != nil {
			return api.Operation{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return api.Operation{}, err
	}
	return environment.Operation(row)
}
