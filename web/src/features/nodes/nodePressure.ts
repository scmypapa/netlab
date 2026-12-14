import type { History } from "../../foundation/metrics";

type Sensor = "cpu" | "cpu_capacity" | "memory" | "memory_capacity";
type Bucket = { time: number } & Partial<Record<Sensor, number>>;
export type HostLoad = { time: number; cpu?: number; ram?: number };

// Display only; neither temperature nor a scheduling signal.
export const liveWindow = 20_000;
export function pressure(value: number | undefined) {
  if (value === undefined) return "unknown";
  if (value >= 0.9) return "constrained";
  if (value >= 0.8) return "elevated";
  return "measured";
}
export type Band = ReturnType<typeof pressure>;
function ratio(used?: number, total?: number) {
  if (
    used === undefined ||
    !Number.isFinite(used) ||
    !total ||
    !Number.isFinite(total)
  )
    return;
  return used / total;
}

// A single pass, one bucket per node. Do not fill missing sensors from an
// earlier time or from the separate scheduling capacity.
export function indexLoads(history?: History) {
  const result = new Map<string, HostLoad>();
  if (!history) return result;
  const end = Date.parse(history.end);
  if (!Number.isFinite(end)) return result;
  const groups = new Map<string, Bucket>();
  for (const {
    nodeId,
    metric,
    points,
    assetId,
    instanceId,
  } of history.series) {
    if (
      !nodeId ||
      assetId ||
      instanceId ||
      (metric !== "cpu" &&
        metric !== "memory" &&
        metric !== "cpu_capacity" &&
        metric !== "memory_capacity")
    )
      continue;
    let bucket = groups.get(nodeId);
    for (const { time, value } of points) {
      const at = Date.parse(time);
      if (
        !Number.isFinite(at) ||
        at > end ||
        end - at >= liveWindow ||
        (bucket && at < bucket.time)
      )
        continue;
      if (!bucket || at > bucket.time) bucket = { time: at };
      // Mark conflicting duplicates as missing, not idle or saturated.
      bucket[metric] =
        (bucket[metric] === undefined || bucket[metric] === value) &&
        Number.isFinite(value) &&
        value >= 0
          ? value
          : NaN;
    }
    if (bucket) groups.set(nodeId, bucket);
  }
  for (const [id, b] of groups)
    result.set(id, {
      time: b.time,
      cpu: ratio(b.cpu, b.cpu_capacity),
      ram: ratio(b.memory, b.memory_capacity),
    });
  return result;
}

export function currentLoad(
  load: HostLoad | undefined,
  state: string | undefined,
  now: number,
) {
  if (
    !load ||
    state !== "ready" ||
    now - load.time >= liveWindow ||
    load.time - now > liveWindow
  )
    return;
  return load;
}
export function classifyLoad(load: HostLoad | undefined): {
  band: Band;
  driver: string;
} {
  const cpu = load?.cpu,
    ram = load?.ram;
  if (cpu === undefined || ram === undefined)
    return { band: pressure(undefined), driver: "" };
  const driver = cpu === ram ? "CPU 与内存" : cpu > ram ? "CPU" : "内存";
  return { band: pressure(Math.max(cpu, ram)), driver };
}
