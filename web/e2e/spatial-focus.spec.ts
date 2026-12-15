import { expect, test, type Page, type Locator } from "@playwright/test";
import { lab } from "./workbenchLab";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const inspector = (page: Page) =>
  page.getByRole("complementary", { name: "对象详情" });
const model = (page: Page, id: string) =>
  page.locator('[data-model-id="' + id + '"]');
const showcase = (page: Page, id: string) =>
  page.locator('[data-focus-id="' + id + '"]');
const stage = (page: Page) => page.locator("[data-focus-model]");

async function openSpace(page: Page) {
  await page.goto("/environments/order");
  await expect(page.getByLabel("拓扑画布", { exact: true })).toBeVisible();
  await expect(page.locator("[data-focus-id]")).toHaveCount(0);
  await button(page, "空间").click();
  const space = page.getByRole("group", { name: "空间拓扑" });
  await expect(space).toBeVisible();
  await expect(page.locator("[data-focus-id]")).toHaveCount(0);
  return space;
}
async function shown(page: Page, id: string) {
  await expect(showcase(page, id)).toBeVisible();
  await expect(stage(page)).toBeVisible();
  await expect(
    inspector(page).getByRole("heading", { name: id, exact: true }),
  ).toBeVisible();
}
async function point(locator: Locator, fraction = 0.5) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("目标不在视口");
  return { x: box.x + box.width * fraction, y: box.y + box.height * 0.5 };
}
async function camera(space: Locator) {
  return space.evaluate((el) => ({
    view: el.getAttribute("viewBox"),
    locations: Array.from(
      el.querySelectorAll("[data-model-id] [data-housing]"),
      (housing) => housing.getAttribute("transform"),
    ),
  }));
}
async function restored(
  page: Page,
  trigger: Locator,
  view: Awaited<ReturnType<typeof camera>>,
) {
  await expect(page.locator("[data-focus-id]")).toHaveCount(0);
  const space = page.getByRole("group", { name: "空间拓扑" });
  await expect.poll(() => camera(space)).toEqual(view);
  await expect(trigger).toBeFocused();
  await expect(
    inspector(page).getByRole("heading", { name: "app-01", exact: true }),
  ).toBeVisible();
}

test("长名称和状态图标分开，空间视图平移、旋转、聚焦后可复原", async ({
  page,
}) => {
  const f = await lab(page);
  const name = "风机就地控制柜2";
  f.env.spec.assets[1].name = name;
  await page.goto("/environments/order");
  const title = page
    .locator(".react-flow__node")
    .getByText(name, { exact: true });
  await expect(title).toBeVisible();
  const gap = await title.evaluate((label) => {
    const range = document.createRange();
    range.selectNodeContents(label);
    const icon = label.closest("[data-kind]")!.querySelector('[role="img"]')!;
    return (
      icon.getBoundingClientRect().left - range.getBoundingClientRect().right
    );
  });
  expect(gap).toBeGreaterThan(1);
  await button(page, "空间").click();
  const space = page.getByRole("group", { name: "空间拓扑" });
  await expect(model(page, "router")).toBeVisible();
  const width = async () =>
    Number((await space.getAttribute("viewBox"))!.split(" ")[2]);
  const before = await width();
  const anchor = () =>
    space.evaluate((el) => {
      const svg = el as SVGSVGElement;
      const rect = svg.getBoundingClientRect();
      const point = new DOMPoint(rect.x + 18, rect.y + 18).matrixTransform(
        svg.getScreenCTM()!.inverse(),
      );
      return { x: point.x, y: point.y };
    });
  const underCursor = await anchor();
  await space.hover({ position: { x: 18, y: 18 } });
  await page.mouse.wheel(0, -60);
  await expect.poll(width).toBeLessThan(before);
  const after = await anchor();
  expect(after.x).toBeCloseTo(underCursor.x, 1);
  expect(after.y).toBeCloseTo(underCursor.y, 1);
  const enlarged = await camera(space);
  const box = (await space.boundingBox())!;
  for (const button of ["left", "middle"] as const) {
    await page.mouse.move(box.x + 18, box.y + 18);
    await page.mouse.down({ button });
    await page.mouse.move(box.x + 78, box.y + 48, { steps: 4 });
    await page.mouse.up({ button });
    if (button === "left") {
      await expect
        .poll(async () => (await camera(space)).view)
        .not.toBe(enlarged.view);
      expect((await camera(space)).locations).toEqual(enlarged.locations);
    } else {
      await expect
        .poll(async () => (await camera(space)).locations)
        .not.toEqual(enlarged.locations);
    }
  }
  const moved = await camera(space),
    previousWidth = await width();
  await model(page, "router").click();
  await expect.poll(width).toBeLessThan(previousWidth);
  await space.click({ position: { x: 18, y: 18 } });
  await expect.poll(() => camera(space)).toEqual(moved);
  expect(f.writes).toEqual([]);
});

