import type { Page } from "@playwright/test";
import type {
  Environment,
  EnvironmentSpec,
  EnvironmentState,
  Operation,
  Schema,
} from "../src/api/client";

const timestamp = "2026-12-14T00:00:00Z";
export const addresses = [
  ["web-01", 11],
  ["web-02", 12],
  ["app-01", 21],
  ["queue-01", 30],
  ["db-01", 41],
  ["db-02", 42],
] as const;

export function orderSpec(): EnvironmentSpec {
  const networks = [10, 20].map((net, i) => ({
    id: "net" + net,
    name: i ? "数据网" : "入口网",
    cidr: `10.42.${net}.0/24`,
    gateway: `10.42.${net}.1`,
    accessAddress: `10.42.${net}.254`,
    ...(!i ? { dnsAssetId: "app-01" } : {}),
  }));
  return {
    networks,
    routers: [
      {
        id: "router",
        name: "rtr-01",
        interfaces: networks.map((n) => ({
          id: "r-" + n.id,
          networkId: n.id,
          address: n.gateway,
        })),
      },
    ],
    assets: addresses.map(([id, last], index) => ({
      id,
      name: id,
      templateId: index >= 4 ? "vm" : "container",
      resources: { cpu: 2, memoryMiB: 4096, diskGiB: 20 },
      interfaces: (id === "app-01" ? [10, 20] : [index <= 2 ? 10 : 20]).map(
        (net, i) => ({
          id: id + "-" + net,
          networkId: "net" + net,
          address: `10.42.${net}.${last}`,
          primary: i === 0,
          mac: `02:00:00:00:${net}:${last}`,
        }),
      ),
      ...(index === 4
        ? { guest: { files: { "/etc/example": "preserve" } } }
        : {}),
    })),
    services: [
      {
        id: "svc1",
        interfaceId: "app-01-10",
        assetId: "app-01",
        targetPort: 8080,
        protocol: "tcp",
      },
    ],
  };
}
export function operation(kind: string): Operation {
  return {
    id: "op",
    environmentId: "order",
    kind,
    state: "failed",
    phase: "failed",
    completed: 0,
    total: 6,
    retryable: true,
    error: "关机超时",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
export async function lab(page: Page) {
  const spec = orderSpec();
  const env: Environment = {
    id: "order",
    name: "订单联调",
    projectId: "p",
    revision: 7,
    status: "running",
    permissions: [
      "read",
      "operate",
      "compose",
      "session",
      "access",
      "file",
      "observe",
      "manage",
    ],
    spec,
    appliedSpec: spec,
    view: {},
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const state: EnvironmentState = {
    id: env.id,
    status: "running",
    revision: 7,
    assets: spec.assets.map((a, i) => ({
      assetId: a.id,
      nodeId: i < 3 ? "kvm-a" : "kvm-b",
      state: "running",
      instanceId: a.id + "-current",
      observedAt: timestamp,
    })),
    updatedAt: timestamp,
  };
  const writes: { path: string; body: unknown }[] = [];
  const templates = ["vm", "container"].map((kind) => ({
    id: kind,
    name: kind === "vm" ? "Linux VM" : "Linux",
    kind,
    state: "ready",
    initialization: kind === "vm" ? "cloud-init" : "none",
    version: 1,
    source: "fixture",
    os: "linux",
    resources: spec.assets[0].resources,
  }));
  const previews: Schema<"ChangeRequest">[] = [];
  const setup = {
    env,
    state,
    writes,
    templates,
    previews,
    preview: async (
      body: Schema<"ChangeRequest">,
    ): Promise<Schema<"ChangePreview">> => {
      const app = body.spec.assets.find((a) => a.id === "app-01")!;
      const names =
        app.interfaces[0].address !== "10.42.10.21"
          ? ["app-01", "web-01", "web-02"]
          : ["app-01"];
      return {
        revision: env.revision,
        changes: names.map((id) => ({
          kind: "asset",
          effect: "update",
          id,
          name: id,
          requiresStop: true,
        })),
      };
    },
    retryStatus: 202,
    applyStatus: 202,
    setStop(last: string) {
      state.operation = operation("stop");
      state.status =
        last === "stopped"
          ? "stopped"
          : last === "running"
            ? "running"
            : "unknown";
      for (const a of state.assets)
        a.state = a.assetId === "db-02" ? last : "stopped";
      state.stopProgress = {
        operationId: "op",
        confirmedAssetIds: state.assets
          .filter((a) => a.state === "stopped")
          .map((a) => a.assetId),
        pendingAssetIds: last === "stopped" ? [] : ["db-02"],
        retryAssetIds: last === "running" ? ["db-02"] : [],
      };
    },
  };
  await page.route("**/api/v1/**", async (route) => {
    const r = route.request(),
      path = new URL(r.url()).pathname.slice("/api/v1".length);
    if (path.endsWith("/events")) return route.fulfill({ status: 204 });
    if (r.method() !== "GET") {
      const body = r.postDataJSON();
      if (path.endsWith("/changes") && !body.apply) {
        previews.push(body);
        return route.fulfill({ json: await setup.preview(body) });
      }
      writes.push({ path, body });
      if (path.endsWith("/changes") && setup.applyStatus === 409)
        return route.fulfill({
          status: 409,
          json: { detail: "影响范围已变化" },
        });
      if (path.endsWith("/retry")) {
        if (setup.retryStatus === 409)
          return route.fulfill({ status: 409, json: { detail: "范围变化" } });
        setup.setStop("stopped");
      }
      if (path.endsWith("/draft")) return route.fulfill({ status: 204 });
      return route.fulfill({
        status: 202,
        json: { ...operation("change"), state: "queued", retryable: false },
      });
    }
    const json: Record<string, unknown> = {
      "/identity": { id: "operator", name: "Demo", administrator: true },
      "/environments/order": env,
      "/environments/order/state": state,
      "/environments/order/services": [],
      "/environments/order/storage": {
        bytes: 1024 ** 3,
        baseBytes: 0,
        locations: [],
      },
      "/operations": state.operation ? [state.operation] : [],
      "/templates": templates,
      "/volumes": [],
      "/storage-pools": [],
      "/nodes": [],
    };
    if (!(path in json))
      return route.fulfill({ status: 404, json: { detail: path } });
    return route.fulfill({ json: json[path] });
  });
  return setup;
}
