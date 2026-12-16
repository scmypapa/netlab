import { expect, test, type Page } from "@playwright/test";
import type { EnvironmentSpec, Schema } from "../src/api/client";

type Packet = Schema<"CapturePacket">;
type Flow = Schema<"CaptureFlow">;
// Browser interaction fixtures; real packet collection is verified on Linux separately.
const instant = Date.parse("2026-10-23T08:00:00Z");
const timestamp = (offset = 0) => new Date(instant + offset).toISOString();
const resources = { cpu: 2, memoryMiB: 2048, diskGiB: 24 };
const assets = [
  ["dc", "DC01", "172.22.1.2", "internal"],
  ["oa", "YINYU-OA01", "172.22.1.18", "internal"],
  ["win7", "YINYU-WIN7", "172.22.1.21", "internal"],
  ["web", "ubuntu-web01", "10.66.0.15", "entry"],
].map(([id, name, address, networkId], index) => ({
  id,
  name,
  templateId: id === "web" ? "linux" : "windows",
  resources,
  interfaces: [
    {
      id: `nic-${id}`,
      networkId,
      address,
      mac: `02:00:00:00:00:${String(index + 2).padStart(2, "0")}`,
      primary: true,
    },
  ],
}));
const spec = {
  assets,
  networks: [
    {
      id: "entry",
      name: "Entry LAN",
      cidr: "10.66.0.0/24",
      gateway: "10.66.0.1",
    },
    {
      id: "internal",
      name: "Internal LAN",
      cidr: "172.22.1.0/24",
      gateway: "172.22.1.1",
    },
  ],
};
assets[3].interfaces.push({
  id: "nic-web-internal",
  networkId: "internal",
  address: "172.22.1.15",
  mac: "02:00:00:00:01:05",
  primary: false,
});
const retention: Schema<"PacketRetention"> = {
  status: "recording",
  limitBytes: 1 << 30,
  usedBytes: 3 * 2 ** 20,
  oldestAt: timestamp(-60000),
  newestAt: timestamp(60000),
};

