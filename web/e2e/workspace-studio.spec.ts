import { indexSnapshot } from "../src/features/workbench/measurementIndex";
import { latestMetric, type History } from "../src/foundation/metrics";
import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { lab } from "./workbenchLab";

const base = "/environments/order";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const view = (p: Page, name: string) =>
  p
    .getByRole("radiogroup", { name: "工作区视图" })
    .getByText(name, { exact: true })
    .click();
const noOverflow = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);

async function measurements(
  page: Page,
  source: { ports: boolean; empty?: boolean },
) {
  await page.route("**/api/v1/environments/order/metrics**", (route) => {
    const url = new URL(route.request().url()),
      one = url.searchParams.get("assetId");
    const end = Date.now(),
      at = (seconds: number) => new Date(end - seconds * 1000).toISOString();
    const values = (metric: string, value: number, interfaceId?: string) => ({
      metric,
      assetId: "app-01",
      nodeId: "kvm-a",
      instanceId: "a",
      interfaceId,
      points: [
        { time: at(10), value: value * 0.55 },
        { time: at(5), value: value * 0.67 },
        { time: at(0), value },
      ],
    });
    const specific = one === "app-01" && source.ports;
    const series = [
      values("cpu", 1.25),
      values("memory", 1.1 * 2 ** 30),
      ...(specific
        ? [
            values("receive", 156, "app-01-20"),
            values("transmit", 485, "app-01-20"),
            values("receive", 18, "app-01-10"),
            values("transmit", 24, "app-01-10"),
            values("receive_packets", 87, "app-01-10"),
            values("transmit_packets", 10, "app-01-20"),
          ]
        : [values("receive", 163), values("transmit", 510)]),
      values("disk_read", 3),
      values("disk_write", 4),
    ];
    return route.fulfill({
      json: {
        start: at(60),
        end: at(0),
        stepSeconds: 5,
        series: source.empty ? [] : series,
      },
    });
  });
}

test("matrix: keyboard locate uses the object id, not a duplicated display name", async ({
  page,
}) => {
  const f = await lab(page);
  const original = f.env.spec.assets.find((a) => a.id === "db-02")!;
  original.name = "db-01";
  await page.goto(base + "?view=assets");
  const locate = button(page, "在拓扑中定位 db-01");
  await expect(locate).toHaveCount(2);
  await locate.nth(1).focus();
  await locate.nth(1).press("Enter");
  const selected = page.locator('.react-flow__node[data-id="db-02"]');
  await expect(selected).toBeFocused();
  await expect(selected).toBeInViewport();
  await expect(
    page
      .getByRole("complementary", { name: "对象详情" })
      .getByRole("heading", { name: "db-01", exact: true }),
  ).toBeVisible();
  await view(page, "资产");
  await page
    .getByRole("radiogroup", { name: "对象类型" })
    .getByText("网段", { exact: true })
    .click();
  await button(page, "在拓扑中定位 rtr-01").press("Enter");
  await expect(
    page.locator('.react-flow__node[data-id="router"]'),
  ).toBeFocused();
  await noOverflow(page);
  expect(f.writes).toEqual([]);
});

test.describe("compact navigator", () => {
  test.use({
    hasTouch: true,
    reducedMotion: "reduce",
    viewport: { width: 390, height: 844 },
  });
  test("touching a network returns to the diagram, not a detached selection", async ({
    page,
  }) => {
    const f = await lab(page);
    await page.goto(base + "?view=assets");
    await page
      .getByRole("radiogroup", { name: "对象类型" })
      .getByText("网段", { exact: true })
      .tap();
    const locate = button(page, "在拓扑中定位 数据网");
    await expect(locate).toHaveCSS("opacity", "1");
    await locate.tap();
    await expect(
      page.locator('.react-flow__node[data-id="net20"]'),
    ).toBeInViewport();
    await noOverflow(page);
    expect(f.writes).toEqual([]);
  });
});

