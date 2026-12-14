import { test, expect } from "@playwright/test";
import { lab } from "./workbenchLab";
test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
test("工作台触屏入口不重复；抽屉先退，保留聚焦对象与画布，不下发操作", async ({
  page,
}) => {
  const f = await lab(page);
  await page.goto("/environments/order");
  await expect(page.getByLabel("拓扑画布", { exact: true })).toBeVisible();
  const open = page.getByRole("button", { name: "打开主导航", exact: true });
  const rail = page.getByRole("navigation", { name: "主导航", exact: true });
  await expect(rail).toHaveCount(0);
  await page.getByRole("button", { name: "空间", exact: true }).tap();
  await page.locator('[data-model-id="db-01"]').tap();
  const stage = page.locator('[data-focus-id="db-01"]');
  await expect(stage).toBeVisible();
  const model = page.locator("[data-focus-model]");
  const before = await model.getAttribute("data-yaw");
  await open.tap();
  await expect(rail).toHaveCount(1);
  await expect(
    rail.getByRole("link", { name: "环境", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await expect(rail).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(stage).toBeVisible();
  await expect(model).toHaveAttribute("data-yaw", before!);
  await page.getByRole("button", { name: "退出聚焦", exact: true }).tap();
  await expect(stage).toHaveCount(0);
  await open.tap();
  await rail.getByRole("link", { name: "模板", exact: true }).tap();
  await expect(rail).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "模板", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.writes).toEqual([]);
});
