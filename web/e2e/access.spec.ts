import { expect, test, type Page } from "@playwright/test";

const permissions = [
  "read",
  "operate",
  "session",
  "file",
  "observe",
  "network",
  "access",
  "compose",
  "manage",
];
const roles = [
  { key: "viewer", name: "查看者", permissions: ["read"] },
  { key: "operator", name: "操作员", permissions: permissions.slice(0, 7) },
  { key: "manager", name: "管理员", permissions },
];
const time = "2026-10-02T08:00:00Z";
const admin = {
  id: "admin",
  name: "admin",
  kind: "user",
  administrator: true,
  disabled: false,
  createdAt: time,
};
const player = {
  id: "player",
  name: "测试用户",
  kind: "user",
  administrator: false,
  disabled: false,
  createdAt: time,
};
const environment = {
  id: "env",
  projectId: "default",
  name: "共享测试环境",
  revision: 1,
  status: "running",
  permissions,
  assetPermissions: { one: permissions },
  view: {},
  spec: {
    networks: [],
    assets: [
      {
        id: "one",
        name: "Web 服务",
        templateId: "template",
        resources: { cpu: 1, memoryMiB: 512, diskGiB: 1 },
        interfaces: [],
      },
    ],
  },
  createdAt: time,
  updatedAt: time,
};

async function fixture(page: Page) {
  const principals = [admin, player];
  const calls: { method: string; path: string; body: unknown }[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    const body = request.postDataJSON();
    calls.push({ method: request.method(), path, body });
    let response: unknown = [];
    let status = 200;
    if (path === "/identity")
      response = {
        id: "admin",
        name: "admin",
        administrator: true,
        roles,
        grants: [],
      };
    else if (path === "/principals" && request.method() === "POST") {
      const created = { ...player, id: "new-user", name: body.name };
      principals.push(created);
      response = created;
      status = 201;
    } else if (path === "/principals")
      response = principals.filter(
        (principal) =>
          principal.kind === (url.searchParams.get("kind") ?? "user"),
      );
    else if (path.startsWith("/principals/") && request.method() === "PUT") {
      Object.assign(
        principals.find(
          (principal) => principal.id === path.split("/").at(-1),
        )!,
        { name: body.name, disabled: body.disabled },
      );
      status = 204;
    } else if (path === "/service-tokens") {
      const principal = {
        ...player,
        id: "service",
        name: body.name,
        kind: "token",
      };
      principals.push(principal);
      response = { principal, token: "fixture-once-token" };
      status = 201;
    } else if (path === "/service-tokens/service") {
      principals.find((principal) => principal.id === "service")!.disabled =
        true;
      status = 204;
    } else if (path === "/environments/summary")
      response = { total: 1, statuses: { running: 1 } };
    else if (path === "/environments")
      response = [{ ...environment, assetCount: 1, networkCount: 0 }];
    else if (path === "/environments/env/storage")
      return route.fulfill({
        status: 503,
        json: { detail: "Storage unavailable in access fixture" },
      });
    else if (path === "/environments/env") response = environment;
    else if (path === "/environments/env/state")
      response = {
        id: "env",
        revision: 1,
        status: "running",
        assets: [],
        updatedAt: time,
      };
    else if (path === "/environments/env/grants") {
      if (request.method() === "PUT") status = 204;
      else
        response = {
          ownerId: "admin",
          grants: [],
          inherited: [],
          subjects: principals,
        };
    }
    await route.fulfill({
      status,
      contentType: "application/json",
      body: status === 204 ? undefined : JSON.stringify(response),
    });
  });
  return calls;
}

test("account management creates, edits and disables an ordinary user", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: "新建用户", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "账号名称" }).fill("新用户");
  await dialog.getByLabel("密码").fill("fixture-password");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator("tbody")).toContainText("新用户");
  expect(calls.find((call) => call.method === "POST")?.body).toEqual({
    name: "新用户",
    password: "fixture-password",
    administrator: false,
    grants: [],
  });
  await page.getByRole("button", { name: "管理新用户", exact: true }).click();
  await page.getByRole("menuitem", { name: "编辑账号" }).click();
  await dialog.getByRole("textbox", { name: "账号名称" }).fill("编辑用户");
  await dialog.getByLabel("重置密码", { exact: true }).fill("updated-password");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator("tbody")).toContainText("编辑用户");
  await page.getByRole("button", { name: "管理编辑用户", exact: true }).click();
  await page.getByRole("menuitem", { name: "停用", exact: true }).click();
  await expect(
    page.locator("tbody tr").filter({ hasText: "编辑用户" }),
  ).toContainText("已停用");
  expect(
    calls.filter((call) => call.method === "PUT").map((call) => call.body),
  ).toEqual([
    {
      name: "编辑用户",
      disabled: false,
      password: "updated-password",
      administrator: false,
    },
    { name: "编辑用户", disabled: true },
  ]);
});