test("performance: promote a metric to the lead, then identify the exact port in an asset history", async ({
  page,
}) => {
  const f = await lab(page),
    source = { ports: true };
  await measurements(page, source);
  await page.goto(base + "?view=performance");
  const cpu = page.getByRole("region", { name: "CPU趋势" });
  const memory = page.getByRole("region", { name: "内存趋势" });
  await expect(cpu).toHaveAttribute("data-primary", "true");
  await button(page, "放大内存").press("Enter");
  await expect(cpu.getByRole("img", { name: "CPU历史曲线" })).toHaveCount(0);
  await expect(memory.getByRole("img", { name: "内存历史曲线" })).toBeVisible();
  await button(page, "收起内存").press("Enter");
  await expect(memory).toHaveAttribute("data-primary", "true");
  await expect(cpu).toBeVisible();
  await page
    .getByRole("region", { name: "环境性能" })
    .getByRole("button", { name: /app-01/ })
    .first()
    .click();
  const observation = page.getByRole("region", { name: "资源观察" });
  const network = observation.getByRole("region", { name: "网络指标" });
  const secondary = button(page, "查看趋势 数据网 · 网卡2");
  await expect(secondary).toBeVisible();
  await expect(button(page, "停止")).toHaveCount(0);
  await expect(button(page, "返回环境性能")).toBeVisible();
  await secondary.press("Enter");
  await expect(network).toHaveAttribute("data-focused-interface", "app-01-20");
  await expect(secondary).toHaveAttribute("aria-pressed", "true");
  await expect(
    observation.getByRole("row").filter({ has: secondary }),
  ).toContainText("10.42.20.21");
  await secondary.press("Escape");
  await expect(network).not.toHaveAttribute("data-focused-interface", /.+/);
  await expect(secondary).toBeFocused();
  await button(page, "查看趋势 入口网 · 网卡1").click();
  await expect(network).toHaveAttribute("data-focused-interface", "app-01-10");
  await button(page, "全部网卡").click();
  source.ports = false;
  await button(page, "刷新资源数据").click();
  await expect(secondary).toHaveCount(0);
  await expect(
    observation.getByText("10.42.20.21", { exact: true }),
  ).toBeVisible();
  await expect(observation.locator("tbody tr").last()).toContainText("—");
  await button(page, "返回环境性能").press("Escape");
  await expect(button(page, "停止")).toBeVisible();
  expect(f.writes).toEqual([]);
});

test("file explorer: return to the originating row across a nested and an empty directory", async ({
  page,
}) => {
  const f = await lab(page);
  const folders: Record<string, string[]> = {
    "/": ["alpha", "config", "logs"],
    "/config": ["nested"],
    "/config/nested": [],
  };
  await page.route("**/api/v1/environments/order/assets/*/files**", (route) => {
    const path = new URL(route.request().url()).searchParams.get("path")!;
    return route.fulfill({
      json: (folders[path] ?? []).map((name) => ({
        name,
        kind: "directory",
        size: 0,
        modifiedAt: "2026-12-13T07:30:00Z",
      })),
    });
  });
  await page.goto(base);
  await button(page, "文件").click();
  const files = page.getByRole("table", { name: "文件列表" }),
    row = (name: string) => files.getByRole("row").filter({ hasText: name });
  await row("alpha").focus();
  await page.keyboard.press("ArrowDown");
  await expect(row("config")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row("nested")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("空目录", { exact: true })).toBeVisible();
  await expect(button(page, "上级目录")).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(row("nested")).toBeFocused();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(row("config")).toBeFocused();
  await expect(row("config")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('button[aria-current="location"]')).toHaveText(
    "根目录",
  );
  expect(f.writes).toEqual([]);
});

test("console: a closed simulated stream gets one explicit reconnect with the same view", async ({
  page,
}) => {
  const f = await lab(page),
    sockets: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/console\?kind=terminal$/, (ws) => {
    sockets.push(ws);
  });
  await page.goto(base + "/console/app-01/terminal");
  const session = page.getByRole("region", { name: "资产连接" });
  const label = session.getByRole("status", { exact: true });
  await expect(label).toHaveText("已连接");
  expect(sockets).toHaveLength(1);
  await sockets[0].close({ code: 1000 });
  await expect(label).toHaveText("连接已结束");
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await button(page, "重新连接").press("Enter");
  await expect(label).toHaveText("已连接");
  expect(sockets).toHaveLength(2);
  await expect(session.getByRole("heading")).toContainText("app-01");
  expect(f.writes).toEqual([]);
});

