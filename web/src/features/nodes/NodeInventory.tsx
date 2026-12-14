import { useState, useMemo, useEffect, useId } from "react";
import { RackSignal } from "./RackSignal";
import { useQuery } from "@tanstack/react-query";
import { cpuBudget, allocationLabel, type CpuBudget } from "./nodeBudget";
import { ChevronDown, ChevronRight } from "lucide-react";
import { api, type Node } from "../../api/client";
import {
  type HostLoad,
  type Band,
  classifyLoad,
  currentLoad,
  liveWindow,
  indexLoads,
  pressure,
} from "./nodePressure";
import { ErrorMessage } from "../../foundation/Feedback";
import { reading } from "../../foundation/format";
import { Status } from "../../foundation/Status";
import styles from "./NodeInventory.module.css";

const percent = new Intl.NumberFormat("zh-CN", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function NodeInventory({
  nodes,
  onSelect,
  nodeListCurrent,
}: {
  nodes: Node[];
  nodeListCurrent: boolean;
  onSelect: (node: Node) => void;
}) {
  const metrics = useQuery({
    queryKey: ["node-load"],
    queryFn: ({ signal }) => api.nodeMetrics(60, undefined, signal),
    refetchInterval: 10_000,
  });
  const history = metrics.isError ? undefined : metrics.data;

  const loads = useMemo(() => indexLoads(history), [history]);
  // One deadline per view. A paused poll (offline, background tab) must
  // not keep the last warm lights on after their samples expire.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const now = Date.now();
    let next = Infinity;
    for (const { time } of loads.values()) {
      if (time + liveWindow > now) next = Math.min(next, time + liveWindow);
    }
    const refresh = () => setTick((n) => n + 1);
    const timer = Number.isFinite(next)
      ? window.setTimeout(refresh, next - now + 1)
      : undefined;
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [loads, tick]);
  const now = Date.now();
  return (
    <section aria-label="节点资源">
      <ErrorMessage error={metrics.error} />
      <div className={styles.inventory}>
        <div className={styles.columns} aria-hidden="true">
          <span>计算节点</span>
          <span>CPU（1 分钟）</span>
          <span>内存</span>
        </div>
        {nodes.map((node) => {
          const load = nodeListCurrent
            ? currentLoad(loads.get(node.id), node.state, now)
            : undefined;
          const { band, driver } = classifyLoad(load);
          const label = !nodeListCurrent
            ? "节点信息已过期"
            : node.state !== "ready"
              ? ""
              : metrics.isPending
                ? "正在读取负载"
                : metrics.isError
                  ? "读取负载失败"
                  : !load
                    ? "暂无近期读数"
                    : band === "unknown"
                      ? "采样不完整"
                      : band === "constrained"
                        ? driver + "紧张"
                        : band === "elevated"
                          ? driver + "偏高"
                          : "";
          return (
            <NodeRow
              key={node.id}
              node={node}
              current={nodeListCurrent}
              band={band}
              hint={label}
              load={load}
              onSelect={onSelect}
            />
          );
        })}
      </div>
    </section>
  );
}