function frame(number: number, dns = number % 4 === 0): Packet {
  return {
    id: `node-a:ring:${number}`,
    number,
    time: timestamp(number * 10),
    nodeId: "node-a",
    assetId: "win7",
    interfaceId: "nic-win7",
    networkId: "internal",
    interfaceIndex: 0,
    source: "172.22.1.21",
    destination: dns ? "172.22.1.2" : "172.22.1.18",
    sourcePort: dns ? 63574 : 50000,
    destinationPort: dns ? 53 : 80,
    protocol: dns ? "UDP" : "TCP",
    length: 54,
    capturedLength: 54,
    summary: dns
      ? `UDP frame ${number} · 63574 → 53 Len=12`
      : `TCP frame ${number} · 50000 → 80 [ACK] Seq=1 Ack=1 Len=0`,
  };
}
function detail(packet: Packet): Schema<"CapturePacketDetail"> {
  const http = packet.protocol === "HTTP";
  const transport = packet.transportProtocol ?? packet.protocol;
  const payload = http
    ? Buffer.from("GET / HTTP/1.1\r\nHost: lab.example\r\n\r\n")
    : Buffer.alloc(0);
  const result: Schema<"CapturePacketDetail"> = {
    packet,
    hex:
      packet.protocol === "UDP"
        ? "0011223344550200000000040800450000280001400040110000ac160115ac160102f856003500140000000000000000000000000000"
        : "00112233445502000000000408004500" +
          (40 + payload.length).toString(16).padStart(4, "0") +
          "0001400040060000ac160115ac160112c350005000000001000000015010ffff00000000" +
          payload.toString("hex"),
    layers: [
      {
        name: "frame",
        label: `Frame ${packet.number}: ${packet.length} bytes`,
        offset: 0,
        length: packet.length,
        children: [],
      },
      {
        name: "eth",
        label: "Ethernet II",
        offset: 0,
        length: 14,
        children: [
          {
            name: "eth.dst",
            label: "Destination: 00:11:22:33:44:55",
            offset: 0,
            length: 6,
            children: [],
          },
          {
            name: "eth.src",
            label: "Source: 02:00:00:00:00:04",
            offset: 6,
            length: 6,
            children: [],
          },
        ],
      },
      {
        name: "ip",
        label: "Internet Protocol Version 4",
        offset: 14,
        length: 20,
        children: [
          {
            name: "ip.src",
            label: `Source Address: ${packet.source}`,
            offset: 26,
            length: 4,
            children: [],
          },
          {
            name: "ip.dst",
            label: `Destination Address: ${packet.destination}`,
            offset: 30,
            length: 4,
            children: [],
          },
        ],
      },
      {
        name: transport.toLowerCase(),
        label:
          packet.protocol === "UDP"
            ? "User Datagram Protocol"
            : "Transmission Control Protocol",
        offset: 34,
        length: packet.protocol === "UDP" ? 8 : 20,
        children: [
          {
            name: `${transport.toLowerCase()}.srcport`,
            label: `Source Port: ${packet.sourcePort}`,
            offset: 34,
            length: 2,
            children: [],
          },
          {
            name: `${transport.toLowerCase()}.dstport`,
            label: `Destination Port: ${packet.destinationPort}`,
            offset: 36,
            length: 2,
            children: [],
          },
        ],
      },
    ],
  };
  if (http)
    result.layers.push({
      name: "http",
      label: "Hypertext Transfer Protocol",
      offset: 54,
      length: payload.length,
      children: [
        {
          name: "http.request.method",
          label: "Request Method: GET",
          offset: 54,
          length: 3,
          children: [],
        },
      ],
    });
  return result;
}
function flow(
  source: string,
  destination: string,
  extra: Partial<Flow> = {},
): Flow {
  return {
    source,
    destination,
    sourcePort: 50000,
    destinationPort: 80,
    protocol: "TCP",
    bytes: 24000,
    packets: 24,
    bytesPerSecond: 2400,
    firstSeen: timestamp(),
    lastSeen: timestamp(500),
    ...extra,
  };
}
const initialFlows: Flow[] = [
  flow("02:00:00:00:00:04", "ff:ff:ff:ff:ff:ff", {
    networkId: "internal",
    protocol: "ARP",
    sourcePort: 0,
    destinationPort: 0,
    bytes: 60,
    bytesPerSecond: 0,
  }),
  flow("172.22.1.21", "172.22.1.2", {
    sourceAssetId: "win7",
    destinationAssetId: "dc",
    networkId: "internal",
    protocol: "UDP",
    sourcePort: 63574,
    destinationPort: 53,
    bytes: 128,
    bytesPerSecond: 0,
  }),
  flow("172.22.1.2", "172.22.1.21", {
    sourceAssetId: "dc",
    destinationAssetId: "win7",
    networkId: "internal",
    protocol: "UDP",
    sourcePort: 53,
    destinationPort: 63574,
    bytes: 256,
  }),
  flow("172.22.1.21", "172.22.1.18", {
    sourceAssetId: "win7",
    destinationAssetId: "oa",
    networkId: "internal",
  }),
  flow("172.22.1.18", "172.22.1.21", {
    sourceAssetId: "oa",
    destinationAssetId: "win7",
    networkId: "internal",
    sourcePort: 80,
    destinationPort: 50000,
    bytes: 260000,
  }),
  flow("10.66.0.15", "224.0.0.251", {
    sourceAssetId: "web",
    networkId: "entry",
    protocol: "UDP",
    bytes: 160,
    bytesPerSecond: 0,
  }),
  flow("10.66.0.15", "ff02::fb", {
    sourceAssetId: "web",
    networkId: "entry",
    protocol: "UDP",
    bytes: 80,
    bytesPerSecond: 0,
  }),
  flow("172.22.1.18", "172.22.1.255", {
    sourceAssetId: "oa",
    networkId: "internal",
    protocol: "UDP",
    bytes: 120,
    bytesPerSecond: 0,
  }),
  flow("172.22.1.2", "ff:ff:ff:ff:ff:ff", {
    sourceAssetId: "dc",
    networkId: "internal",
    protocol: "ARP",
    bytes: 60,
    bytesPerSecond: 0,
  }),
  flow("172.22.1.1", "172.22.1.18", {
    destinationAssetId: "oa",
    networkId: "internal",
  }),
];
const alert: Schema<"SecurityAlert"> = {
  sourceAssetName: "YINYU-WIN7",
  destinationAssetName: "YINYU-OA01",
  id: 101,
  environmentId: "env",
  nodeId: "node-a",
  interfaceId: "nic-win7",
  networkId: "internal",
  sourceAssetId: "win7",
  destinationAssetId: "oa",
  source: "172.22.1.21",
  destination: "172.22.1.18",
  sourcePort: 50000,
  destinationPort: 80,
  protocol: "TCP",
  appProtocol: "http",
  generatorId: 1,
  signatureId: 2100001,
  revision: 1,
  severity: 1,
  signature: "ET WEB_SERVER Suspicious request",
  category: "Web Application Attack",
  count: 3,
  firstSeen: timestamp(),
  lastSeen: timestamp(1000),
};

