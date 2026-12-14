import { expect, test, type Page } from "@playwright/test";

const now = "2026-10-23T08:00:00Z";
const account = {
  id: "demo",
  name: "demo",
  administrator: true,
  roles: [],
  grants: [],
};
const course = {
  id: "sample",
  projectId: "default",
  name: "课程示例",
  assetCount: 1,
  networkCount: 1,
  updatedAt: now,
};
const environment = {
  ...course,
  externalReference: "LAB-2026",
  status: "running",
};
const blueprint = {
  ...course,
  name: "小型双节点课程 · 参考模板",
  latestVersionId: "ready",
};
const version = {
  ...blueprint,
  spec: {
    networks: [{ id: "lan", name: "教学网", cidr: "10.42.10.0/24" }],
    assets: [
      { id: "db", name: "db-01", resources: { cpu: 2, memoryMiB: 2048 } },
    ],
  },
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const click = (page: Page, name: string) => button(page, name).click();
async function header(page: Page, name: string) {
  const trigger = button(page, "打开主导航");
  const nav = page.getByRole("navigation", { name: "主导航" });
  await expect(trigger.or(nav)).toBeVisible();
  if (await trigger.isVisible()) await trigger.click();
  await expect(nav).toHaveCount(1);
  await nav.getByRole("link", { name, exact: true }).click();
  if (await trigger.isVisible())
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
}
async function menu(page: Page, name: string) {
  await click(page, "账号菜单 · demo");
  await page.getByRole("menuitem", { name, exact: true }).click();
}

// Complete in-browser stubs. In particular no session, update or registration
// request can reach a running control plane, including unexpected submissions.
async function site(page: Page, signedIn = true) {
  const writes: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.slice("/api/v1".length);
    if (request.method() !== "GET") writes.push(request.method() + " " + path);
    const found =
      !url.searchParams.get("search") ||
      url.searchParams.get("search") === "LAB-2026";
    const check = path === "/system/update/check";
    if (path === "/sessions/login") {
      signedIn = true;
      return route.fulfill({ json: account });
    }
    if (path === "/identity")
      return signedIn
        ? route.fulfill({ json: account })
        : route.fulfill({ status: 401, json: { error: "sign-in required" } });
    if (path === "/environments/summary")
      return route.fulfill({
        json: { total: found ? 1 : 0, statuses: { running: found ? 1 : 0 } },
      });
    if (path === "/environments")
      return route.fulfill({
        json:
          found && url.searchParams.get("status") !== "stopped"
            ? [environment]
            : [],
      });
    if (path === "/blueprints")
      return route.fulfill({ json: found ? [blueprint] : [] });
    if (path === "/blueprint-versions/ready")
      return route.fulfill({ json: version });
    if (
      path === "/principals" &&
      url.searchParams.get("kind") === "user" &&
      found
    )
      return route.fulfill({
        json: [{ ...account, kind: "user", createdAt: now, disabled: false }],
      });
    if (path === "/system/update" || check)
      return route.fulfill({
        json: {
          checkedAt: now,
          currentVersion: "v1.0.5",
          available: check,
          canApply: true,
          latest: check
            ? {
                version: "v1.1.0",
                name: "Netlab v1.1.0",
                notes: "改善资源页",
                publishedAt: now,
              }
            : undefined,
        },
      });
    return route.fulfill({ json: [] });
  });
  return { writes, errors };
}
async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("模拟登录后在原目录按编号检索，清空仍聚焦，空结果能复位状态", async ({
  page,
}) => {
  const trial = await site(page, false);
  await page.setViewportSize({ width: 1366, height: 840 });
  await page.goto("/environments");
  await page.getByRole("textbox", { name: "账号", exact: true }).fill("demo");
  const secret = page
    .getByLabel("密码")
    .and(page.locator('input[autocomplete="current-password"]'));
  await secret.fill("fixture-only");
  await secret.press("Enter");
  const row = page.getByRole("link", { name: /课程示例/ });
  await row.focus();
  await expect(row.getByText("LAB-2026")).toHaveCSS("opacity", "1");
  const search = page.getByRole("textbox", { name: "搜索环境" });
  await search.fill("LAB-2026");
  await expect(row.getByText("LAB-2026")).toHaveCSS("opacity", "1");
  await search.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.fill("missing");
  await click(page, "清空搜索");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await click(page, "已停止");
  await expect(page.getByText("没有匹配的环境")).toBeVisible();
  await click(page, "清除筛选");
  await expect(button(page, "全部环境")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(row).toBeVisible();
  expect(trial).toEqual({ writes: ["POST /sessions/login"], errors: [] });
});

test("窄屏切换资产和环境模板，查看后退出，接入节点取消不写入", async ({
  page,
}) => {
  const trial = await site(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/environments");
  await header(page, "模板");
  await click(page, "容器");
  await click(page, "清除筛选");
  await expect(button(page, "全部模板")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await click(page, "环境模板");
  const example = button(page, blueprint.name);
  await expect(example).toBeVisible();
  await fits(page);
  expect(
    await example.evaluate(
      (el) => el.closest("table")!.parentElement!.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await example.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("10.42.10.0/24");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("textbox", { name: "搜索环境模板" }).fill("missing");
  await click(page, "清除筛选");
  await expect(example).toBeVisible();
  await header(page, "资源");
  await page.getByRole("textbox", { name: "搜索节点" }).fill("missing");
  await click(page, "清除筛选");
  await expect(page.getByText("暂无计算节点")).toBeVisible();
  await button(page, "接入节点").first().click();
  await expect(
    page.getByRole("dialog", { name: "接入计算节点" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await fits(page);
  expect(trial).toEqual({ writes: [], errors: [] });
});

test("小屏从账号菜单检查模拟版本，关闭二次确认不能提交升级", async ({
  page,
}) => {
  const trial = await site(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/environments");
  await menu(page, "访问管理");
  await expect(button(page, "demo")).toBeVisible();
  await click(page, "服务 Token");
  await expect(page.getByText("暂无服务 Token")).toBeVisible();
  await page.getByRole("textbox", { name: "搜索账号" }).fill("missing");
  await click(page, "清除筛选");
  await expect(button(page, "服务 Token")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await click(page, "切换夜间主题");
  await expect(button(page, "切换日间主题")).toBeVisible();
  await menu(page, "系统更新");
  await click(page, "检查更新");
  await click(page, "更新到 v1.1.0");
  await expect(button(page, "开始更新")).toBeVisible();
  await click(page, "取消");
  await expect(button(page, "开始更新")).toHaveCount(0);
  await expect(button(page, "检查更新")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "服务 Token")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await fits(page);
  expect(trial).toEqual({ writes: ["POST /system/update/check"], errors: [] });
});

test("空白环境不读版本；历史页失败可重试，不替换已选版本", async ({ page }) => {
  const api = await site(page);
  const chosen = {
    ...blueprint,
    latestVersion: 2,
    latestVersionId: "snapshot-2",
  };
  const original = {
    id: "snapshot-1",
    blueprintId: chosen.id,
    version: 1,
    assetCount: 3,
    networkCount: 2,
    createdAt: now,
  };
  const versions = [
    {
      ...original,
      id: chosen.latestVersionId,
      version: 2,
      assetCount: 1,
      networkCount: 1,
    },
    original,
  ];
  let calls = 0;
  await page.route("**/api/v1/blueprints?*", (route) =>
    route.fulfill({ json: [chosen] }),
  );
  await page.route("**/api/v1/blueprints/sample/versions?*", (route) => {
    calls++;
    if (calls === 1)
      return route.fulfill({
        status: 503,
        json: { detail: "暂时无法读取版本" },
      });
    return route.fulfill({ json: versions });
  });
  const writes: unknown[] = [];
  await page.route("**/api/v1/environments", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 502, json: { detail: "创建连接中断" } });
  });
  await page.goto("/environments");
  await click(page, "新建环境");
  const dialog = page.getByRole("dialog", { name: "新建环境" });
  const select = dialog.getByRole("textbox", { name: "环境模板", exact: true });
  await select.click();
  const option = page.getByRole("option", { name: chosen.name, exact: true });
  await expect(option).toBeVisible();
  expect(calls).toBe(0);
  await option.click();
  await expect(dialog).toContainText("暂时无法读取版本");
  const field = dialog.getByRole("textbox", { name: "版本", exact: true });
  await expect(field).toHaveValue("v2（最新）");
  await click(page, "重新加载版本");
  await expect(dialog).not.toContainText("暂时无法读取版本");
  await field.click();
  await page.getByRole("option", { name: "v1", exact: true }).click();
  await expect(dialog).toContainText("3 个资产");
  await expect(dialog).toContainText("2 个网段");
  await expect(dialog).toContainText("相比 v2");
  await expect(dialog).toContainText("资产 +2");
  await expect(dialog).toContainText("网段 +1");
  await dialog.getByRole("switch", { name: "创建后运行" }).uncheck();
  await dialog.getByRole("button", { name: "创建环境", exact: true }).click();
  await expect(dialog).toContainText("创建连接中断");
  await expect(field).toHaveValue("v1");
  expect(writes).toEqual([
    {
      name: chosen.name,
      projectId: chosen.projectId,
      blueprintVersionId: original.id,
      run: false,
      clientRequestId: expect.any(String),
    },
  ]);
  await click(page, "取消");
  expect(api.errors).toEqual([]);
});

test("单一全局导航跨桌面手机与缩放，保留当前页、焦点及浏览器返回", async ({
  page,
}) => {
  const trial = await site(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const rail = page.getByRole("navigation", { name: "主导航" });
  const active = rail.locator("[aria-current=page]");
  const compact = button(page, "打开主导航");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/environments");
  await expect(rail).toHaveCount(1);
  await expect(active).toHaveAttribute("href", "/environments");
  await expect(compact).toHaveCount(0);
  const input = page.getByRole("textbox", { name: "搜索环境" });
  await input.press("ArrowDown");
  const first = page.getByRole("link", { name: /课程示例/ });
  await expect(first).toBeFocused();
  await first.press("ArrowUp");
  await expect(input).toBeFocused();
  await header(page, "模板");
  await expect(active).toHaveAttribute("href", "/templates");
  await page.setViewportSize({ width: 760, height: 800 });
  await expect(rail).toHaveCount(0);
  await compact.press("Enter");
  await expect(rail).toHaveCount(1);
  await expect(active).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(rail).toHaveCount(0);
  await expect(compact).toBeFocused();
  await compact.press("Enter");
  await expect(active).toBeFocused();
  await page.setViewportSize({ width: 761, height: 800 });
  await expect(compact).toHaveCount(0);
  await expect(rail).toHaveCount(1);
  await expect(active).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(compact).toBeVisible();
  await header(page, "访问管理");
  await expect(rail).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "访问管理" })).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "模板", exact: true }),
  ).toBeVisible();
  await expect(compact).toBeInViewport();
  await expect(rail).toHaveCount(0);
  expect(trial).toEqual({ errors: [], writes: [] });
});
test("只读账号的桌面导轨和手机抽屉都不展开管理员入口", async ({ page }) => {
  const trial = await site(page);
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { ...account, administrator: false } }),
  );
  await page.goto("/environments");
  const nav = page.getByRole("navigation", { name: "主导航" });
  await expect(nav.getByRole("link")).toHaveCount(2);
  await expect(button(page, "新建环境")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await button(page, "打开主导航").click();
  await expect(nav.getByRole("link")).toHaveCount(2);
  await expect(nav.getByRole("link", { name: /资源|访问管理/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await click(page, "账号菜单 · demo");
  await expect(page.getByRole("menuitem", { name: "修改密码" })).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: /访问管理|系统更新/ }),
  ).toHaveCount(0);
  expect(trial).toEqual({ errors: [], writes: [] });
});
test("模拟登录中隐藏已展开的输入，回执失败保留账号并返回密码框", async ({
  page,
}) => {
  const trial = await site(page, false);
  let sent = 0;
  await page.route("**/api/v1/sessions/login", async (r) => {
    sent++;
    return r.fulfill({ status: 503, json: { detail: "暂时无法登录" } });
  });
  await page.goto("/environments");
  const field = page
    .getByLabel("密码")
    .and(page.locator('input[autocomplete="current-password"]'));
  const name = page.getByRole("textbox", { name: "账号" });
  await name.fill("demo");
  await field.fill("offline-fixture-only");
  await field.dispatchEvent("keydown", {
    key: "Shift",
    modifierCapsLock: true,
  });
  await expect(page.getByText("大写锁定已开启")).toBeVisible();
  await button(page, "显示密码").press("Enter");
  await expect(field).toHaveAttribute("type", "text");
  await field.press("Enter");
  await expect(page.getByText("暂时无法登录")).toBeVisible();
  await expect(field).toHaveAttribute("type", "password");
  await expect(field).toBeFocused();
  await expect(name).toHaveValue("demo");
  expect(sent).toBe(1);
  expect(trial).toEqual({ errors: [], writes: [] });
});
test("更新确认不会被后台刷新静默切到另一版本，长发布说明可直接定位", async ({
  page,
}) => {
  const trial = await site(page);
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release = "v2",
    requests = 0;
  await page.route("**/api/v1/system/update", (r) => {
    requests++;
    return r.fulfill({
      json: {
        currentVersion: "v1",
        available: true,
        canApply: true,
        ...(release === "v3" ? { checkedAt: now } : {}),
        latest: {
          version: release,
          name: "Netlab " + release,
          notes:
            "## 资源\n\n" +
            "一段测试用说明。".repeat(80) +
            "\n\n## 管理\n\n- 管理记录",
          publishedAt: now,
        },
      },
    });
  });
  await page.goto("/environments");
  await menu(page, "系统更新");
  const list = page.getByRole("group", { name: "发布说明目录" });
  await list.getByRole("button", { name: "管理", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "管理", exact: true }),
  ).toBeFocused();
  await click(page, "更新到 v2");
  const dialog = page.getByRole("dialog", { name: "更新到 v2", exact: true });
  await expect(dialog).toBeVisible();
  release = "v3";
  await page.clock.fastForward(3300);
  await expect(dialog).toContainText("版本或更新状态已变化");
  await expect(button(page, "开始更新")).toBeDisabled();
  await click(page, "取消");
  await expect(button(page, "更新到 v3")).toBeEnabled();
  expect(requests).toBeGreaterThanOrEqual(2);
  expect(trial).toEqual({ errors: [], writes: [] });
});