function NodeRow({
  node,
  load,
  band,
  hint,
  current,
  onSelect,
}: {
  node: Node;
  load?: HostLoad;
  band: Band;
  hint: string;
  current: boolean;
  onSelect: (node: Node) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const uid = useId();
  const budget = current ? cpuBudget(node) : undefined;
  const active = current && node.state === "ready";
  const label = active ? allocationLabel(budget) : "";
  return (
    <article
      className={styles.nodeCard}
      aria-label={node.name}
      data-pressure={band}
      data-allocation={active && budget ? budget.state : "unknown"}
    >
      <div className={styles.summary}>
        <div className={styles.nodeHeading}>
          <RackSignal band={band} />
          <div className={styles.identity}>
            <button
              type="button"
              className={styles.nodeLink}
              aria-label={"查看" + node.name}
              title="节点设置与性能"
              onClick={() => onSelect(node)}
            >
              <strong id={uid + "-name"}>{node.name}</strong>
              <ChevronRight size={15} />
            </button>
            <div className={styles.nodeStatus}>
              {hint ? (
                <span className={styles.hint}>{hint}</span>
              ) : (
                <Status value={node.state ?? "unknown"} />
              )}
              {label && (
                <span
                  data-commitment={budget?.state}
                  className={styles.commitment}
                >
                  {label}
                </span>
              )}
            </div>
          </div>
        </div>
        <Gauge name={node.name} load={load} metric="cpu" />
        <Gauge name={node.name} load={load} metric="ram" />
        <button
          type="button"
          aria-label="共享节点资源"
          aria-describedby={uid + "-name"}
          title={expanded ? "收起资源分配" : "展开资源分配"}
          className={styles.compare}
          aria-expanded={expanded}
          aria-controls={expanded ? uid + "-details" : undefined}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </div>
      {expanded && (
        <div id={uid + "-details"} className={styles.details}>
          <Commitments node={node} budget={budget} current={current} />
        </div>
      )}
    </article>
  );
}

function Gauge({
  name,
  metric,
  load,
}: {
  name: string;
  metric: "cpu" | "ram";
  load?: HostLoad;
}) {
  const label = metric === "cpu" ? "CPU" : "内存";
  const ratio = load?.[metric];
  return (
    <div
      className={styles.gauge}
      role="group"
      aria-label={name + (metric === "cpu" ? " CPU 使用率" : " 内存使用率")}
      data-level={pressure(
        load?.cpu !== undefined && load.ram !== undefined ? ratio : undefined,
      )}
    >
      <span className={styles.metricName}>
        {metric === "cpu" ? "CPU（1 分钟）" : label}
      </span>
      {ratio !== undefined && (
        <span className={styles.track} aria-hidden="true">
          <span style={{ width: Math.min(100, ratio * 100) + "%" }} />
        </span>
      )}
      <strong>{ratio === undefined ? "—" : percent.format(ratio)}</strong>
    </div>
  );
}

// A tick is one pool of logical CPUs. Reservations beyond this baseline share
// CPU time. A lower policy never erases old allocations: scale past it instead.
function QuotaScale({
  budget,
  factor,
}: {
  budget?: CpuBudget;
  factor: number;
}) {
  if (!budget || budget.limit === undefined)
    return (
      <div className={styles.limit}>
        <span>CPU（核）</span>
        <span>
          {budget
            ? "已分配 " + reading(budget.assigned) + " · 分配上限未知"
            : "数据不完整"}
        </span>
      </div>
    );
  const { logical, assigned, limit } = budget;
  const total = Math.max(assigned, limit);
  const pct = (value: number) => (value / total) * 100 + "%";
  const label = (value: number) => ({
    left: "clamp(var(--wand)," + pct(value) + ",100% - var(--wand))",
  });
  // Text sits on opposite sides of the ruler. Its center can be clamped for
  // legibility, but the tick and the fill always use the exact fractions.
  return (
    <>
      <div className={styles.limit}>
        <span>CPU（核）</span>
        <span>
          分配上限 {reading(limit)}（{reading(factor)}×）
        </span>
      </div>
      <div className={styles.axis} data-quota-scale="">
        <span
          data-quota-label="base"
          className={styles.baseLabel}
          style={label(logical)}
        >
          主机 CPU {reading(logical)}
        </span>
        <div className={styles.scale} aria-hidden="true">
          <span style={{ width: pct(Math.min(assigned, logical)) }} />
          {assigned > logical && (
            <span
              className={styles.shared}
              style={{ width: pct(Math.min(assigned, limit) - logical) }}
            />
          )}
          {assigned > limit && (
            <span
              className={styles.over}
              style={{ width: pct(assigned - limit) }}
            />
          )}
          <i data-quota-mark="base" style={{ left: pct(logical) }} />
          <i data-quota-mark="limit" style={{ left: pct(limit) }} />
          <i data-quota-mark="used" style={{ left: pct(assigned) }} />
        </div>
        <span
          data-quota-label="used"
          className={styles.usedLabel}
          style={label(assigned)}
        >
          已分配 {reading(assigned)}
        </span>
      </div>
    </>
  );
}

function Commitments({
  node,
  budget,
  current,
}: {
  node: Node;
  budget?: CpuBudget;
  current: boolean;
}) {
  const cap = node.capacity?.memoryMiB;
  const allow = node.allocatableMemoryMiB;
  const taken = node.reserved?.memoryMiB;
  const memoryKnown =
    Number.isFinite(cap) &&
    Number.isFinite(allow) &&
    Number.isFinite(taken) &&
    cap > 0 &&
    allow >= 0 &&
    allow <= cap &&
    taken >= 0;
  if (!current) return <span className={styles.stale}>节点信息已过期</span>;
  return (
    <section
      role="group"
      aria-label={node.name + " 虚拟机与容器"}
      className={styles.planned}
    >
      {node.state !== "ready" && (
        <span className={styles.stale}>按上次上报容量</span>
      )}
      <div role="group" aria-label="已分配" className={styles.ledger}>
        <QuotaScale budget={budget} factor={node.cpuAllocationRatio} />
        <div className={styles.ram}>
          <span>内存已分配</span>
          <strong>
            {memoryKnown
              ? reading(taken, 1024) + " / " + reading(allow, 1024) + " GiB"
              : "—"}
          </strong>
        </div>
      </div>
    </section>
  );
}
