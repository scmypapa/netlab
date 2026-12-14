import type { Page } from "@playwright/test";
import type { Node } from "../src/api/client";

export type Trace = {
  name: string;
  cpu: number;
  ram: number;
  state?: string;
  age?: number;
  missing?: boolean;
  split?: boolean;
  duplicate?: boolean;
  logical?: number;
  assigned?: number;
  multiple?: number;
  measured?: number;
};
export const traces: Trace[] = [
  { name: "kvm-a", cpu: 0.38, ram: 0.46 },
  { name: "kvm-b", cpu: 0.931, ram: 0.68 },
  { name: "kvm-c", cpu: 0.55, ram: 0.84 },
  { name: "kvm-d", cpu: 0.99, ram: 0.99, state: "offline" },
];

// Fractions and times are controlled here only; the app reads actual series
// and its regular 60 s endpoint, not flags passed by the fixture.
export async function racks(page: Page, rows: Trace[] = traces, error = false) {
  const writes: string[] = [],
    files: string[] = [];
  const start = Date.now();
  const nodes: Node[] = rows.map((row, i) => ({
    id: "node-" + i,
    name: row.name,
    endpoint: "https://node-" + i + ".example:9443",
    state: row.state ?? "ready",
    capacity: { cpu: row.logical ?? 32, memoryMiB: 131072, diskGiB: 2048 },
    reserved: {
      cpu: row.assigned ?? [16, 48, 24, 8][i % 4],
      memoryMiB: [32, 64, 36, 8][i % 4] * 1024,
      diskGiB: 256,
    },
    capabilities: ["vm", "container"],
    slots: 8,
    cpuAllocationRatio: row.multiple ?? 4,
    memoryReserveMiB: 0,
    allocatableMemoryMiB: 131072 - Math.floor(131072 / 10),
    observedAt: new Date(start).toISOString(),
  }));
  page.on("request", (req) => {
    if (req.method() !== "GET") writes.push(req.method() + " " + req.url());
    if (req.resourceType() === "script") files.push(req.url());
  });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(
      "/api/v1/",
      "",
    );
    if (path === "identity")
      return route.fulfill({
        json: { id: "admin", name: "admin", administrator: true },
      });
    if (path === "nodes") return route.fulfill({ json: nodes });
    if (path !== "nodes/metrics")
      return route.fulfill({ status: 404, json: { message: path } });
    if (error)
      return route.fulfill({ status: 503, json: { message: "等待监测服务" } });
    const end = Date.now(),
      stamp = (offset: number) => new Date(end - offset).toISOString();
    const series = rows.flatMap((r, i) => {
      const at = (r.age ?? 0) * 1000;
      const samples = Object.entries({
        cpu: (r.measured ?? 32) * r.cpu,
        cpu_capacity: r.measured ?? 32,
        memory: Math.round(128 * 2 ** 30 * r.ram),
        ...(!r.missing && { memory_capacity: 128 * 2 ** 30 }),
      }).map(([metric, reading]) => {
        const isCpu = metric === "cpu";
        const profile = metric.endsWith("capacity")
          ? [1, 1, 1, 1, 1, 1, 1]
          : isCpu
            ? [0.72, 0.38, 0.57, 0.82, 0.74, 0.92, 1]
            : [0.92, 0.93, 0.94, 0.88, 0.91, 0.97, 1];
        return {
          nodeId: nodes[i].id,
          assetId: "",
          instanceId: "",
          metric,
          points: profile.map((sample, j) => ({
            time: stamp(
              at +
                10000 * (6 - j) +
                (r.split && metric === "memory_capacity" ? 1000 : 0),
            ),
            value: sample * reading,
          })),
        };
      });
      if (r.duplicate)
        samples.push({
          ...samples[0],
          points: [{ time: stamp(at), value: 0 }],
        });
      return samples;
    });
    return route.fulfill({
      json: { start: stamp(60000), end: stamp(0), stepSeconds: 10, series },
    });
  });
  await page.goto("/resources");
  return { writes, files };
}
