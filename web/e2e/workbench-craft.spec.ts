import { test, expect, type Page } from "@playwright/test";
import { lab } from "./workbenchLab";

const path = "/environments/order";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("asset placement stays available in search and hardware, not as a permanent subtitle", async ({
  page,
}) => {
  const fixture = await lab(page);
  await page.goto(path + "?view=assets");
  const inventory = page.getByRole("table", { name: "运行资产" });
  const rows = inventory.locator("tbody tr");
  const query = page.getByRole("textbox", { name: "查找资产" });
  await expect(rows).toHaveCount(6);
  await query.fill("kvm-b");
  await expect(rows).toHaveCount(3);
  await button(page, "db-01").click();
  const side = page.getByRole("complementary", { name: "对象详情" });
  await expect(side.getByRole("heading", { name: "db-01" })).toBeVisible();
  await expect(side.getByText("kvm-b", { exact: true })).toBeHidden();
  await expect(side.getByText("虚拟机", { exact: true }).first()).toBeHidden();
  await side.getByRole("button", { name: "模板与硬件" }).click();
  await expect(side.getByText("kvm-b", { exact: true })).toBeVisible();
  await expect(side.getByText("虚拟机", { exact: true }).first()).toBeVisible();
  await button(page, "关闭对象详情").click();
  await expect(button(page, "db-01")).toBeFocused();
  await query.fill("虚拟机");
  await expect(rows).toHaveCount(2);
  await query.fill("入口网");
  await expect(rows).toHaveCount(3);
  await query.press("Escape");
  await expect(query).toBeFocused();
  await expect(rows).toHaveCount(6);
  await query.fill("zz-no-asset");
  await button(page, "清除筛选").click();
  await expect(rows).toHaveCount(6);
  expect(fixture.writes).toEqual([]);
});

test.describe("narrow inventory", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(
      "one line per NIC, inspector precedes the table and focus returns: " +
        reducedMotion,
      async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        const f = await lab(page);
        const app = f.env.spec.assets.find((a) => a.id === "app-01")!;
        app.interfaces[0].address = "";
        await page.goto(path + "?view=assets");
        const inventory = page.getByRole("table", { name: "运行资产" });
        const trigger = button(page, "app-01");
        const row = inventory.locator("tbody tr").filter({ has: trigger });
        await expect(row.locator("td:nth-child(3) > span")).toHaveText([
          "入口网",
          "数据网",
        ]);
        await expect(row.locator("td:nth-child(4) > span")).toHaveText([
          "—",
          "10.42.20.21",
        ]);
        await expect(row.locator("td:nth-child(4)")).toBeInViewport({
          ratio: 0.95,
        });
        await trigger.press("Enter");
        const close = button(page, "关闭对象详情");
        await expect(close).toBeFocused();
        await expect(close).toBeInViewport({ ratio: 0.95 });
        await expect(
          page.getByRole("heading", { name: "app-01" }),
        ).toBeVisible();
        await close.press("Enter");
        await expect(
          page.getByRole("complementary", {
            name: "对象详情",
            includeHidden: true,
          }),
        ).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await expect(trigger).toBeInViewport({ ratio: 0.95 });
        await page
          .getByRole("radiogroup", { name: "对象类型" })
          .getByText("网段", { exact: true })
          .tap();
        await button(page, "入口网").tap();
        await expect(close).toBeFocused();
        await close.tap();
        await expect(button(page, "入口网")).toBeFocused();
        expect(f.writes).toEqual([]);
      },
    );
  }
  test("directory tree is reachable on a phone and is not a second tab stop when folded", async ({
    page,
  }) => {
    const f = await lab(page);
    await page.route(
      "**/api/v1/environments/order/assets/*/files**",
      (route) => {
        const request = route.request();
        if (request.method() !== "GET") return route.fallback();
        const root = new URL(request.url()).searchParams.get("path") === "/";
        return route.fulfill({
          json: root
            ? [
                {
                  name: "config",
                  kind: "directory",
                  modifiedAt: "2026-12-14T00:00:00Z",
                  size: 0,
                },
              ]
            : [],
        });
      },
    );
    await page.goto(path);
    await button(page, "文件").tap();
    const tree = page.getByRole("navigation", { name: "目录树" });
    const open = button(page, "展开目录树");
    await expect(tree).toBeHidden();
    await open.tap();
    await expect(tree).toBeVisible();
    const config = tree.getByRole("button", { name: "config", exact: true });
    await config.press("Escape");
    await expect(open).toBeFocused();
    await open.tap();
    await config.tap();
    await expect(tree).toBeHidden();
    await expect(open).toBeFocused();
    await expect(page.getByText("空目录", { exact: true })).toBeVisible();
    await button(page, "上级目录").tap();
    await button(page, "打开目录 config").tap();
    await expect(page.getByText("空目录", { exact: true })).toBeVisible();
    expect(f.writes).toEqual([]);
  });
});