test("current instance strip follows late observations and leaves history alone", async ({
  page,
}) => {
  const f = await lab(page);
  f.setStop("unknown");
  await page.goto(base);
  await button(page, "查看剩余 1 台").click();
  const inspection = page.getByRole("region", { name: "停止进度" });
  const details = inspection.locator("details");
  await details.locator("summary").press("Enter");
  await expect(details.getByRole("listitem")).toHaveCount(6);
  await expect(details.locator("summary span svg").first()).toHaveCSS(
    "transform",
    "none",
  );
  await expect(
    inspection.getByText("db-02", { exact: true }).filter({ visible: true }),
  ).toHaveCount(1);
  await expect(
    inspection.getByText("kvm-b").filter({ visible: true }),
  ).toHaveCount(1);
  const last = details.getByRole("listitem").filter({ hasText: "db-02" });
  await expect(last).toContainText("状态待核对");
  await expect(button(page, "仅重试 db-02")).toHaveCount(0);
  f.setStop("stopped");
  await button(page, "重新核对").click();
  await expect(last).toContainText("已停止");
  await expect(page.getByText("关机超时")).toBeVisible();
  await expect(inspection.getByRole("progressbar")).toHaveAttribute(
    "value",
    "6",
  );
  expect(f.writes).toEqual([]);
});

test("history: arrows isolate one existing series at a time; no samples do not draw zero traffic", async ({
  page,
}) => {
  const f = await lab(page),
    source = { ports: false, empty: false };
  await measurements(page, source);
  await page.route("**/api/v1/environments/order/traffic**", (r) =>
    r.fulfill({
      json: {
        flows: [],
        errors: {},
        samplingRate: 1,
        windowSeconds: 60,
        omittedSamples: 0,
      },
    }),
  );
  await page.route("**/api/v1/environments/order/security**", (r) =>
    r.fulfill({
      json: {
        alerts: [],
        records: [],
        errors: {},
        sensors: [],
        counts: { high: 0, medium: 0, low: 0 },
      },
    }),
  );
  await page.goto(base + "?view=traffic");
  const legend = page.getByRole("group", { name: "流量资产筛选" });
  const lead = legend.getByRole("button", { name: "web-01", exact: true }),
    next = legend.getByRole("button", { name: "web-02", exact: true });
  await expect(legend).toBeVisible();
  await lead.press("Enter");
  await expect(lead).toHaveAttribute("aria-pressed", "true");
  await lead.press("ArrowRight");
  await expect(next).toHaveAttribute("aria-pressed", "true");
  await expect(next).toBeFocused();
  await next.press("Escape");
  await expect(legend.locator("[aria-pressed=true]")).toHaveCount(0);
  await expect(page.getByText("当前范围内无通信")).toBeVisible();
  await noOverflow(page);
  source.empty = true;
  await page.reload();
  await expect(page.getByText("暂无速率样本")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "环境流量时间轴" }).locator("canvas"),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("logs: page up to read, jump to the latest line, filter without opening a second panel", async ({
  page,
}) => {
  const f = await lab(page);
  await page.route("**/api/v1/environments/order/assets/*/logs**", (r) => {
    const stream = new URL(r.request().url()).searchParams.get("stream");
    const chunks = [
      {
        stream: "stdout",
        data: Array.from({ length: 116 }, (_, i) => "Row " + i + "\n").join(""),
      },
      { stream: "stderr", data: "Final status\n" },
    ];
    return r.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: chunks
        .filter((c) => stream === "all" || stream === c.stream)
        .map((c) => "event: output\ndata: " + JSON.stringify(c) + "\n\n")
        .join(""),
    });
  });
  await page.goto(base);
  await button(page, "日志").click();
  const log = page.getByLabel("容器日志");
  await expect(log).toContainText("Row 115");
  await log.focus();
  await log.press("Home");
  await button(page, "回到最新").click();
  await expect(log).toBeFocused();
  await expect
    .poll(() =>
      log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop),
    )
    .toBeLessThan(3);
  await page
    .getByRole("radiogroup", { name: "日志来源" })
    .getByText("错误", { exact: true })
    .click();
  await expect(log).not.toContainText("Row");
  await expect(log).toContainText("Final status");
  expect(f.writes).toEqual([]);
});