test("service token uses a scoped role with file permission removed, then revokes", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    Object.assign(window, { testClipboard: navigator.clipboard });
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  const calls = await fixture(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: "服务 Token", exact: true }).click();
  await page.getByRole("button", { name: "签发 Token", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await drawer
    .getByRole("textbox", { name: "Token 名称", exact: true })
    .fill("自动化服务");
  await drawer
    .getByRole("button", { name: "添加授权范围", exact: true })
    .click();
  await drawer.getByRole("textbox", { name: "环境", exact: true }).click();
  await page.getByRole("option", { name: "共享测试环境", exact: true }).click();
  await drawer.getByRole("button", { name: "指定环境", exact: true }).click();
  await expect(
    drawer.getByRole("textbox", { name: "环境", exact: true }),
  ).toHaveValue("共享测试环境");
  await drawer.getByRole("textbox", { name: "角色", exact: true }).click();
  await page.getByRole("option", { name: "操作员", exact: true }).click();
  await drawer.getByRole("button", { name: "细项权限", exact: true }).click();
  await drawer
    .getByRole("checkbox", { name: "文件传输", exact: true })
    .uncheck();
  await drawer.getByRole("button", { name: "签发", exact: true }).click();
  await expect(drawer.locator("code")).toHaveText("fixture-once-token");
  await drawer.getByRole("button", { name: "复制 Token", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          window as unknown as { testClipboard: Clipboard }
        ).testClipboard.readText(),
      ),
    )
    .toBe("fixture-once-token");
  const issued = calls.find((call) => call.path === "/service-tokens")?.body;
  expect(issued).toEqual({
    name: "自动化服务",
    grants: [
      {
        scopeKind: "environment",
        scopeId: "env",
        permissions: roles[1].permissions.filter(
          (permission) => permission !== "file",
        ),
      },
    ],
  });
  await drawer.getByRole("button", { name: "完成", exact: true }).click();
  await expect(page.getByText("fixture-once-token")).not.toBeVisible();
  await page
    .getByRole("button", { name: "管理自动化服务", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "撤销 Token", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "撤销", exact: true })
    .click();
  await expect(
    page.locator("tbody tr").filter({ hasText: "自动化服务" }),
  ).toContainText("已撤销");
  expect(
    calls.some(
      (call) =>
        call.method === "DELETE" && call.path === "/service-tokens/service",
    ),
  ).toBe(true);
});

