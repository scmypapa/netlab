import { expect, test } from "@playwright/test";
import { lab } from "./workbenchLab";

test("立体按需加载，机柜与原视图共享资产、网段和详情", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let requests = 0;
  page.on("request", (r) => {
    if (r.url().includes("/room/RoomView.tsx")) requests++;
  });
  const f = await lab(page);
  await page.setViewportSize({ width: 1536, height: 905 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/environments/order");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(page.locator(".react-flow__node")).toHaveCount(9);
  expect(requests).toBe(0);
  await button("立体").click();
  const room = page.getByRole("group", { name: "立体拓扑" });
  await expect(room.locator("canvas")).toBeVisible();
  await expect(room.getByRole("button", { name: /入口网/ })).toBeVisible();
  await button("全屏拓扑").click();
  await expect(room.locator("header")).toContainText("订单联调");
  await button("漫游").click();
  await expect(button("漫游")).toHaveAttribute("aria-pressed", "true");
  await button("退出全屏拓扑").click();
  await button("设备列表").click();
  const list = room.getByRole("group", { name: "选择设备" });
  await expect(list.getByRole("button", { name: /app-01/ })).toHaveCount(1);
  await list.getByRole("button", { name: /db-01/ }).click();
  const inspector = page.getByRole("complementary", { name: "对象详情" });
  await expect(inspector).toContainText("db-01");
  await button("全景").click();
  await room.getByRole("button", { name: /数据网/ }).click();
  await expect(inspector).toContainText("数据网");
  await expect(
    room.getByRole("button", { name: "db-01", exact: true }),
  ).toBeVisible();
  await button("空间").click();
  await expect(page.getByRole("group", { name: "空间拓扑" })).toBeVisible();
  await expect(room).toHaveCount(0);
  await button("平面").click();
  await expect(inspector).toContainText("数据网");
  await button("立体").click();
  await expect(room.locator("canvas")).toBeVisible();
  expect(requests).toBe(1);
  expect(errors).toEqual([]);
  expect(f.writes).toEqual([]);
});
