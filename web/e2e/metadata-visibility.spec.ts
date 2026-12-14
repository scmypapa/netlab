import { expect, test } from "@playwright/test";

// Keep the compact catalogue and the expanded decision information useful on
// both a small screen and a wide one. No project or system requests leave this fixture.
test("目录只保留决策信息，版本和更新时间仍可按需查看", async ({ page }) => {
  const when = "2026-10-23T08:00:00Z";
  const common = {
    id: "blue",
    name: "订单联调",
    projectId: "default",
    assetCount: 6,
    networkCount: 2,
    updatedAt: when,
  };
  const env = { ...common, status: "running" };
  const item = { ...common, latestVersion: 3, latestVersionId: "third" };
  const writes: string[] = [];
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice(7);
    if (req.method() !== "GET") writes.push(path);
    const payload: Record<string, unknown> = {
      "/identity": {
        id: "operator",
        name: "operator",
        administrator: true,
        roles: [],
        grants: [],
      },
      "/environments/summary": { total: 1, statuses: { running: 1 } },
      "/environments": [env],
      "/blueprints": [item],
      "/blueprint-versions/third": {
        ...item,
        id: "third",
        version: 3,
        blueprintId: "blue",
        spec: {
          networks: [
            { id: "lan", name: "入口网", cidr: "10.42.10.0/24" },
            { id: "db", name: "数据网", cidr: "10.42.20.0/24" },
          ],
          assets: Array.from({ length: 6 }, (_, i) => ({
            id: "n" + i,
            name: "web-" + i,
            resources: { cpu: 1, memoryMiB: 1024 },
            interfaces: [{ id: "nic" + i, networkId: i < 3 ? "lan" : "db" }],
          })),
        },
      },
    };
    return route.fulfill({ json: payload[path] ?? [] });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/environments");
  const project = page.locator("tbody tr").filter({ hasText: env.name });
  const summary = project.locator("summary");
  await expect(summary).toBeVisible();
  await expect(project.locator("time:visible")).toHaveCount(0);
  await summary.press("Enter");
  await expect(project.locator("time:visible")).toHaveCount(1);
  await expect(project.locator("dd").first()).toHaveText("6");
  await summary.press("Enter");
  await expect(project.locator("time:visible")).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(summary).toBeHidden();
  await expect(project.locator("time:visible")).toHaveCount(1);
  await page.goto("/templates?tab=environments");
  const row = page
    .getByRole("table", { name: "环境模板" })
    .getByRole("row")
    .filter({ hasText: item.name });
  await expect(row).toHaveText(item.name);
  await page.setViewportSize({ width: 320, height: 760 });
  await row
    .getByRole("button", { name: item.name, exact: true })
    .press("Enter");
  const dialog = page.getByRole("dialog", { name: item.name });
  await expect(dialog.getByText("入口网", { exact: true })).toBeVisible();
  await expect(dialog.getByText("6 个资产")).toBeHidden();
  await dialog.locator("summary").filter({ hasText: "版本 3" }).press("Enter");
  await expect(dialog.getByText("6 个资产")).toBeVisible();
  await expect(dialog.getByText("2 个网段")).toBeVisible();
  await expect(dialog.locator("time")).toHaveAttribute("datetime", when);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(writes).toEqual([]);
});
