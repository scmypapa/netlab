import { Button } from "@mantine/core";
import {
  RefreshCw,
  RotateCcw,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Pause,
  Play,
} from "lucide-react";
import { ApiError } from "../../api/client";
import { stateLabel } from "../../foundation/format";
import { stopLabel, type StopEvidence } from "./stopProgress";
import styles from "./TaskTray.module.css";

export type StopReview = {
  evidence: StopEvidence;
  refreshing: boolean;
  retryError: Error | null;
  readError: Error | null;
  onRefresh: () => void;
};

export function StopInspection({
  review,
  names,
  canRetry,
  retrying,
  onRetry,
}: {
  review: StopReview;
  names: Map<string, string>;
  canRetry: boolean;
  retrying: boolean;
  onRetry: (id: string, targets: string[]) => void;
}) {
  const { evidence, refreshing, retryError, readError, onRefresh } = review;
  const { confirmed, total, pending, retryTargets, states } = evidence;
  const name = (id: string) => names.get(id) ?? "未命名资产";
  // Give every scoped instance one fixed position when a late observation arrives.
  const complete = new Set(evidence.confirmedIds);
  // Larger jobs use native progress, without growing a dense row of tiny hits.
  const targets =
    total <= 8
      ? [...evidence.confirmedIds, ...pending].sort(
          (a, b) => name(a).localeCompare(name(b)) || a.localeCompare(b),
        )
      : [];
  const first = retryTargets[0],
    retryable = new Set(retryTargets);
  return (
    <section className={styles.review} aria-label="停止进度">
      <div className={styles.detailHeading}>
        <strong aria-live="polite">{stopLabel(evidence)}</strong>
        <Button
          variant="subtle"
          size="compact-sm"
          leftSection={<RefreshCw size={14} />}
          disabled={retrying}
          loading={refreshing}
          onClick={onRefresh}
        >
          重新核对
        </Button>
      </div>
      {total <= 8 ? (
        <details className={styles.targets}>
          <summary aria-label="逐台核对停止状态">
            <span className={styles.slots} aria-hidden>
              {targets.map((id) => {
                const state = states.get(id)?.state;
                const done = complete.has(id);
                const Mark = done
                  ? Check
                  : state === "stopping"
                    ? Clock3
                    : state === "suspended"
                      ? Pause
                      : state === "running"
                        ? Play
                        : CircleHelp;
                return (
                  <span
                    key={id}
                    data-confirmed={done}
                    data-unknown={!done && (!state || state === "unknown")}
                    title={
                      name(id) +
                      " · " +
                      (done
                        ? "已停止"
                        : !state || state === "unknown"
                          ? "状态待核对"
                          : stateLabel(state))
                    }
                  >
                    <Mark size={16} />
                  </span>
                );
              })}
            </span>
            <ChevronDown size={16} aria-hidden />
          </summary>
          <ol>
            {targets.map((id) => {
              const row = states.get(id);
              const state = row?.state;
              return (
                <li
                  key={id}
                  data-confirmed={complete.has(id)}
                  data-ready={retryable.has(id)}
                >
                  <span>{name(id)}</span>
                  <span>
                    {complete.has(id)
                      ? "已停止"
                      : !state || state === "unknown"
                        ? "状态待核对"
                        : stateLabel(state)}
                  </span>
                  {!complete.has(id) && row?.nodeId && (
                    <small title="所在节点">{row.nodeId}</small>
                  )}
                  {!complete.has(id) && row?.error && <p>{row.error}</p>}
                </li>
              );
            })}
          </ol>
        </details>
      ) : null}
      <progress
        max={total}
        value={confirmed}
        aria-label="已确认停止"
        className={total <= 8 ? styles.semanticProgress : undefined}
      />
      {readError && <p role="alert">未能获取最新状态，请重新核对。</p>}
      {pending.map((id) => {
        const row = states.get(id);
        return (
          <div
            className={styles.remaining}
            key={id}
            data-ready={retryable.has(id)}
          >
            <strong>{name(id)}</strong>
            <span>
              {!row || row.state === "unknown"
                ? "状态待核对"
                : stateLabel(row.state)}
            </span>
            {row?.nodeId && <span title="所在节点">{row.nodeId}</span>}
            {row?.error && <p>{row.error}</p>}
          </div>
        );
      })}
      {retryError && (
        <p role="alert">
          {retryError instanceof ApiError && retryError.status === 409
            ? "可重试的资产已变化，请重新核对。"
            : retryError.message}
        </p>
      )}
      {canRetry && !readError && retryTargets.length > 0 && (
        <Button
          loading={retrying}
          disabled={refreshing}
          variant="default"
          leftSection={<RotateCcw size={14} />}
          onClick={() => onRetry(evidence.operationId, retryTargets)}
        >
          {retryTargets.length === 1 && names.has(first)
            ? "仅重试 " + name(first)
            : "重试停止 " + retryTargets.length + " 台"}
        </Button>
      )}
    </section>
  );
}
