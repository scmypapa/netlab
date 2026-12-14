import { expect, test, type Page } from "@playwright/test";
import { lab } from "./workbenchLab";

const open = async (page: Page) => {
  await page.goto("/environments/order");
  await page.locator('.react-flow__node[data-id="app-01"]').click();
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("主卡原位编辑，显示真实 DNS 影响，确认只提交一处地址", async ({
  page,
}) => {
  const f = await lab(page);
  await open(page);
  await button(page, "eth0 主网卡 入口网").click();
  await button(page, "改 IP").click();
  const input = page.getByRole("textbox", { name: "修改 eth0 IP" });
  await expect(input).toBeFocused();
  await expect(button(page, "应用")).toBeDisabled();
  await input.fill("10.42.10.11");
  await expect(page.getByText("web-01 已使用该地址")).toBeVisible();
  await expect(button(page, "应用")).toBeDisabled();
  await input.fill("10.42.10.254");
  await expect(page.getByText("这是平台管理地址")).toBeVisible();
  expect(f.previews).toEqual([]);
  expect(f.writes).toEqual([]);
  await input.fill("10.42.10.31");
  await expect(button(page, "定位 web-01")).toBeVisible();
  await expect(button(page, "定位 web-02")).toBeVisible();
  await expect(page.getByText("3 台需停机")).toHaveCount(0);
  await button(page, "应用").click();
  await expect(page.getByText("3 台需停机")).toBeVisible();
  await expect(button(page, "取消")).toBeFocused();
  expect(f.writes).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(button(page, "应用")).toBeFocused();
  await button(page, "应用").click();
  await button(page, "确认应用").click();
  await expect.poll(() => f.writes.length).toBe(1);
  const expected = structuredClone(f.env.spec);
  expected.assets[2].interfaces[0].address = "10.42.10.31";
  expect(f.previews).toEqual([
    { apply: false, expectedRevision: 7, spec: expected },
  ]);
  expect(f.writes).toEqual([
    {
      path: "/environments/order/changes",
      body: {
        apply: true,
        clientRequestId: expect.any(String),
        expectedRevision: 7,
        spec: expected,
      },
    },
  ]);
});
test("副卡只影响本机，失效输入清空预览，Esc 归焦", async ({ page }) => {
  const f = await lab(page);
  await open(page);
  await button(page, "eth1 副网卡 数据网").click();
  await button(page, "改 IP").click();
  const input = page.getByRole("textbox", { name: "修改 eth1 IP" });
  await input.fill("10.42.20.31");
  await expect(button(page, "应用")).toBeEnabled();
  await expect(button(page, "定位 web-01")).toHaveCount(0);
  await input.press("Enter");
  await expect(page.getByText("1 台需停机")).toBeVisible();
  await page.keyboard.press("Escape");
  await input.fill("10.42.10.31");
  await expect(button(page, "应用")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(button(page, "改 IP")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, "eth1 副网卡 数据网")).toBeFocused();
  expect(f.writes).toEqual([]);
});
test("旧版本拒绝应用，编辑原值不请求，已有草稿不被快捷改址覆盖", async ({
  page,
}) => {
  const f = await lab(page);
  f.preview = async () => ({
    revision: 8,
    changes: [
      {
        id: "app-01",
        name: "app-01",
        kind: "asset",
        effect: "replace",
        dataEffect: "重建系统盘",
      },
    ],
  });
  await open(page);
  await button(page, "改 IP").click();
  const input = page.getByRole("textbox", { name: "修改 eth0 IP" });
  await input.fill("10.42.10.31");
  await expect(page.getByText(/环境版本已变化/)).toBeVisible();
  await expect(button(page, "应用")).toBeDisabled();
  expect(f.writes).toEqual([]);
  await input.fill("10.42.10.21");
  await expect(button(page, "应用")).toBeDisabled();
  expect(f.previews).toHaveLength(1);
  f.env.draft = { baseRevision: 7, spec: f.env.spec };
  await open(page);
  await expect(button(page, "继续调整")).toBeVisible();
  await expect(button(page, "改 IP")).toHaveCount(0);
});
test("保存未改动资产，不补空卷、重启策略、来宾或 SSH 字段", async ({
  page,
}) => {
  const f = await lab(page);
  await page.goto("/environments/order");
  await button(page, "调整环境").click();
  for (const id of ["db-01", "db-02", "app-01"]) {
    await page.locator('.react-flow__node[data-id="' + id + '"]').click();
    await button(page, "编辑").click();
    await button(page, "更新资产").click();
  }
  await button(page, "保存草稿").click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes).toEqual([
    {
      path: "/environments/order/draft",
      body: { baseRevision: 7, spec: f.env.spec },
    },
  ]);
});
test("磁盘替换后果只在实际预览返回时展示", async ({ page }) => {
  const f = await lab(page);
  f.preview = async () => ({
    revision: 7,
    changes: [
      {
        id: "db-01",
        name: "db-01",
        kind: "asset",
        effect: "replace",
        requiresStop: true,
        dataEffect: "重建系统盘，保留数据卷",
      },
    ],
  });
  await page.goto("/environments/order");
  await page.locator('.react-flow__node[data-id="db-01"]').click();
  await button(page, "网卡").click();
  await button(page, "改 IP").click();
  await page.getByRole("textbox", { name: "修改 eth0 IP" }).fill("10.42.20.50");
  await button(page, "应用").click();
  await expect(page.getByText("重建系统盘，保留数据卷")).toBeVisible();
  expect(f.writes).toEqual([]);
});

