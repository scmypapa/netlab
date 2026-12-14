import { expect, test } from "@playwright/test";
import { lab } from "./workbenchLab";

test("停止按当前实例核对，不从任务步骤猜测，不扩大补停范围", async ({
  page,
}) => {
  const f = await lab(page);
  f.setStop("stopping");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/environments/order");
  await expect(button("已确认停止 5/6")).toBeVisible();
  await expect(button("运行")).toHaveCount(0);
  await expect(button("调整环境")).toBeDisabled();
  await expect(button("改 IP")).toHaveCount(0);
  await button("查看剩余 1 台").click();
  const review = page.getByRole("region", { name: "停止进度" });
  await expect(review).toContainText("db-02");
  await expect(review).toContainText("kvm-b");
  await expect(review).toContainText("正在停止");
  await expect(page.getByRole("button", { name: /重试/ })).toHaveCount(0);
  f.setStop("unknown");
  await button("重新核对").click();
  await expect(review).toContainText("状态待核对");
  expect(f.writes).toEqual([]);
  f.setStop("running");
  await button("重新核对").click();
  await button("仅重试 db-02").click();
  await expect(review).toContainText("已全部停止 6/6");
  await expect(button("仅重试 db-02")).toHaveCount(0);
  expect(f.writes).toEqual([
    { path: "/operations/op/retry", body: { expectedAssetIds: ["db-02"] } },
  ]);
});
test("晚到停机观测只读恢复；任务历史保留", async ({ page }) => {
  const f = await lab(page);
  f.env.error = "关机超时";
  f.env.operationId = "op";
  f.setStop("running");
  f.state.operation!.phase = "control";
  await page.goto("/environments/order");
  await page.getByRole("button", { name: "查看剩余 1 台" }).click();
  f.setStop("stopped");
  f.state.operation!.phase = "control";
  await page.getByRole("button", { name: "重新核对" }).click();
  await expect(page.getByText("已全部停止 6/6")).toBeVisible();
  await expect(page.getByText("关机超时")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("关机超时")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "运行任务" }),
  ).not.toContainText("失败");
  expect(f.writes).toEqual([]);
});
test("补停范围过期，不回退到无条件重试", async ({ page }) => {
  const f = await lab(page);
  f.setStop("running");
  f.retryStatus = 409;
  await page.goto("/environments/order");
  await page.getByRole("button", { name: "查看剩余 1 台" }).click();
  await page.getByRole("button", { name: "仅重试 db-02" }).click();
  await expect(page.getByRole("region", { name: "停止进度" })).toContainText(
    "可重试的资产已变化",
  );
  expect(f.writes).toHaveLength(1);
});
test("只读账号可复核，但不能补停", async ({ page }) => {
  const f = await lab(page);
  f.setStop("running");
  f.env.permissions = ["read"];
  await page.goto("/environments/order");
  await page.getByRole("button", { name: "已确认停止 5/6" }).click();
  await expect(page.getByRole("region", { name: "停止进度" })).toBeVisible();
  await expect(page.getByRole("button", { name: /重试/ })).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("单资产操作员只重试获授权的实例", async ({ page }) => {
  const f = await lab(page);
  f.setStop("running");
  f.env.permissions = ["read"];
  f.env.assetPermissions = { "db-02": ["read", "operate"] };
  f.state.stopProgress!.confirmedAssetIds = [];
  await page.goto("/environments/order");
  await page.getByRole("button", { name: "已确认停止 0/1" }).click();
  await page.getByRole("button", { name: "仅重试 db-02" }).click();
  await expect
    .poll(() => f.writes)
    .toEqual([
      { path: "/operations/op/retry", body: { expectedAssetIds: ["db-02"] } },
    ]);
});
