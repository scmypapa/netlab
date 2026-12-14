import { indexSnapshot } from "./measurementIndex";
import { ActionIcon, Progress, SegmentedControl } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Cpu,
  Gauge,
  HardDrive,
  Maximize2,
  MemoryStick,
  Minimize2,
} from "lucide-react";
import {
  useId,
  useState,
  useMemo,
  type ReactNode,
  type CSSProperties,
} from "react";
import { api, type Asset, type Node } from "../../api/client";
import { Empty, ErrorMessage, Loading } from "../../foundation/Feedback";
import { MetricChart } from "../../foundation/MetricChart";
import { byteUnit, reading } from "../../foundation/format";
import { latestMetric, type Metric } from "../../foundation/metrics";
import { useMetricWindow } from "../../foundation/useMetricWindow";
import { MetricToolbar } from "./MetricToolbar";
import styles from "./PerformanceWorkspace.module.css";

type Scope =
  | { environmentId: string; assets: Asset[]; onAsset: (asset: Asset) => void }
  | { node?: Node; nodes?: Node[]; onNode?: (node: Node) => void };
type Plot = "cpu" | "memory" | "network" | "disk" | "storage";
const plots: Record<
  Plot,
  {
    title: string;
    unit: string;
    scale: number;
    measures: Metric[];
    icon: ReactNode;
    color: string;
  }
> = {
  cpu: {
    title: "CPU",
    unit: "核",
    scale: 1,
    measures: ["cpu"],
    icon: <Cpu size={17} />,
    color: "var(--chart-1)",
  },
  memory: {
    title: "内存",
    unit: "GiB",
    scale: 2 ** 30,
    measures: ["memory"],
    icon: <MemoryStick size={17} />,
    color: "var(--chart-2)",
  },
  network: {
    title: "资产网络",
    unit: "B/s",
    scale: 1,
    measures: ["receive", "transmit"],
    icon: <Activity size={17} />,
    color: "var(--chart-4)",
  },
  disk: {
    title: "磁盘 I/O",
    unit: "B/s",
    scale: 1,
    measures: ["disk_read", "disk_write"],
    icon: <HardDrive size={17} />,
    color: "var(--chart-3)",
  },
  storage: {
    title: "节点工作盘",
    unit: "GiB",
    scale: 2 ** 30,
    measures: ["disk_used"],
    icon: <HardDrive size={17} />,
    color: "var(--chart-6)",
  },
};