test("同修订影响已变化：确认绑定 impactId，409 清空旧高亮，必须重新核对", async ({
  page,
}) => {
  const f = await lab(page);
  const template = f.preview;
  f.preview = async (body) => ({
    ...(await template(body)),
    impactId: String(f.previews.length).repeat(64),
  });
  f.applyStatus = 409;
  await open(page);
  await button(page, "改 IP").click();
  await page.getByRole("textbox", { name: "修改 eth0 IP" }).fill("10.42.10.31");
  await button(page, "应用").click();
  await button(page, "确认应用").click();
  await expect(page.getByText("影响范围已变化，请重新预览")).toBeVisible();
  await expect(button(page, "应用")).toBeDisabled();
  await expect(button(page, "定位 web-01")).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body).toMatchObject({
    expectedImpactId: "1".repeat(64),
    expectedRevision: 7,
  });
  await button(page, "重新预览").click();
  await expect(button(page, "应用")).toBeEnabled();
  expect(f.previews).toHaveLength(2);
  f.applyStatus = 202;
  await button(page, "应用").click();
  await button(page, "确认应用").click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].body).toMatchObject({
    expectedImpactId: "2".repeat(64),
    expectedRevision: 7,
  });
});
test("主动撤回旧请求，失效地址与无变化均无影响高亮", async ({ page }) => {
  const f = await lab(page);
  const preview = f.preview;
  let release!: () => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.preview = async (body) => {
    await paused;
    return preview(body);
  };
  await open(page);
  await button(page, "改 IP").click();
  const input = page.getByRole("textbox", { name: "修改 eth0 IP" });
  await input.fill("10.42.10.31");
  await expect.poll(() => f.previews.length).toBe(1);
  await input.fill("10.42.10.11");
  release();
  await expect(page.getByText("web-01 已使用该地址")).toBeVisible();
  await expect(button(page, "应用")).toBeDisabled();
  await expect(page.locator('[data-affected="true"]')).toHaveCount(0);
  await input.fill("10.42.10.21");
  await expect(button(page, "应用")).toBeDisabled();
  expect(f.writes).toEqual([]);
});
test("草稿明确选择指定地址；全量编辑器携带预览影响凭据", async ({ page }) => {
  const f = await lab(page),
    preview = f.preview;
  f.preview = async (body) => ({
    ...(await preview(body)),
    impactId: "c".repeat(64),
  });
  await open(page);
  await button(page, "调整环境").click();
  await page.locator('.react-flow__node[data-id="app-01"]').click();
  await button(page, "编辑").click();
  const drawer = page.getByRole("dialog");
  await drawer
    .getByRole("radiogroup", { name: "eth0 地址分配" })
    .getByText("指定 IP")
    .click();
  await drawer
    .getByRole("textbox", { name: "eth0 IP 地址" })
    .fill("10.42.10.31");
  await button(page, "更新资产").click();
  await button(page, "预览变更").click();
  await button(page, "应用变更").click();
  await expect.poll(() => f.writes.length).toBe(1);
  const target = structuredClone(f.env.spec);
  target.assets[2].interfaces[0].address = "10.42.10.31";
  expect(f.writes[0].body).toMatchObject({
    apply: true,
    expectedImpactId: "c".repeat(64),
    expectedRevision: 7,
    spec: target,
  });
});