async function fixture(page: Page, scene: EnvironmentSpec = spec) {
  const requests: { method: string; url: URL }[] = [];
  const packets = Array.from({ length: 36 }, (_, index) => frame(index + 1));
  const state = {
    flows: [...initialFlows],
    packets,
    older: [] as Packet[],
    nextCursor: undefined as string | undefined,
    packetReply: undefined as ((url: URL) => Packet[]) | undefined,
    alerts: [alert],
    olderAlerts: [] as Schema<"SecurityAlert">[],
    retention: { ...retention },
  };
  const byId = new Map(packets.map((packet) => [packet.id!, packet]));
  await page.addInitScript(() => {
    const streams: EventTarget[] = [];
    class Events extends EventTarget {
      onopen: (() => void) | null = null;
      constructor() {
        super();
        streams.push(this);
        setTimeout(() => this.onopen?.(), 0);
      }
      close() {
        streams.splice(streams.indexOf(this), 1);
      }
    }
    Object.assign(window, { EventSource: Events, trafficTestStreams: streams });
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    requests.push({ method: request.method(), url });
    let response: unknown;
    if (path === "/identity")
      response = { id: "admin", name: "admin", administrator: true };
    else if (path === "/templates")
      response = ["linux", "windows"].map((id) => ({
        id,
        name: id,
        kind: "vm",
        os: id === "linux" ? "Linux" : "Windows",
        state: "ready",
        version: 1,
        resources,
      }));
    else if (path === "/environments/env")
      response = {
        id: "env",
        projectId: "lab",
        name: "企业网络实验室",
        revision: 1,
        status: "running",
        permissions: ["read", "observe", "compose", "operate", "manage"],
        spec: scene,
        appliedSpec: scene,
        view: { positions: {} },
        createdAt: timestamp(),
        updatedAt: timestamp(),
      };
    else if (path === "/environments/env/state")
      response = {
        id: "env",
        revision: 1,
        status: "running",
        assets: scene.assets.map((asset) => ({
          assetId: asset.id,
          state: "running",
        })),
        updatedAt: timestamp(),
      };
    else if (
      path === "/environments/env/services" ||
      path === "/environments/env/operations"
    )
      response = [];
    else if (path === "/environments/env/view")
      return route.fulfill({ status: 204 });
    else if (path === "/environments/env/traffic")
      response = {
        flows: state.flows,
        errors: {},
        samplingRate: 1,
        windowSeconds: 60,
        omittedSamples: 0,
        retention: state.retention,
      };
    else if (path === "/environments/env/metrics")
      response = {
        start: timestamp(-3600000),
        end: timestamp(60000),
        stepSeconds: 60,
        series: scene.assets.flatMap((asset, index) =>
          ["receive", "transmit"].map((metric) => ({
            metric,
            assetId: asset.id,
            nodeId: "node-a",
            instanceId: asset.id,
            interfaceId: asset.interfaces[0].id,
            points: Array.from({ length: 62 }, (_, point) => ({
              time: timestamp((point - 60) * 60000),
              value:
                1500 +
                index * 300 +
                Math.abs(Math.sin(point / 5 + index)) * 4000,
            })),
          })),
        ),
      };
    else if (path === "/environments/env/security")
      response = {
        start: timestamp(-3600000),
        end: timestamp(60000),
        alerts: url.searchParams.has("before")
          ? state.olderAlerts
          : state.alerts,
        counts: { high: 3, medium: 0, low: 0 },
        sensors: [],
        ...(!url.searchParams.has("before") && state.olderAlerts.length
          ? { nextCursor: 101 }
          : {}),
      };
    else if (path === "/environments/env/captures")
      response = {
        segments: [
          {
            id: "saved",
            nodeId: "node-a",
            nodeName: "Compute A",
            environmentId: "env",
            assetIds: ["win7"],
            status: "stopped",
            startedAt: timestamp(),
            finishedAt: timestamp(1000),
            bytes: 4096,
            packets: 8,
            omittedFlows: 0,
          },
        ],
        errors: {},
      };
    else if (path === "/environments/env/packets/export")
      return route.fulfill({
        contentType: "application/octet-stream",
        body: Buffer.from("0a0d0d0a", "hex"),
      });
    else if (path === "/environments/env/packets") {
      const rows =
        state.packetReply?.(url) ??
        (url.searchParams.has("cursor") ? state.older : state.packets);
      for (const packet of rows) byId.set(packet.id!, packet);
      response = {
        packets: rows,
        retention: state.retention,
        errors: {},
        ...(!url.searchParams.has("cursor") && state.nextCursor
          ? { nextCursor: state.nextCursor }
          : {}),
      };
    } else if (path.startsWith("/environments/env/packets/")) {
      const packet = byId.get(decodeURIComponent(path.split("/").at(-1)!));
      if (!packet)
        return route.fulfill({
          status: 404,
          json: { detail: "报文已过保留期" },
        });
      response = detail(packet);
    } else
      return route.fulfill({
        status: 404,
        json: { detail: `未配置的测试接口：${path}` },
      });
    await route.fulfill({ json: response });
  });
  return { state, requests };
}
async function open(page: Page, view: "overview" | "packets" = "overview") {
  await page.goto(
    `/environments/env?view=traffic${view === "packets" ? "&traffic=packets" : ""}`,
  );
  await expect(
    page.getByRole("region", {
      name: view === "packets" ? "所选对象报文" : "资产通信图",
    }),
  ).toBeVisible();
}