test("workspace: no fabricated capacity, affected assets come only from the preview", async ({
  page,
}) => {
  const f = await lab(page);
  f.preview = async () => ({
    revision: 7,
    changes: [
      {
        kind: "asset",
        id: "db-01",
        name: "db-01",
        effect: "replace",
        requiresStop: true,
        dataEffect: "重建系统盘，保留数据卷",
      },
      {
        kind: "asset",
        id: "app-01",
        name: "app-01",
        effect: "update",
        requiresStop: false,
      },
    ],
  });
  await page.goto(base);
  await button(page, "调整环境").click();
  await button(page, "预览变更").click();
  const dialog = page.getByRole("dialog", { name: "应用环境变更" });
  await expect(dialog.getByText("1 台需停机")).toBeVisible();
  await expect(dialog.getByText("重建系统盘，保留数据卷")).toBeVisible();
  await expect(dialog.getByText("需要停机", { exact: true })).toHaveCount(1);
  await dialog.getByRole("button", { name: "返回调整" }).click();
  expect(f.writes).toEqual([]);
  expect(f.previews).toHaveLength(1);
});

test("single rail: compact and full controls remain reachable without a drifting canvas", async ({
  page,
}) => {
  const f = await lab(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base);
  await expect(page.locator(".react-flow__node")).toHaveCount(9);
  for (const width of [320, 360, 390, 760, 761, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const rail = page.locator(".app-shell > .global-header");
    await expect(rail).toHaveCount(1);
    if (width <= 760) await expect(button(page, "打开主导航")).toBeVisible();
    else await expect(button(page, "打开主导航")).toHaveCount(0);
    await expect(button(page, "停止")).toBeInViewport();
    await expect(button(page, "共享环境")).toBeInViewport();
    await expect(button(page, "调整环境")).toBeInViewport();
    await expect(button(page, "定位对象")).toBeInViewport();
    await noOverflow(page);
  }
  expect(f.writes).toEqual([]);
});

test("resource ranking partitions one snapshot once and preserves freshness and same-time addition", () => {
  let reads = 0;
  const end = "2026-12-14T08:00:00Z";
  const series: History["series"] = Array.from({ length: 640 }, (_, n) =>
    (["cpu", "memory", "cpu_capacity", "memory_capacity"] as const).map(
      (metric, k) => ({
        get nodeId() {
          reads++;
          return "host" + n;
        },
        assetId: "asset" + n,
        instanceId: "instance" + n,
        metric,
        points: [
          { time: n === 17 ? "2026-12-14T07:58:00Z" : end, value: n + k },
        ],
      }),
    ),
  ).flat();
  const history = {
    start: "2026-12-14T07:57:00Z",
    end,
    stepSeconds: 10,
    series,
  };
  const index = indexSnapshot(history, "nodeId");
  expect(index.size).toBe(640);
  const totals = Array.from(index.values(), (item) =>
    latestMetric(item, "cpu"),
  );
  expect(totals[17]).toBeUndefined();
  expect(totals[319]).toBe(319);
  expect(reads).toBe(2560);
  for (const id of ["host5", "host17", "host500"])
    for (const metric of [
      "cpu",
      "memory",
      "cpu_capacity",
      "memory_capacity",
    ] as const)
      expect(latestMetric(index.get(id), metric)).toBe(
        latestMetric(history, metric, id),
      );
  const dual = indexSnapshot(
    { ...history, series: [series[4], series[4]] },
    "assetId",
  );
  expect(latestMetric(dual.get("asset1"), "cpu")).toBe(2);
});