for (const [width, height, apply] of [
  [320, 680, false],
  [390, 844, true],
  [1440, 900, false],
] as const) {
  test.describe("改址视区 " + width, () => {
    const phone = width < 600;
    test.use({
      hasTouch: phone,
      viewport: { width, height },
      reducedMotion: phone ? "reduce" : "no-preference",
    });
    test("改 IP 能同时看清冲突与操作，确认前不提交", async ({ page }) => {
      const f = await lab(page);
      const act = (name: string) =>
        phone ? button(page, name).tap() : button(page, name).click();
      const available = { ratio: 0.99 };
      await page.goto("/environments/order");
      await expect(page.getByLabel("拓扑画布", { exact: true })).toBeVisible();
      await act("空间");
      const scene = page.getByRole("group", { name: "空间拓扑", exact: true });
      const origin = page.locator('[data-model-id="app-01"]');
      await expect(origin).toBeVisible();
      const camera = await scene.getAttribute("viewBox");
      if (phone) await origin.tap();
      else await origin.click();
      const device = page.locator('[data-focus-id="app-01"]');
      await expect(device).toBeVisible();
      await act("网卡");
      const before = await page.evaluate(() => [scrollX, scrollY]);
      await act("改 IP");
      const field = page.getByRole("textbox", { name: "修改 eth0 IP" });
      const submit = button(page, "应用");
      await expect(field).toBeFocused();
      // Check the opening frame before fill(), tap() or pressing Enter can scroll on our behalf.
      await expect(field).toBeInViewport(available);
      await expect(submit).toBeInViewport(available);
      await field.fill("10.42.10.11");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(
        page.getByText("web-01 已使用该地址", { exact: true }),
      ).toBeInViewport(available);
      await expect(submit).toBeInViewport(available);
      await expect(submit).toBeDisabled();
      if (!phone)
        expect(await page.evaluate(() => [scrollX, scrollY])).toEqual(before);
      expect(f.previews).toEqual([]);
      await field.fill("10.42.10.31");
      await expect(submit).toBeEnabled();
      await expect(submit).toBeInViewport(available);
      await act("应用");
      await expect(button(page, "取消")).toBeFocused();
      await expect(page.getByText("3 台需停机")).toBeInViewport(available);
      await expect(button(page, "确认应用")).toBeInViewport(available);
      expect(f.writes).toEqual([]);
      if (apply) {
        await act("确认应用");
        await expect.poll(() => f.writes.length).toBe(1);
        const spec = structuredClone(f.env.spec);
        spec.assets[2].interfaces[0].address = "10.42.10.31";
        expect(f.writes[0]).toMatchObject({
          path: "/environments/order/changes",
          body: { apply: true, expectedRevision: 7, spec },
        });
      } else {
        await page.keyboard.press("Escape");
        await expect(submit).toBeFocused();
        await expect(submit).toBeInViewport(available);
        await page.keyboard.press("Escape");
        await expect(button(page, "改 IP")).toBeFocused();
        await expect(button(page, "改 IP")).toBeInViewport(available);
        await expect(device).toBeVisible();
        await act("退出聚焦");
        await expect(origin).toBeFocused();
        await expect(scene).toHaveAttribute("viewBox", camera!);
        expect(f.writes).toEqual([]);
      }
    });
  });
}