test("进度事件只刷新任务状态，终态同步关联资源", async ({ page }) => {
  const { requests } = await fixture(page);
  await open(page);
  await page.waitForLoadState("networkidle");
  const count = (suffix: string) =>
    requests.filter(({ url }) => url.pathname.endsWith(suffix)).length;
  const states = count("/state"),
    operations = count("/operations"),
    services = count("/services");
  const emit = (kind: string, repeat = 1, phase = "prepare") =>
    page.evaluate(
      ({ kind, repeat, phase }) => {
        const streams = (
          window as typeof window & { trafficTestStreams: EventTarget[] }
        ).trafficTestStreams;
        for (let i = 0; i < repeat; i++)
          for (const stream of streams)
            stream.dispatchEvent(
              new MessageEvent(kind, { data: JSON.stringify({ phase }) }),
            );
      },
      { kind, repeat, phase },
    );
  await emit("operation.progress", 100);
  await expect.poll(() => count("/state")).toBe(states + 1);
  await expect.poll(() => count("/operations")).toBe(operations + 1);
  await page.waitForLoadState("networkidle");
  expect(count("/services")).toBe(services);
  for (const [index, phase] of ["complete", "rolled-back"].entries()) {
    await emit("operation.progress", 1, phase);
    await expect.poll(() => count("/services")).toBe(services + index + 1);
  }
  for (const [index, kind] of [
    "succeeded",
    "failed",
    "partially_applied",
  ].entries()) {
    await emit(`operation.${kind}`);
    await expect.poll(() => count("/services")).toBe(services + index + 3);
  }
});

test("离开概览会取消在途历史请求", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await fixture(page);
  await open(page, "packets");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/environments/env/metrics?**", async (route) => {
    await held;
    await route.fulfill({
      json: {
        start: timestamp(),
        end: timestamp(1000),
        stepSeconds: 10,
        series: [],
      },
    });
  });
  const requested = page.waitForRequest((request) =>
    request.url().includes("/env/metrics?"),
  );
  await page.getByRole("button", { name: "返回流量概览", exact: true }).click();
  const request = await requested;
  const cancelled = page.waitForEvent("requestfailed", {
    predicate: (failed) => failed === request,
  });
  try {
    await page.getByRole("button", { name: "查看报文", exact: true }).click();
    await cancelled;
    expect(request.failure()?.errorText).toContain("ERR_ABORTED");
  } finally {
    release();
  }
});
const packetCalls = (
  requests: Awaited<ReturnType<typeof fixture>>["requests"],
) => requests.filter(({ url }) => url.pathname.endsWith("/packets"));

