package operation

import (
	"context"
	"encoding/json"
	"errors"

	"netlab.local/core/api"
	"netlab.local/core/db/queries"
	"netlab.local/core/internal/environment"
)

// LiveStatus excludes draft, failed, destroyed, and in-flight operations.
func LiveStatus(row queries.Environment) bool {
	return row.AppliedSpec != nil && (row.Status == "running" || row.Status == "suspended" || row.Status == "stopped" || row.Status == "unknown")
}

// ProjectStop is shared by the detail and state endpoints. Late observations
// change the visible status without rewriting the original operation history.
func ProjectStop(row *queries.Environment, op queries.Operation, assets []queries.ListRuntimeAssetStatesRow, mayRetry bool) (*api.StopProgress, error) {
	current := environment.CurrentInstances(assets)
	progress, err := StopProgress(op, *row, current, mayRetry)
	if err != nil || !LiveStatus(*row) || progress == nil {
		return progress, err
	}
	return progress, projectStopState(row, op, current, *progress)
}

func projectStopState(row *queries.Environment, op queries.Operation, current map[string]queries.ListRuntimeAssetStatesRow, progress api.StopProgress) error {
	var spec struct {
		Assets []api.Asset `json:"assets"`
	}
	if err := json.Unmarshal(row.AppliedSpec, &spec); err != nil {
		return err
	}
	row.Status = environment.RuntimeStatus(current, spec.Assets)
	if row.Status == "stopped" && len(progress.PendingAssetIds) != 0 {
		row.Status = "unknown"
	}
	if stopMayRetry(op, *row) && len(progress.ConfirmedAssetIds) > 0 && len(progress.PendingAssetIds) == 0 {
		row.Error = nil
	}
	return nil
}

// ReconcileStops runs only after the observation statement commits and only
// for environments where it actually emitted an event. A heartbeat is free.
func (s Service) ReconcileStops(ctx context.Context, affected []string) error {
	if len(affected) == 0 {
		return nil
	}
	scopes, err := s.Queries.ObservedStopScopes(ctx, affected)
	if err != nil {
		return err
	}
	var failures error
	for _, scope := range scopes {
		if ctx.Err() != nil {
			return errors.Join(failures, ctx.Err())
		}
		if err = s.refreshStop(ctx, scope); err != nil {
			failures = errors.Join(failures, err)
		}
	}
	return failures
}

func (s Service) refreshStop(ctx context.Context, scope queries.ObservedStopScopesRow) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	q := s.Queries.WithTx(tx)
	row, err := q.LockEnvironment(ctx, scope.ID)
	if err != nil {
		return err
	}
	if !LiveStatus(row) || row.OperationID == nil || *row.OperationID != scope.OperationID || row.Revision != scope.Revision {
		return nil
	}
	op, err := q.GetOperation(ctx, scope.OperationID)
	if err != nil {
		return err
	}
	if op.Kind != "stop" || op.EnvironmentID == nil || *op.EnvironmentID != row.ID || op.ExpectedRevision != row.Revision ||
		(op.State != "failed" && op.State != "succeeded") || op.Phase == "queued" {
		return nil
	}
	var p Payload
	if err = json.Unmarshal(op.Payload, &p); err != nil {
		return err
	}
	if len(p.Targets) == 0 {
		return nil
	}
	assets, err := q.ListRuntimeAssetStates(ctx, row.ID)
	if err != nil {
		return err
	}
	current := environment.CurrentInstances(assets)
	for _, t := range p.Targets {
		if !owns(t, current[t.Execution.Asset.Id], row.ID) {
			return nil
		}
	}
	progress := p.stopProgress(op, current, false)
	status, detail := row.Status, row.Error
	if err := projectStopState(&row, op, current, progress); err != nil {
		return err
	}
	if row.Status == status && row.Error == detail {
		return nil
	}
	if err = q.FinishAuxiliaryOperation(ctx, queries.FinishAuxiliaryOperationParams{ID: row.ID, OperationID: row.OperationID, Status: row.Status, Error: row.Error}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