test("a read-only empty workspace offers no creation and a denied console has a way back", async ({
  page,
}) => {
  const f = await lab(page);
  f.env.permissions = ["read"];
  f.env.appliedSpec = f.env.spec = { assets: [], networks: [] };
  f.state.assets = [];
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: "暂无网络设备" }),
  ).toBeVisible();
  await expect(button(page, "添加交换机")).toHaveCount(0);
  await page.goto(path + "/console/app-01/terminal");
  await expect(
    page.getByRole("heading", { name: "无法访问该资产的控制台" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "返回环境列表" }),
  ).toHaveAttribute("href", "/environments");
  await expect(page.getByRole("region", { name: "资产连接" })).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("an endpoint in a network row opens its own inspector and remains the return target", async ({
  page,
}) => {
  const f = await lab(page);
  await page.goto(path + "?view=assets");
  await page
    .getByRole("radiogroup", { name: "对象类型" })
    .getByText("网段", { exact: true })
    .click();
  const link = button(page, "从数据网查看 db-01");
  await link.press("Enter");
  await expect(
    page.getByRole("heading", { name: "db-01", exact: true }),
  ).toBeVisible();
  await expect(link).toHaveAttribute("aria-pressed", "true");
  await button(page, "关闭对象详情").click();
  await expect(link).toBeFocused();
  expect(f.writes).toEqual([]);
});

test("the standalone terminal paints a single live view even on a development remount", async ({
  page,
}) => {
  const f = await lab(page);
  const errors: string[] = [];
  let opens = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.routeWebSocket(/\/console\?kind=terminal$/, () => {
    opens++;
  });
  await page.goto(path + "/console/app-01/terminal");
  await expect(page.getByRole("region", { name: "资产连接" })).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "已连接" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
  expect(opens).toBe(1);
  expect(f.writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("opening inspector does not add an 8px horizontal track, including the first reduced-motion frame", async ({
  page,
}) => {
  const f = await lab(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  for (const reducedMotion of ["reduce", "no-preference"] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto(path + "?view=assets");
    const widths = await button(page, "db-01").evaluate(async (button) => {
      const widths: number[] = [];
      if (!(button instanceof HTMLButtonElement))
        throw Error("Missing row button");
      button.click();
      for (let i = 0; i < 12; ++i) {
        await new Promise<void>((done) => requestAnimationFrame(() => done()));
        widths.push(document.documentElement.scrollWidth - innerWidth);
      }
      return widths;
    });
    expect(Math.max(...widths)).toBe(0);
    await expect(button(page, "关闭对象详情")).toBeInViewport();
  }
  expect(f.writes).toEqual([]);
});

test("a mixed inventory paginates assets and registered devices together, then searches across pages", async ({
  page,
}) => {
  const f = await lab(page);
  const spec = f.env.spec;
  const source = spec.assets[0];
  for (let n = 0; n < 13; n++) {
    const id = "edge-" + n;
    spec.assets.push({
      ...source,
      id,
      name: id,
      interfaces: [
        {
          ...source.interfaces[0],
          id: id + "-0",
          address: "10.42.10." + (60 + n),
        },
      ],
    });
  }
  spec.networks[0].devices = [1, 2, 3].map((n) => ({
    id: "legacy-" + n,
    name: "legacy-" + n,
    address: "10.42.10." + (90 + n),
    mac: "02:00:00:00:09:0" + n,
  }));
  await page.goto(path + "?view=assets");
  const table = page.getByRole("table", { name: "运行资产" });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(20);
  await expect(rows.last()).toContainText("legacy-1");
  await button(page, "下一页").click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("legacy-2");
  const query = page.getByRole("textbox", { name: "查找资产" });
  await query.fill("LEGACY");
  await expect(rows).toHaveCount(3);
  await query.fill("02:00:00:00:09:03");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("legacy-3");
  await query.fill("10.42.10.60");
  await expect(rows.first()).toContainText("edge-0");
  await query.clear();
  await expect(rows).toHaveCount(20);
  await expect(rows.first()).toContainText("web-01");
  expect(f.writes).toEqual([]);
});