test("沿场景原线显示告警，点击后关联报文并返回", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  const { state, requests } = await fixture(page);
  state.alerts = [
    {
      ...alert,
      sourceAssetId: "web",
      sourceAssetName: "ubuntu-web01",
      source: "172.22.1.15",
      interfaceId: "nic-web-internal",
    },
    ...[
      "TLS certificate expired",
      "Unexpected DNS response",
      "HTTP invalid host",
      "TLS unknown issuer",
    ].map((signature, i) => ({
      ...alert,
      id: 90 - i,
      signature,
      severity: (i % 2) + 2,
      lastSeen: timestamp(-(i + 1) * 160000),
      firstSeen: timestamp(-(i + 1) * 160000),
      count: i + 1,
    })),
  ];
  state.packets = state.packets
    .filter((p) => p.protocol === "TCP")
    .map((p) => ({
      ...p,
      source: "172.22.1.15",
      assetId: "web",
      interfaceId: "nic-web-internal",
    }));
  await open(page);
  await expect(page.getByText(alert.signature).first()).toBeVisible();
  await expect(page.locator("[data-wire]")).toHaveCount(2);
  await expect(page.locator('[data-flow="pulse"]')).toHaveAttribute(
    "data-wire",
    "nic-web-internal",
  );
  await expect(page.locator("[data-target=true]")).toHaveAttribute(
    "aria-label",
    /YINYU-OA01/,
  );
  await expect(page.locator("animateMotion")).toHaveCount(1);
  await page.getByText("Unexpected DNS response").first().hover();
  await expect(page.locator('[data-flow="pulse"]')).toHaveCount(0);
  await page.mouse.move(1, 1);
  await expect(page.locator('[data-flow="pulse"]')).toHaveCount(1);
  await page.screenshot({
    path: test.info().outputPath("overview.png"),
    animations: "disabled",
  });
  expect(packetCalls(requests)).toHaveLength(0);
  await page.locator('[data-flow="pulse"]').press("Enter");
  await expect(
    page.getByRole("grid").locator("tbody tr").first(),
  ).toBeVisible();
  await expect(page.locator("[data-target=true]").first()).toBeInViewport();
  await expect(page.getByText("持续记录")).toBeInViewport();
  await expect
    .poll(() =>
      page
        .locator("[data-wire]")
        .first()
        .evaluate((el) => (el as SVGElement).ownerSVGElement!.style.transform),
    )
    .toBe("");
  await page.screenshot({
    path: test.info().outputPath("detail.png"),
    animations: "disabled",
  });
  await page.getByRole("grid").locator("tbody tr").first().click();
  const query = packetCalls(requests).at(-1)!.url.searchParams;
  expect(query.get("interfaceId")).toBe("nic-web-internal");
  expect(query.get("networkId")).toBe("internal");
  expect(query.get("filter")).toContain("tcp.port == 80");
  await expect(page.getByLabel("报文协议层")).toContainText(alert.signature);
  await expect(page.getByText("Ethernet II").first()).toBeVisible();
  await page
    .getByRole("button", {
      name: "Destination: 00:11:22:33:44:55",
      exact: true,
    })
    .click();
  await expect(
    page.getByLabel("报文字节").locator('button[data-selected="true"]'),
  ).toHaveCount(12);
  await page.getByRole("button", { name: "字节 26，ac", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Source Address: 172.22.1.15",
      exact: true,
    }),
  ).toHaveAttribute("data-selected", "true");
  await page
    .getByRole("button", { name: "字节 26，ac", exact: true })
    .press("ArrowRight");
  await expect(
    page.getByRole("button", { name: "字节 27，16", exact: true }),
  ).toBeFocused();

  await page.screenshot({
    path: test.info().outputPath("packets.png"),
    animations: "disabled",
  });

  await page.keyboard.press("Escape");
  await expect(page.getByText("关联报文", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("grid").locator("tbody tr").first(),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "关闭报文" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByText("关联报文", { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-flow="pulse"]')).toBeFocused();
});
test("读取更早报文暂停实时头页，继续实时清分页，修改过滤器清旧帧", async ({
  page,
}) => {
  const { state, requests } = await fixture(page);
  state.packets = Array.from({ length: 100 }, (_, index) => frame(index + 21));
  state.older = Array.from({ length: 20 }, (_, index) => frame(index + 1));
  state.nextCursor = "before-21";
  await page.clock.install();
  await open(page, "packets");
  await page.getByRole("button", { name: "更早报文", exact: true }).click();
  await expect(
    page.getByRole("grid", { name: "报文列表" }).getByRole("row"),
  ).toHaveCount(121);
  await expect(
    page.getByRole("button", { name: "继续实时", exact: true }),
  ).toBeVisible();
  const before = packetCalls(requests).length;
  state.packets = Array.from({ length: 100 }, (_, index) => frame(index + 121));
  state.nextCursor = undefined;
  await page.clock.fastForward(10000);
  expect(packetCalls(requests)).toHaveLength(before);
  await expect(
    page.getByRole("row").filter({ hasText: "TCP frame 21 ·" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "继续实时", exact: true }).click();
  await page.clock.fastForward(3500);
  await expect(
    page.getByRole("row").filter({ hasText: "TCP frame 121 ·" }),
  ).toBeVisible();
  await expect(
    page.getByRole("grid", { name: "报文列表" }).getByRole("row"),
  ).toHaveCount(101);
  const selected = page.getByRole("row").filter({ hasText: "TCP frame 121 ·" });
  await selected.click();
  await expect(page.getByLabel("报文协议层")).toContainText("Frame 121:");

  state.packetReply = () => [frame(240, true)];
  await page
    .getByRole("textbox", { name: "报文过滤器" })
    .fill("udp.port == 53");
  await page.clock.fastForward(500);
  await expect(page.getByLabel("报文协议层")).toHaveCount(0);
  await page.getByRole("row").filter({ hasText: "UDP frame 240 ·" }).click();
  await expect(page.getByLabel("报文协议层")).toContainText("Frame 240:");
  expect(
    packetCalls(requests).at(-1)!.url.searchParams.get("filter"),
  ).toContain("udp.port == 53");
});

test("网段内只标识设备，切换连接和筛选后保留选中对象", async ({ page }) => {
  const { state, requests } = await fixture(page);
  state.olderAlerts = [
    { ...alert, id: 80, signature: "Earlier event", severity: 1 },
  ];
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const graph = page.getByRole("region", { name: "资产通信图" });
  await expect(graph.locator("[data-target=true]")).toHaveAttribute(
    "aria-label",
    /YINYU-OA01/,
  );
  await expect(graph.locator("[data-wire]")).toHaveCount(2);
  await expect(graph.locator("[data-flow=pulse]")).toHaveCount(0);
  await page.getByRole("button", { name: "风险筛选" }).click();
  await page.getByRole("menuitem", { name: "高风险" }).click();
  await page.getByRole("button", { name: "更早告警" }).click();
  await expect(page.getByText("Earlier event")).toBeVisible();
  expect(
    requests.some(
      ({ url }) =>
        url.searchParams.get("level") === "high" &&
        url.searchParams.has("before"),
    ),
  ).toBeTruthy();
  await page.getByRole("button", { name: "高风险", exact: true }).click();
  const scene = graph.getByRole("group", { name: "空间拓扑" });
  const view = await scene.getAttribute("viewBox");
  await graph.getByRole("button", { name: /选择 DC01/ }).press("Enter");
  await expect(scene).not.toHaveAttribute("viewBox", view!);
  await page.getByRole("button", { name: "搜索记录" }).click();
  const input = page.getByPlaceholder("名称、地址、角色或协议");
  await input.fill("UDP");
  const row = page
    .locator("aside button")
    .filter({ hasText: /UDP.*DC01.*YINYU-WIN7/ })
    .first();
  await row.press("Enter");
  await expect(page.getByText("关联报文", { exact: true })).toBeVisible();
  await expect
    .poll(() => packetCalls(requests).at(-1)?.url.searchParams.get("assetId"))
    .toBe("dc");
  const query = packetCalls(requests).at(-1)!.url.searchParams;
  expect(query.get("networkId")).toBe("internal");
  expect(query.get("filter")).toContain("172.22.1.21");
  await page.getByRole("button", { name: "关闭报文" }).click();
  await expect(input).toHaveValue("UDP");
  await expect(row).toBeFocused();
  await page.getByRole("button", { name: "查看报文" }).click();
  await expect
    .poll(() => packetCalls(requests).at(-1)?.url.searchParams.get("filter"))
    .toBeNull();
  expect(packetCalls(requests).at(-1)?.url.searchParams.get("assetId")).toBe(
    "dc",
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出报文" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pcapng$/);
  expect(
    requests
      .find(({ url }) => url.pathname.endsWith("/packets/export"))
      ?.url.searchParams.get("assetId"),
  ).toBe("dc");
});

test("大屏自动跟随，手动缩放立即接管，轮询不复位", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.addInitScript(() =>
    localStorage.setItem("mantine-color-scheme-value", "dark"),
  );
  const { state, requests } = await fixture(page);
  await open(page);
  const graph = page.getByRole("region", { name: "资产通信图" });
  const scene = graph.locator("svg[viewBox]:has([data-wire])").first();
  await expect(scene).toBeVisible();
  const view = await scene.getAttribute("viewBox");
  const auto = page.getByRole("button", { name: "自动运镜" });
  await page.getByRole("button", { name: "全屏分析" }).click();
  await expect(auto).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("region", { name: "环境流量时间轴" }),
  ).toHaveCount(0);
  await expect
    .poll(() => scene.evaluate((s) => (s as SVGElement).style.transform))
    .toContain("scale");
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, -220);
  await expect(auto).toHaveAttribute("aria-pressed", "false");
  await expect(scene).not.toHaveAttribute("viewBox", view!);
  const viewport = await scene.getAttribute("viewBox");
  const hits = () =>
    requests.filter((r) => r.url.pathname.endsWith("/traffic")).length;
  const before = hits();
  state.alerts = [];
  state.flows = [initialFlows[5]];
  await expect.poll(hits, { timeout: 8000 }).toBeGreaterThan(before);
  await expect(scene).toHaveAttribute("viewBox", viewport!);
  await page.getByRole("button", { name: "恢复全景" }).click();
  await expect(scene).toHaveAttribute("viewBox", view!);
  await page.screenshot({
    path: test.info().outputPath("screen.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "退出全屏" }).click();
  await expect(
    page.getByRole("region", { name: "环境流量时间轴" }),
  ).toBeInViewport();
  await expect(page.getByText("持续记录")).toBeInViewport();
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await expect
    .poll(() => scene.evaluate((s) => (s as SVGSVGElement).animationsPaused()))
    .toBe(true);
  await page.screenshot({
    path: test.info().outputPath("dark.png"),
    animations: "disabled",
  });
});

test("缩放速率图限定报文时间，点击标记定位告警，回到实时清除限定", async ({
  page,
}) => {
  const { requests } = await fixture(page);
  await open(page);
  const timeline = page.getByRole("region", { name: "环境流量时间轴" });
  const chart = timeline.locator("canvas").first();
  await expect(chart).toBeVisible();
  await chart.hover();
  await page.mouse.wheel(0, -180);
  await expect
    .poll(() => packetCalls(requests).at(-1)?.url.searchParams.has("start"))
    .toBeTruthy();
  const window = packetCalls(requests).at(-1)!.url.searchParams;
  expect(
    Date.parse(window.get("end")!) - Date.parse(window.get("start")!),
  ).toBeLessThan(3660000);
  await page.getByRole("button", { name: "继续实时" }).click();
  await timeline.getByRole("button", { name: /Suspicious request/ }).click();
  await expect(page.getByText("关联报文", { exact: true })).toBeVisible();
  await expect
    .poll(() =>
      packetCalls(requests).at(-1)?.url.searchParams.get("interfaceId"),
    )
    .toBe("nic-win7");
  await page.getByRole("button", { name: "继续实时" }).click();
  await expect(page.getByText("关联报文", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "暂停", exact: true }),
  ).toBeVisible();
});

test("立体流量沿用通信对象与报文联动", async ({ page }) => {
  const { requests } = await fixture(page);
  await page.setViewportSize({ width: 1536, height: 905 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const graph = page.getByRole("region", { name: "资产通信图" });
  await graph.getByRole("button", { name: "立体", exact: true }).click();
  const scene = graph.getByRole("group", { name: "立体拓扑" });
  await expect(scene.locator("canvas")).toBeVisible();
  await expect(scene.getByRole("button", { name: /Entry LAN/ })).toBeVisible();
  await page.getByRole("button", { name: "全屏分析", exact: true }).click();
  await expect(scene.locator("header")).toContainText("企业网络实验室");
  await expect(scene).toContainText("ET WEB_SERVER Suspicious request");
  await graph.getByRole("button", { name: "退出全屏" }).click();
  await scene.getByRole("button", { name: "设备列表" }).click();
  await scene.getByRole("button", { name: /DC01/ }).click();
  await page.getByRole("button", { name: "查看报文", exact: true }).click();
  await expect
    .poll(() => packetCalls(requests).at(-1)?.url.searchParams.get("assetId"))
    .toBe("dc");
});
