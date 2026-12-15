import { expect, test, type Locator, type Page } from "@playwright/test";
import { lab } from "./workbenchLab";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function open(page: Page, id: string) {
  const f = await lab(page);
  await page.goto("/environments/order");
  await button(page, "空间").click();
  const trigger = page.locator('[data-model-id="' + id + '"]');
  await trigger.click();
  const root = page.locator("[data-focus-id]");
  await expect(root).toHaveAttribute("data-focus-id", id);
  const model = root.locator("[data-focus-model]");
  const controls = root.locator("[data-focus-backdrop]");
  return { f, root, model, controls, trigger };
}

async function checkSurface(model: Locator, pitch: number) {
  await expect(model).toHaveAttribute("data-pitch", String(pitch));
  const geometry = await model.evaluate((el) => {
    const top = el.querySelector<SVGEllipseElement>("[data-ground]")!;
    const base = top.getScreenCTM()!;
    const body = el.querySelector<SVGGElement>("svg > g[data-craft]")!;
    const object = body.getScreenCTM()!;
    const bounds = top.getBoundingClientRect();
    const rail = document
      .querySelector('[aria-label="切换资产"]')!
      .getBoundingClientRect();
    return {
      ratio: top.ry.baseVal.value / top.rx.baseVal.value,
      shift: Math.hypot(base.e - object.e, base.f - object.f),
      scale: Math.abs(base.a - object.a),
      bottom: bounds.bottom,
      limit: rail.top,
      clipped: bounds.left < 0 || bounds.right > innerWidth,
    };
  });
  expect(geometry.ratio).toBeCloseTo(Math.sin((pitch * Math.PI) / 180), 4);
  expect(geometry.shift).toBeLessThan(0.7);
  expect(geometry.scale).toBeLessThan(0.01);
  expect(geometry.bottom).toBeLessThan(geometry.limit);
  expect(geometry.clipped).toBe(false);
}

test.describe("投影展台", () => {
  test.use({ reducedMotion: "reduce" });
  test("俯视与低视角共用机身坐标，背面快捷键和复位只影响当前画面", async ({
    page,
  }) => {
    const { model, controls, trigger, f } = await open(page, "db-01");
    await checkSurface(model, 29);
    await controls.press("End");
    await expect(model).toHaveAttribute("data-yaw", "165");
    await checkSurface(model, 17);
    await controls.press("Home");
    await expect(model).toHaveAttribute("data-yaw", "45");
    await checkSurface(model, 29);
    for (let i = 0; i < 8; i++) await controls.press("ArrowUp");
    await checkSurface(model, 59);
    await controls.press("Home");
    for (let i = 0; i < 5; i++) await controls.press("ArrowDown");
    await checkSurface(model, 15);
    await controls.press("PageDown");
    await expect(page.locator('[data-focus-id="db-02"]')).toBeVisible();
    await controls.press("PageUp");
    await expect(page.locator('[data-focus-id="db-01"]')).toBeVisible();
    await controls.press("Escape");
    await expect(trigger).toBeFocused();
    expect(f.writes).toEqual([]);
    expect(f.previews).toEqual([]);
  });

  test.describe("触屏", () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
    test("容器背面对应主标识的反向；收起操作栏不会分离展台或挡住切换", async ({
      page,
    }) => {
      const { model, root, trigger, f } = await open(page, "app-01");
      await button(page, "查看背面").tap();
      await expect(model).toHaveAttribute("data-yaw", "255");
      await checkSurface(model, 17);
      await button(page, "恢复视角").tap();
      await expect(model).toHaveAttribute("data-yaw", "45");
      await checkSurface(model, 29);
      await button(page, "收起操作栏").tap();
      await expect(root).toHaveAttribute("data-folded", "true");
      await expect(button(page, "展开操作栏")).toBeInViewport();
      await checkSurface(model, 29);
      await expect(button(page, "下一台")).toBeInViewport();
      await button(page, "退出聚焦").tap();
      await expect(trigger).toBeFocused();
      expect(f.writes).toEqual([]);
      expect(f.previews).toEqual([]);
    });
  });
});
