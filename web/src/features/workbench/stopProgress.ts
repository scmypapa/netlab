import type { EnvironmentState, Schema } from "../../api/client";

export type StopEvidence = {
  operationId: string;
  confirmed: number;
  confirmedIds: string[];
  total: number;
  pending: string[];
  retryTargets: string[];
  states: Map<string, Schema<"AssetState">>;
};

// Operation.completed counts execution steps. Only the current scope reported by
// the control plane can establish which instances are actually off.
export function readStopEvidence(
  state?: EnvironmentState,
): StopEvidence | undefined {
  const progress = state?.stopProgress;
  const op = state?.operation;
  if (!progress || !op || progress.operationId !== op.id || op.kind !== "stop")
    return;
  const {
    confirmedAssetIds: confirmed,
    pendingAssetIds: pending,
    retryAssetIds: eligible,
  } = progress;
  if (
    !Array.isArray(confirmed) ||
    !Array.isArray(pending) ||
    !Array.isArray(eligible)
  )
    return;
  const total = confirmed.length + pending.length;
  if (!total || new Set([...confirmed, ...pending]).size !== total) return;
  const awaiting = new Set(pending);
  const states = new Map(state.assets.map((item) => [item.assetId, item]));
  // On incomplete payloads fail closed. Never silently broaden or shrink the
  // retry set: it must match the snapshot the user has actually reviewed.
  const mayRetry =
    op.state === "failed" &&
    op.retryable &&
    new Set(eligible).size === eligible.length &&
    eligible.every((id) => {
      const current = states.get(id);
      return (
        awaiting.has(id) &&
        current?.instanceId &&
        current.nodeId &&
        ["running", "suspended"].includes(current.state)
      );
    });
  return {
    operationId: op.id,
    confirmed: confirmed.length,
    confirmedIds: confirmed,
    total,
    pending,
    retryTargets: mayRetry ? eligible : [],
    states,
  };
}

export function stopLabel(evidence: StopEvidence) {
  return evidence.pending.length || evidence.total === 1
    ? `已确认停止 ${evidence.confirmed}/${evidence.total}`
    : `已全部停止 ${evidence.total}/${evidence.total}`;
}
