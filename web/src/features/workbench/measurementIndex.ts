import type { History } from "../../foundation/metrics";

// Partition once per snapshot. Keep the original window and point references so
// every consumer follows latestMetric's freshness and same-time summation rules.
export function indexSnapshot(
  history: History | undefined,
  key: "assetId" | "nodeId",
) {
  const groups = new Map<string, History>();
  if (!history) return groups;
  for (const series of history.series) {
    if (
      series.metric !== "cpu" &&
      series.metric !== "memory" &&
      series.metric !== "cpu_capacity" &&
      series.metric !== "memory_capacity"
    )
      continue;
    const owner = series[key];
    let item = groups.get(owner);
    if (!item) {
      item = { ...history, series: [] };
      groups.set(owner, item);
    }
    item.series.push(series);
  }
  return groups;
}