test("点击虚机只做展示，收展操作栏与关闭都不改动原视角或资产", async ({
  page,
}) => {
  const f = await lab(page);
  const space = await openSpace(page);
  await expect(space.locator("[data-model-id]")).toHaveCount(7);
  await expect(inspector(page)).toContainText("app-01");
  const initial = await space.getAttribute("viewBox");
  await button(page, "向左旋转").click();
  await button(page, "放大画布").click();
  await expect(space).not.toHaveAttribute("viewBox", initial!);
  const view = await camera(space);
  const trigger = model(page, "db-01");
  const before = (await trigger.boundingBox())!;
  await trigger.click();
  await shown(page, "db-01");
  await expect
    .poll(async () => (await stage(page).boundingBox())?.width ?? 0)
    .toBeGreaterThan(before.width * 1.25);
  await button(page, "收起操作栏").click();
  await expect(inspector(page)).not.toBeVisible();
  await expect(showcase(page, "db-01")).toBeVisible();
  await button(page, "展开操作栏").click();
  await expect(page.locator("[data-focus-backdrop]")).toBeFocused();
  const initialYaw = await stage(page).getAttribute("data-yaw");
  await page.keyboard.press("ArrowRight");
  await expect(stage(page)).not.toHaveAttribute("data-yaw", initialYaw!);
  await shown(page, "db-01");
  await button(page, "退出聚焦").click();
  await restored(page, trigger, view);
  expect(f.writes).toEqual([]);
  expect(f.previews).toEqual([]);
});

test("键盘进入、连续切换、空白与 Esc 退出都回到最初触发设备", async ({
  page,
}) => {
  const f = await lab(page);
  const space = await openSpace(page);
  const view = await camera(space);
  const trigger = model(page, "db-01");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await shown(page, "db-01");
  await button(page, "下一台").dblclick();
  await shown(page, "web-01");
  await button(page, "上一台").click();
  await shown(page, "db-02");
  await page.locator('[data-focus-choice="queue-01"]').click();
  await shown(page, "queue-01");
  await expect(page.locator("[data-focus-id]")).toHaveCount(1);
  await button(page, "对象操作").click();
  const item = page.getByRole("menuitem", { name: "重启", exact: true });
  await expect(item).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(item).not.toBeVisible();
  await shown(page, "queue-01");
  await page.keyboard.press("Escape");
  await restored(page, trigger, view);
  await page.keyboard.press("Space");
  await shown(page, "db-01");
  const blank = await point(page.locator("[data-focus-backdrop]"), 0.08);
  await page.mouse.click(blank.x, blank.y);
  await restored(page, trigger, view);
  expect(f.writes).toEqual([]);
});

test("拖动中央模型改变朝向，不被当作单击；单击收起不改变原相机", async ({
  page,
}) => {
  const f = await lab(page);
  const space = await openSpace(page);
  await space.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  const view = await camera(space);
  const trigger = model(page, "web-01");
  await trigger.click();
  await shown(page, "web-01");
  const central = stage(page);
  const yaw = await central.getAttribute("data-yaw");
  expect(yaw).not.toBeNull();
  const start = await point(central);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 87, start.y - 21, { steps: 8 });
  await page.mouse.up();
  await expect(central).not.toHaveAttribute("data-yaw", yaw!);
  await shown(page, "web-01");
  await central.click();
  await restored(page, trigger, view);
  expect(f.writes).toEqual([]);
});

test("聚焦里的改址确认优先处理 Esc；取消不会退出展示或提交变化", async ({
  page,
}) => {
  const f = await lab(page);
  await openSpace(page);
  await model(page, "app-01").click();
  await shown(page, "app-01");
  await button(page, "网卡").click();
  await button(page, "改 IP").click();
  const ip = page.getByRole("textbox", { name: "修改 eth0 IP" });
  await ip.fill("10.42.10.31");
  for (const label of ["退出聚焦", "收起操作栏", "下一台", "平面"]) {
    await expect(button(page, label)).toBeDisabled();
  }
  await button(page, "应用").click();
  await expect(button(page, "确认应用")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "确认应用")).not.toBeVisible();
  await expect(ip).toHaveValue("10.42.10.31");
  await shown(page, "app-01");
  await page.keyboard.press("Escape");
  await expect(ip).toHaveCount(0);
  await shown(page, "app-01");
  await button(page, "退出聚焦").click();
  await expect(page.locator("[data-focus-id]")).toHaveCount(0);
  expect(f.previews).toHaveLength(1);
  expect(f.writes).toEqual([]);
});