test("environment sharing applies a role to selected assets without file access", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "共享环境", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("textbox", { name: "添加成员", exact: true }).click();
  await page.getByRole("option", { name: "测试用户", exact: true }).click();
  await drawer.getByRole("button", { name: "添加成员", exact: true }).click();
  await drawer.getByRole("textbox", { name: "角色", exact: true }).click();
  await page.getByRole("option", { name: "操作员", exact: true }).click();
  await drawer.getByRole("button", { name: "细项权限", exact: true }).click();
  await drawer
    .getByRole("checkbox", { name: "文件传输", exact: true })
    .uncheck();
  await drawer.getByRole("textbox", { name: "授权资产", exact: true }).click();
  await page.getByRole("option", { name: "Web 服务", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    .toBeLessThanOrEqual(0);
  await drawer.getByRole("button", { name: "保存授权", exact: true }).click();
  expect(
    calls.find((call) => call.path.endsWith("/grants") && call.method === "PUT")
      ?.body,
  ).toEqual([
    {
      principalId: "player",
      permissions: roles[1].permissions.filter(
        (permission) => permission !== "file",
      ),
      assetIds: ["one"],
    },
  ]);
  await expect(drawer).not.toBeVisible();
});

test("访问、授权与更新在四种屏宽和日夜主题保持完整可操作", async ({ page }) => {
  test.setTimeout(60000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fixture(page);
  await page.route("**/api/v1/system/update**", (route) =>
    route.fulfill({
      json: {
        currentVersion: "v1.0.5",
        available: true,
        canApply: true,
        checkedAt: time,
        latest: {
          version: "v1.1.0",
          name: "Netlab v1.1.0",
          notes:
            "## 网络与观测\n\n- 完善多节点连接和实时流量分析。\n\n## 管理\n\n- 改进资源、模板与访问管理。",
          publishedAt: time,
          url: "https://github.com/scmypapa/netlab/releases/tag/v1.1.0",
        },
      },
    }),
  );
  await page.goto("/accounts");
  for (const theme of ["light", "dark"]) {
    if (
      (await page.locator("html").getAttribute("data-mantine-color-scheme")) !==
      theme
    )
      await page
        .getByRole("button", {
          name: theme === "dark" ? "切换夜间主题" : "切换日间主题",
        })
        .click();
    for (const width of [390, 1366, 1920, 2560]) {
      await page.setViewportSize({ width, height: width === 1366 ? 768 : 900 });
      await expect(
        page.getByRole("heading", { name: "访问管理", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(page.locator(".global-header")).toHaveCount(1);
      if (width <= 760) {
        await expect(
          page.getByRole("navigation", { name: "主导航" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "打开主导航" }),
        ).toBeInViewport();
      } else {
        await expect(
          page.getByRole("navigation", { name: "主导航" }),
        ).toHaveCount(1);
        await expect(
          page.getByRole("button", { name: "打开主导航" }),
        ).toHaveCount(0);
      }
      expect(
        await page.locator(".global-header").evaluate((header) => {
          const nav = header
            .querySelector(".primary-nav,.navigation-trigger")!
            .getBoundingClientRect();
          const tools = header
            .querySelector(".global-tools")!
            .getBoundingClientRect();
          return (
            nav.width > 0 &&
            tools.width > 0 &&
            (innerWidth <= 760
              ? nav.right <= tools.left
              : nav.bottom <= tools.top)
          );
        }),
      ).toBe(true);
      await page.getByRole("button", { name: "新建用户", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "添加授权范围" }).click();
      await dialog.getByRole("textbox", { name: "环境", exact: true }).click();
      await page
        .getByRole("option", { name: "共享测试环境", exact: true })
        .click();
      await dialog.getByRole("button", { name: "细项权限" }).click();
      await expect(
        dialog.getByRole("checkbox", { name: "文件传输", exact: true }),
      ).toBeVisible();
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await expect(
        dialog.getByRole("button", { name: "保存", exact: true }),
      ).toBeInViewport();
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      await page.locator(".profile").click();
      await page
        .getByRole("menuitem", { name: "系统更新", exact: true })
        .click();
      const update = page.getByRole("dialog", {
        name: "系统更新",
        exact: true,
      });
      await expect(
        update.getByRole("button", { name: "更新到 v1.1.0", exact: true }),
      ).toBeVisible();
      expect(
        await update.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(update).not.toBeVisible();
    }
  }
});

test("登录表单在日夜主题和窄屏下可访问", async ({ page }) => {
  test.setTimeout(30000);
  await page.route("**/api/v1/identity", (route) =>
    route.fulfill({ status: 401, json: { error: "unauthorized" } }),
  );
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [390, 1366, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/environments");
      await expect(
        page.getByRole("heading", { name: "登录 Netlab", exact: true }),
      ).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute(
        "data-mantine-color-scheme",
        theme,
      );
      await expect(
        page.getByRole("textbox", { name: "账号", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "登录", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
});

test("只展开指定账号的直接授权，读取失败可重试，不写账号或猜权限", async ({
  page,
}) => {
  const calls = await fixture(page);
  let reads = 0;
  const grants = [
    {
      scopeKind: "project",
      scopeId: "default",
      scopeName: "默认项目",
      permissions: ["read"],
    },
    {
      scopeKind: "environment",
      scopeId: "env",
      scopeName: "东南风电",
      permissions: ["read"],
    },
    {
      scopeKind: "asset",
      scopeId: "env/one",
      scopeName: "东南风电 / 日志服务器",
      permissions: ["read", "operate"],
    },
  ];
  await page.route("**/api/v1/principals/player/grants", (route) => {
    reads++;
    return reads === 1
      ? route.fulfill({ status: 503, json: { detail: "暂时无法读取授权" } })
      : route.fulfill({ json: grants });
  });
  await page.goto("/accounts");
  const summary = page.getByRole("region", {
    name: "测试用户的直接授权",
    exact: true,
  });
  const toggle = page.getByRole("button", {
    name: "查看测试用户的授权范围",
    exact: true,
  });
  await expect(toggle).toBeVisible();
  expect(reads).toBe(0);
  await toggle.press("Enter");
  await expect(summary).toContainText("暂时无法读取授权");
  await expect(summary).not.toContainText("未配置直接授权");
  await summary.getByRole("button", { name: "重新读取", exact: true }).click();
  await expect(summary).toContainText("东南风电 / 日志服务器");
  await expect(summary).not.toContainText("env");
  await expect(summary).toContainText("查看环境、启停与重启");
  await page.setViewportSize({ width: 345, height: 810 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(345);
  await toggle.click();
  await expect(summary).toHaveCount(0);
  expect(reads).toBe(2);
  expect(
    calls.filter((c) => c.method !== "GET" || c.path.endsWith("/grants")),
  ).toEqual([]);
});