export default function PerformanceWorkspace(props: Scope) {
  const environmentId =
    "environmentId" in props ? props.environmentId : undefined;
  const node = "node" in props ? props.node : undefined;
  const period = useMetricWindow();
  const { range, live } = period;
  const graphId = useId();
  const [expanded, setExpanded] = useState<Plot>();
  const [lastLead, setLead] = useState<Plot>("cpu");
  const focusMetric = (key: Plot) => {
    setLead(key);
    setExpanded(expanded === key ? undefined : key);
  };
  const [ranking, setRanking] = useState<"cpu" | "memory">("cpu");
  const query = useQuery({
    queryKey: [
      "resource-history",
      environmentId ?? "nodes",
      node?.id ?? "all",
      range,
    ],
    queryFn: ({ signal }) =>
      environmentId
        ? api.environmentMetrics(environmentId, Number(range), signal)
        : api.nodeMetrics(Number(range), node?.id, signal, true),
    refetchInterval: live ? 10_000 : false,
    refetchOnWindowFocus: live,
  });
  const snapshot = useQuery({
    queryKey: [
      "resource-snapshot",
      environmentId ?? "nodes",
      node?.id ?? "all",
    ],
    queryFn: ({ signal }) =>
      environmentId
        ? api.metrics(environmentId, "", 60, signal)
        : api.nodeMetrics(60, node?.id, signal),
    refetchInterval: live ? 10_000 : false,
    refetchOnWindowFocus: live,
  });
  const history = query.data;
  const current = snapshot.isError ? undefined : snapshot.data;
  const total = (metric: Metric) => latestMetric(current, metric);
  const assets = "assets" in props ? props.assets : [];
  const choices: Plot[] = environmentId
    ? ["cpu", "memory", "network", "disk"]
    : ["cpu", "memory", "disk", "storage"];
  const lead = choices.includes(lastLead) ? lastLead : "cpu";
  // A comparison keeps the last expanded reading prominent. A refresh cannot
  // reorder metrics under the pointer, even when the largest consumer changes.
  const ordered = [lead, ...choices.filter((k) => k !== lead)];
  const cpuCapacity = environmentId
    ? assets.reduce((sum, asset) => sum + asset.resources.cpu, 0)
    : total("cpu_capacity");
  const memoryCapacity = environmentId
    ? assets.reduce(
        (sum, asset) => sum + asset.resources.memoryMiB * 2 ** 20,
        0,
      )
    : total("memory_capacity");
  const capacity = (key: Plot) =>
    key === "cpu"
      ? cpuCapacity
      : key === "memory"
        ? memoryCapacity
        : key === "storage"
          ? total("disk_capacity")
          : undefined;
  const units = (key: Plot) => {
    const item = plots[key];
    if (key !== "disk" && key !== "network") return item;
    let peak = Math.max(...item.measures.map((metric) => total(metric) ?? 0));
    for (const series of history?.series ?? [])
      if (item.measures.includes(series.metric))
        for (const point of series.points) peak = Math.max(peak, point.value);
    return { ...item, ...byteUnit(peak, true) };
  };
  const key = environmentId ? "assetId" : "nodeId";
  const byOwner = useMemo(() => indexSnapshot(current, key), [current, key]);
  const ranked = (
    environmentId
      ? assets.map((asset) => {
          const detail = byOwner.get(asset.id);
          return {
            id: asset.id,
            name: asset.name,
            cpu: latestMetric(detail, "cpu"),
            memory: latestMetric(detail, "memory"),
            cpuCapacity: asset.resources.cpu,
            memoryCapacity: asset.resources.memoryMiB * 2 ** 20,
            select: () => "onAsset" in props && props.onAsset(asset),
          };
        })
      : ("nodes" in props ? (props.nodes ?? []) : []).map((item) => ({
          id: item.id,
          name: item.name,
          cpu: latestMetric(byOwner.get(item.id), "cpu"),
          memory: latestMetric(byOwner.get(item.id), "memory"),
          cpuCapacity: latestMetric(byOwner.get(item.id), "cpu_capacity"),
          memoryCapacity: latestMetric(byOwner.get(item.id), "memory_capacity"),
          select: () => "onNode" in props && props.onNode?.(item),
        }))
  ).sort((a, b) => (b[ranking] ?? -1) - (a[ranking] ?? -1));
  const failures = [query.error, snapshot.error].filter(
    (error, i, all) =>
      error && all.findIndex((value) => value?.message === error.message) === i,
  );
  return (
    <section
      className={styles.workspace}
      aria-label={environmentId ? "环境性能" : node ? "节点性能" : "集群性能"}
    >
      <MetricToolbar
        window={period}
        rangeLabel="性能时间范围"
        refreshLabel="刷新性能"
        loading={query.isFetching || snapshot.isFetching}
        onRefresh={() => {
          void query.refetch();
          void snapshot.refetch();
        }}
      >
        <Gauge size={18} />
        <strong>
          {environmentId ? "环境性能" : node ? "节点性能" : "集群性能"}
        </strong>
      </MetricToolbar>
      {failures.map((error) => (
        <ErrorMessage key={error!.message} error={error} />
      ))}
      {query.isPending ? (
        <Loading />
      ) : query.error ? null : !history?.series.some(
          (series) => series.points.length,
        ) ? (
        <Empty icon={<Gauge size={32} />} title="暂无性能记录" />
      ) : (
        <div className={styles.details}>
          <div
            id={graphId}
            className={styles.charts}
            data-expanded={Boolean(expanded)}
            data-primary={lead}
          >
            {ordered.map((key) => {
              const item = units(key);
              const used = total(item.measures[0]);
              const limit = capacity(key);
              const comparisons = item.measures.length > 1;
              const visible = !expanded || expanded === key;
              const primary = lead === key;
              const title =
                !environmentId && key === "disk" ? "工作盘 I/O" : item.title;
              const measured = history.series.some(
                (series) =>
                  item.measures.includes(series.metric) && series.points.length,
              );
              return (
                <section
                  key={key}
                  className={styles.trend}
                  aria-label={title + "趋势"}
                  data-primary={primary}
                  data-visible={visible}
                  style={{ "--metric-color": item.color } as CSSProperties}
                >
                  <div className={styles.metricHeader}>
                    <button
                      className={styles.metric}
                      aria-pressed={expanded === key}
                      aria-controls={graphId}
                      onClick={() => focusMetric(key)}
                    >
                      <span className={styles.metricLabel}>
                        {item.icon}
                        {title}
                      </span>
                      <span className={styles.metricValue}>
                        {reading(used, item.scale)}
                        <small>{item.unit}</small>
                      </span>
                      {comparisons ? (
                        <span className={styles.secondary}>
                          {key === "network" ? "发送" : "写入"}{" "}
                          {reading(total(item.measures[1]), item.scale)}{" "}
                          {item.unit}
                        </span>
                      ) : limit !== undefined ? (
                        <span className={styles.secondary}>
                          {environmentId ? "已配置" : "总容量"}{" "}
                          {reading(limit, item.scale)} {item.unit}
                        </span>
                      ) : null}
                    </button>
                    <ActionIcon
                      size="lg"
                      variant="subtle"
                      color="gray"
                      aria-label={
                        (expanded === key ? "收起" : "放大") + item.title
                      }
                      title={(expanded === key ? "收起" : "放大") + item.title}
                      onClick={() => focusMetric(key)}
                    >
                      {expanded === key ? (
                        <Minimize2 size={16} />
                      ) : (
                        <Maximize2 size={16} />
                      )}
                    </ActionIcon>
                  </div>
                  {visible &&
                    (measured ? (
                      <MetricChart
                        history={history}
                        measures={item.measures}
                        unit={item.unit}
                        scale={item.scale}
                        seriesBy="metric"
                        colors={[item.color, "var(--chart-6)"]}
                      />
                    ) : (
                      <div className={styles.missing} role="status">
                        暂无采样
                      </div>
                    ))}
                </section>
              );
            })}
          </div>
          {ranked.length > 0 && (
            <aside className={styles.ranking}>
              <div className={styles.chartHeading}>
                <h3>{environmentId ? "资产负载" : "节点负载"}</h3>
                <SegmentedControl
                  size="xs"
                  aria-label="负载排序"
                  value={ranking}
                  onChange={(value) => setRanking(value as "cpu" | "memory")}
                  data={[
                    { value: "cpu", label: "CPU" },
                    { value: "memory", label: "内存" },
                  ]}
                />
              </div>
              <div className={styles.assetList}>
                {ranked.map((item) => {
                  const used = item[ranking],
                    limit =
                      ranking === "cpu"
                        ? item.cpuCapacity
                        : item.memoryCapacity;
                  return (
                    <button
                      className={styles.asset}
                      key={item.id}
                      onClick={item.select}
                    >
                      <div className={styles.assetHeading}>
                        <span>{item.name}</span>
                        <strong>
                          {reading(used, ranking === "cpu" ? 1 : 2 ** 30)}{" "}
                          <small>{ranking === "cpu" ? "核" : "GiB"}</small>
                        </strong>
                      </div>
                      {used !== undefined &&
                        limit !== undefined &&
                        limit > 0 && (
                          <Progress
                            aria-label={
                              item.name +
                              " " +
                              (ranking === "cpu" ? "CPU" : "内存") +
                              " 占用"
                            }
                            size={4}
                            radius="xl"
                            color={plots[ranking].color}
                            value={Math.min(100, (used / limit) * 100)}
                          />
                        )}
                    </button>
                  );
                })}
              </div>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
