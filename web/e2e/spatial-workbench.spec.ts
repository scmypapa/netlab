import { expect, test, type Page } from "@playwright/test";
import { lab } from "./workbenchLab";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const snap = async (page: Page, name: string) => {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: test.info().outputPath(name + ".png"),
    animations: "disabled",
  });
};
test("平面与空间共用连接、资产选择、DNS 影响与键盘焦点", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const f = await lab(page);
  await page.goto("/environments/order");
  const canvas = page.getByLabel("拓扑画布", { exact: true });
  const viewport = page.locator(".react-flow__viewport");
  const inspector = page.getByRole("complementary", { name: "对象详情" });
  await expect(canvas).toBeVisible();
  await expect(inspector).toContainText("app-01");
  await expect(page.locator("[data-port-id]")).toHaveCount(2);
  await expect(page.locator(".react-flow__node")).toHaveCount(9);
  await expect(button(page, "网卡")).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => Math.round((await inspector.boundingBox())?.height ?? 0))
    .toBe(936);
  await expect(page.locator("[data-dns-path]")).toHaveCount(0);
  await snap(page, "plane");
  const before = await viewport.getAttribute("style");
  await page.locator('.react-flow__node[data-id="web-01"]').click();
  await page.locator('.react-flow__node[data-id="app-01"]').click();
  await expect(viewport).toHaveAttribute("style", before!);
  const port = button(page, "定位端口 10.42.20.21");
  await port.click();
  await expect(button(page, "eth1 副网卡 数据网")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await button(page, "eth0 主网卡 入口网").click();
  await expect(button(page, "定位端口 10.42.10.21")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(viewport).toHaveAttribute("style", before!);
  await button(page, "改 IP").click();
  await page.getByRole("textbox", { name: "修改 eth0 IP" }).fill("10.42.10.31");
  await expect(page.locator('[data-affected="true"]')).toHaveCount(2);
  await expect(page.locator("[data-dns-path]")).toHaveCount(2);
  await snap(page, "ip");
  await button(page, "空间").click();
  const scene = page.getByRole("group", { name: "空间拓扑" });
  await expect(scene).toBeVisible();
  await expect(scene.locator("[data-model-id]")).toHaveCount(7);
  await expect(scene.locator('[data-related="true"]')).toHaveCount(2);
  await expect(inspector).toContainText("app-01");
  await snap(page, "space-dns");
  await button(page, "取消").click();
  await expect(page.locator("[data-dns-path]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.click(325, 122);
  await snap(page, "space");
  const original = await scene.getAttribute("viewBox");
  await button(page, "向左旋转").click();
  await expect(scene).not.toHaveAttribute("viewBox", original!);
  await snap(page, "space-turned");
  await scene.focus();
  await page.keyboard.press("ArrowUp");
  const tilt = await scene.getAttribute("viewBox");
  await page.keyboard.press("ArrowLeft");
  await expect(scene).not.toHaveAttribute("viewBox", tilt!);
  await button(page, "适应画布").click();
  await expect(scene).toHaveAttribute("viewBox", original!);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button(page, "切换夜间主题").click();
  await snap(page, "space-dark");
  const right = scene.getByRole("button", { name: "定位端口 10.42.20.21" });
  await right.focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "eth1 副网卡 数据网")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(right).toBeFocused();
  await scene.locator('[data-model-id="db-01"]').click();
  await expect(inspector).toContainText("db-01");
  await button(page, "平面").click();
  await expect(
    page.locator('.react-flow__node[data-id="db-01"] [data-selected=true]'),
  ).toBeVisible();
  await expect(viewport).toHaveAttribute("style", before!);
  await snap(page, "plane-dark");
  for (const width of [1366, 1050, 820, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const all = [...document.querySelectorAll(".react-flow__node")].map(
            (el) => el.getBoundingClientRect(),
          );
          const frame = document
            .querySelector('[aria-label="拓扑画布"]')!
            .getBoundingClientRect();
          return all.every(
            (b) => b.right <= frame.right + 1 && b.left >= frame.left - 1,
          );
        }),
      )
      .toBe(true);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await expect(button(page, "运行任务")).toBeVisible();
    if (width >= 1050) expect((await canvas.boundingBox())?.y).toBe(64);
    if (width === 390) await snap(page, "phone");
  }

  expect(f.writes).toEqual([]);
});