test("在已有地址编辑中点其他设备，不抢走输入或另开聚焦", async ({ page }) => {
  const f = await lab(page);
  await openSpace(page);
  await button(page, "改 IP").click();
  const ip = page.getByRole("textbox", { name: "修改 eth0 IP" });
  await ip.fill("10.42.10.31");
  await expect(button(page, "应用")).toBeEnabled();
  const other = await point(model(page, "db-02"));
  await page.mouse.click(other.x, other.y);
  await expect(ip).toHaveValue("10.42.10.31");
  await expect(page.locator("[data-focus-id]")).toHaveCount(0);
  await button(page, "取消").click();
  expect(f.writes).toEqual([]);
});

test("只读账号在小屏与减弱动态下仍能浏览、收起、退出，不能写入或控制资产", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const f = await lab(page);
  f.env.permissions = ["read"];
  await openSpace(page);
  const trigger = model(page, "app-01");
  await trigger.click();
  await shown(page, "app-01");
  await expect(button(page, "退出聚焦")).toBeInViewport();
  await expect(stage(page)).toBeInViewport();
  for (const label of ["改 IP", "对象操作", "停止", "启动", "重启", "终端"]) {
    await expect(button(page, label)).toHaveCount(0);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const moving = await showcase(page, "app-01").evaluate(
    (el) =>
      el
        .getAnimations({ subtree: true })
        .filter(
          (a) =>
            a.playState === "running" &&
            Number(a.effect?.getComputedTiming().activeDuration) > 150,
        ).length,
  );
  expect(moving).toBe(0);
  await button(page, "收起操作栏").click();
  await expect(button(page, "展开操作栏")).toBeInViewport();
  await button(page, "退出聚焦").click();
  await expect(trigger).toBeFocused();
  expect(f.writes).toEqual([]);
});

test("交换机选中网段，路由器和交换机不进入资产展台，切平面保留选择", async ({
  page,
}) => {
  const f = await lab(page);
  f.env.spec.assets = f.env.spec.assets.filter((a) => a.id === "app-01");
  f.state.assets = f.state.assets.filter((a) => a.assetId === "app-01");
  const space = await openSpace(page);
  await space.locator('[data-switch-id="net10"]').click();
  await expect(
    inspector(page).getByRole("heading", { name: "入口网", exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-focus-id]")).toHaveCount(0);
  await model(page, "router").click();
  await expect(inspector(page)).toContainText("rtr-01");
  await expect(page.locator("[data-focus-id]")).toHaveCount(0);
  await model(page, "app-01").click();
  await shown(page, "app-01");
  for (const label of ["上一台", "下一台"]) {
    const arrow = button(page, label);
    if (await arrow.isVisible()) await expect(arrow).toBeDisabled();
  }
  await button(page, "平面").click();
  await expect(page.locator("[data-focus-id]")).toHaveCount(0);
  await expect(
    page.locator('.react-flow__node[data-id="app-01"] [data-selected="true"]'),
  ).toBeVisible();
  expect(f.writes).toEqual([]);
});

test.describe("窄屏触控", () => {
  test.use({
    hasTouch: true,
    reducedMotion: "reduce",
    viewport: { width: 390, height: 844 },
  });
  test("定位可视区外的 DNS 关联项，只滚动缩略栏，不切走当前编辑", async ({
    page,
  }) => {
    const f = await lab(page);
    const assets = f.env.spec.assets;
    // Place the edited asset at the start and the two dependent hosts at the end.
    f.env.spec.assets = [...assets.slice(2), ...assets.slice(0, 2)];
    await openSpace(page);
    await model(page, "app-01").tap();
    await shown(page, "app-01");
    await button(page, "网卡").tap();
    await button(page, "改 IP").tap();
    const ip = page.getByRole("textbox", { name: "修改 eth0 IP" });
    await ip.fill("10.42.10.31");
    const peer = page.locator('[data-focus-choice="web-02"]');
    await expect(peer).toHaveAttribute("data-affected", "true");
    const peerInRail = () =>
      peer.evaluate((item) => {
        const viewport = item.parentElement!.getBoundingClientRect();
        const card = item.getBoundingClientRect();
        return (
          card.left >= viewport.left - 1 && card.right <= viewport.right + 1
        );
      });
    expect(await peerInRail()).toBe(false);
    await button(page, "定位 web-02").tap();
    // The browser emits a compatibility mouseleave after a touch click.
    // Check the settled state, not the one-frame highlight during the tap.
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    await expect(peer).toHaveAttribute("data-related", "true");
    await expect.poll(peerInRail).toBe(true);
    await expect(peer).toBeDisabled();
    await expect(page.locator('[data-focus-choice="app-01"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(ip).toHaveValue("10.42.10.31");
    await shown(page, "app-01");
    await button(page, "取消").tap();
    await expect(ip).toHaveCount(0);
    await button(page, "退出聚焦").tap();
    await expect(page.locator("[data-focus-id]")).toHaveCount(0);
    expect(f.previews).toHaveLength(1);
    expect(f.writes).toEqual([]);
  });
});
