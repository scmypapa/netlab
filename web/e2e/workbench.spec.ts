import { expect, test, type Page } from "@playwright/test";

test("环境占用包含基础镜像，波浪条展示动态可用空间", async ({ page }) => {
  await fixture(page);
  let reads = 0;
  let availableGiB = 10;
  await page.route("**/api/v1/environments/env/storage", (route) => {
    reads++;
    return route.fulfill({
      json: {
        bytes: 3.7 * 2 ** 30,
        baseBytes: 2 * 2 ** 30,
        measuredAt: "2026-11-04T05:00:00Z",
        locations: [
          {
            id: "node",
            name: "计算节点",
            bytes: 3.7 * 2 ** 30,
            baseBytes: 2 * 2 ** 30,
            capacityBytes: 20 * 2 ** 30,
            availableBytes: availableGiB * 2 ** 30,
            environments: [
              { id: "env", name: "本环境", bytes: 3.7 * 2 ** 30 },
              { id: "other-env", name: "工业实验室", bytes: 3 * 2 ** 30 },
            ],
          },
        ],
      },
    });
  });
  await page.goto("/environments/env");
  const trigger = page.getByRole("button", {
    name: "环境占用 3.7 GiB，查看存储详情",
    exact: true,
  });
  await expect(trigger).toBeVisible();
  const initialReads = reads;
  for (const width of [1366, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await trigger.click();
    await expect(
      page.getByRole("heading", { name: "环境存储", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("计算节点", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("img", {
        name: /^基础镜像 2 GiB，增量数据 1.7 GiB，当前可用/,
      }),
    ).toBeVisible();
    const panel = page.getByRole("dialog", {
      name: "环境占用 3.7 GiB，查看存储详情",
      exact: true,
    });
    await expect(panel).toHaveCSS("background-color", "rgb(255, 255, 255)");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width === 1366)
      await page.screenshot({
        path: test.info().outputPath("environment-storage.png"),
        animations: "disabled",
      });
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("heading", { name: "环境存储", exact: true }),
    ).toHaveCount(0);
  }
  await trigger.click();
  const currentSegment = page.locator('[data-storage-segment="env"]');
  const otherSegment = page.locator('[data-storage-segment="other-env"]');
  await expect(currentSegment).toHaveAttribute("x", "0");
  await expect(page.locator('[data-storage-segment="free"]')).toHaveAttribute(
    "fill",
    "#3b82f6",
  );
  await otherSegment.hover();
  await expect(page.getByRole("tooltip")).toContainText("工业实验室");
  await page.keyboard.press("Escape");
  expect(reads).toBe(initialReads);
  availableGiB = 5;
  await trigger.click();
  await page.getByRole("button", { name: "刷新存储占用", exact: true }).click();
  await expect.poll(() => reads).toBe(initialReads + 1);
  await expect(
    page.getByRole("img", {
      name: "基础镜像 2 GiB，增量数据 1.7 GiB，当前可用 5 GiB，其他环境 3 GiB",
      exact: true,
    }),
  ).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(
    page.getByRole("img", { name: /^基础镜像/ }).locator("path"),
  ).toHaveCSS("animation-name", "none");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "切换夜间主题" }).click();
  await trigger.click();
  await expect(
    page.getByRole("dialog", {
      name: "环境占用 3.7 GiB，查看存储详情",
      exact: true,
    }),
  ).toHaveCSS("background-color", "rgb(23, 34, 49)");
  await page.screenshot({
    path: test.info().outputPath("environment-storage-dark.png"),
    animations: "disabled",
  });
});

test("SSH 密码配置自动读取所选端口的身份并保存", async ({ page, context }) => {
  await fixture(context);
  let submitted: unknown;
  await context.route("**/api/v1/environments/env/assets/web/ssh", (route) => {
    if (route.request().method() === "PUT") {
      submitted = route.request().postDataJSON();
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { detail: "尚未配置" } });
  });
  let releaseInitial: () => void = () => {};
  const initial = new Promise<void>((resolve) => {
    releaseInitial = resolve;
  });
  const ports: number[] = [];
  await context.route(
    "**/api/v1/environments/env/assets/web/ssh/host-key",
    async (route) => {
      const { port } = route.request().postDataJSON();
      ports.push(port);
      if (port === 22) await initial;
      await route.fulfill({ json: { fingerprint: `SHA256:server-${port}` } });
    },
  );
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await page.getByRole("button", { name: "连接方式", exact: true }).click();
  const opened = context.waitForEvent("page");
  await page.getByRole("menuitem", { name: "SSH", exact: true }).click();
  const consolePage = await opened;
  const dialog = consolePage.getByRole("dialog", { name: "web-01 · SSH" });
  await dialog
    .getByRole("textbox", { name: "用户名", exact: true })
    .fill("operator");
  await dialog
    .getByRole("textbox", { name: "密码", exact: true })
    .fill("test-password");
  await expect.poll(() => ports).toContain(22);
  await expect(
    dialog.getByRole("button", { name: "信任并保存" }),
  ).toBeDisabled();
  await dialog.getByText("连接选项", { exact: true }).click();
  await dialog.getByRole("textbox", { name: "端口", exact: true }).fill("2222");
  await expect(dialog).toContainText("SHA256:server-2222");
  releaseInitial();
  await expect(
    dialog.getByRole("button", { name: "信任并保存" }),
  ).toBeEnabled();
  for (const width of [1366, 1920]) {
    await consolePage.setViewportSize({ width, height: 900 });
    expect(
      await dialog.evaluate((element) => element.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await dialog.getByRole("button", { name: "信任并保存" }).click();
  await expect
    .poll(() => submitted)
    .toMatchObject({
      username: "operator",
      password: "test-password",
      authKind: "password",
      port: 2222,
      hostKey: "SHA256:server-2222",
    });
  await consolePage.close();
});

test("文件工作区切换视图时退出，目录操作保留键盘入口", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/v1/environments/env/assets/web/files**", (route) =>
    route.fulfill({
      json: [
        {
          name: "logs",
          kind: "directory",
          size: 0,
          modifiedAt: "2026-10-05T08:00:00Z",
        },
        {
          name: "config.json",
          kind: "file",
          size: 256,
          modifiedAt: "2026-10-05T08:00:00Z",
        },
      ],
    }),
  );
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await page.getByRole("button", { name: "文件", exact: true }).click();
  const files = page.getByRole("table", { name: "文件列表" });
  const entry = files.getByRole("row").filter({ hasText: "config.json" });
  await expect(entry).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "对象详情" }),
  ).toHaveCount(0);
  await entry.focus();
  await page.keyboard.press("F2");
  const rename = page.getByRole("dialog", { name: "重命名", exact: true });
  await expect(rename).toBeVisible();
  await rename.getByRole("button", { name: "取消", exact: true }).click();
  for (const width of [1366, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page
    .getByRole("radio", { name: "拓扑", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await expect(files).toHaveCount(0);
  await expect(page).toHaveURL(/\/environments\/env$/);
  // The route URL changes before React commits the new workspace. The
  // outgoing file view can still contain a checked “资产” radio at this point.
  await expect(page.getByLabel("拓扑画布", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "拓扑", exact: true }),
  ).toBeChecked();
  await page
    .getByRole("radiogroup", { name: "工作区视图" })
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await expect(page).toHaveURL(/\/environments\/env\?view=assets$/);
  await expect(
    page.getByRole("textbox", { name: "查找资产", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "关闭对象详情", exact: true }).click();
  await page
    .getByRole("textbox", { name: "查找资产", exact: true })
    .fill("10.10.0.11");
  await expect(
    page
      .getByRole("table")
      .getByRole("button", { name: "windows-01", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("table")
      .getByRole("button", { name: "web-01", exact: true }),
  ).toHaveCount(0);
});

test("独立控制台全屏设置与重连保持会话一致", async ({ page, context }) => {
  await fixture(context);
  await context.route("**/api/v1/environments/env/assets/web/ssh", (route) =>
    route.fulfill({
      json: {
        username: "operator",
        port: 22,
        authKind: "password",
        hostKey: "SHA256:server",
      },
    }),
  );
  let connections = 0;
  await context.routeWebSocket(
    /\/api\/v1\/environments\/env\/assets\/web\/console\?kind=ssh$/,
    (socket) => {
      connections++;
      socket.send(Buffer.from("ready\r\n"));
    },
  );
  await context.addInitScript(() => {
    const sockets: WebSocket[] = [];
    Object.assign(window, { consoleSockets: sockets });
    const NativeSocket = WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        if (String(url).includes("/console")) sockets.push(this);
      }
    };
  });
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await page.getByRole("button", { name: "连接方式", exact: true }).click();
  const openedPage = context.waitForEvent("page");
  await page.getByRole("menuitem", { name: "SSH", exact: true }).click();
  const consolePage = await openedPage;
  await expect.poll(() => connections).toBeGreaterThan(0);
  const connection = consolePage.getByRole("region", {
    name: "资产连接",
    exact: true,
  });
  await expect(connection.getByText("已连接", { exact: true })).toBeVisible();
  const opened = connections;
  await connection
    .getByRole("button", { name: "全屏连接", exact: true })
    .click();
  await expect
    .poll(() => consolePage.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(true);
  await connection
    .getByRole("button", { name: "连接设置", exact: true })
    .click();
  const settings = consolePage.getByRole("dialog", { name: "web-01 · SSH" });
  await expect(
    settings.getByRole("textbox", { name: "用户名", exact: true }),
  ).toBeVisible();
  expect(
    await settings.evaluate((element) =>
      Boolean(element.closest('[aria-label="资产连接"]')),
    ),
  ).toBe(true);
  await settings.getByRole("button", { name: "取消", exact: true }).click();
  await connection
    .getByRole("button", { name: "退出全屏连接", exact: true })
    .click();
  await expect
    .poll(() => consolePage.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(false);
  expect(connections).toBe(opened);
  await consolePage.evaluate(() => {
    const sockets = (window as unknown as { consoleSockets: WebSocket[] })
      .consoleSockets;
    sockets
      .at(-1)!
      .dispatchEvent(
        new CloseEvent("close", { code: 1011, reason: "节点连接断开" }),
      );
  });
  await expect(connection.getByRole("status")).toHaveText("节点连接断开");
  await connection
    .getByRole("button", { name: "重新连接", exact: true })
    .click();
  await expect(connection.getByRole("status")).toHaveText("已连接");
  expect(connections).toBe(opened + 1);
  expect(
    await consolePage.evaluate(() => {
      const sockets = (window as unknown as { consoleSockets: WebSocket[] })
        .consoleSockets;
      const previous = sockets.at(-2)!;
      previous.dispatchEvent(
        new CloseEvent("close", { code: 1000, reason: "旧连接已结束" }),
      );
      return (
        previous.onclose === null &&
        previous.onmessage === null &&
        previous.onopen === null
      );
    }),
  ).toBe(true);
  await expect(connection.getByRole("status")).toHaveText("已连接");
  await consolePage.close();
});

test("会话过期后切换账号清除前账号的环境缓存", async ({ page }) => {
  await fixture(page);
  let expired = false;
  let switched = false;
  await page.route("**/api/v1/identity", (route) =>
    route.fulfill({
      status: expired ? 401 : 200,
      json: expired
        ? { detail: "会话已过期" }
        : {
            id: switched ? "second" : "first",
            name: switched ? "second" : "first",
            administrator: !switched,
          },
    }),
  );
  await page.route("**/api/v1/sessions/login", (route) => {
    expired = false;
    switched = true;
    return route.fulfill({
      json: { id: "second", name: "second", administrator: false },
    });
  });
  await page.route("**/api/v1/environments/env", async (route) => {
    if (switched)
      await route.fulfill({ status: 403, json: { detail: "无权访问" } });
    else await route.fallback();
  });
  await page.clock.install();
  await page.goto("/environments/env");
  await expect(
    page.getByRole("heading", { name: "混合环境", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "模板", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "模板", exact: true }),
  ).toBeVisible();
  expired = true;
  await page.clock.fastForward(11000);
  await page.evaluate(() => {
    history.pushState({}, "", "/environments/env");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(
    page.getByRole("heading", { name: "登录 Netlab" }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "账号" }).fill("second");
  await page
    .locator('input[autocomplete="current-password"]')
    .fill("fixture-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByText("无权访问", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "混合环境", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "windows-01", exact: true }),
  ).toHaveCount(0);
});

test("克隆后源控制台保持绑定且不自动连接副本", async ({ page, context }) => {
  await fixture(context);
  const connections: string[] = [];
  await context.routeWebSocket(
    /\/api\/v1\/environments\/[^/]+\/assets\/web\/console\?kind=terminal$/,
    (socket) => {
      connections.push(socket.url());
      socket.close({ code: 1000 });
    },
  );
  await context.route("**/api/v1/environments/env/recovery-points**", (route) =>
    route.fulfill({
      json: [
        {
          id: "point",
          environmentId: "env",
          name: "源恢复点",
          revision: 1,
          state: "ready",
          assetCount: 2,
          sizeBytes: 1024,
          createdAt: "2026-10-05T08:00:00Z",
        },
      ],
    }),
  );
  await context.route("**/api/v1/environments", (route) =>
    route.fulfill({ status: 201, json: { id: "clone" } }),
  );
  const response = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/environments/env"),
  );
  await page.goto("/environments/env");
  const original = await (await response).json();
  await context.route("**/api/v1/environments/clone", (route) =>
    route.fulfill({ json: { ...original, id: "clone", name: "环境副本" } }),
  );
  await context.route("**/api/v1/environments/clone/state", (route) =>
    route.fulfill({
      json: {
        id: "clone",
        revision: 1,
        status: "running",
        assets: [],
        updatedAt: original.updatedAt,
      },
    }),
  );
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  const opened = context.waitForEvent("page");
  await page.getByRole("button", { name: "终端", exact: true }).click();
  const consolePage = await opened;
  await expect.poll(() => connections.length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "环境操作" }).click();
  await page.getByRole("menuitem", { name: "恢复点", exact: true }).click();
  await page.getByRole("button", { name: "源恢复点操作" }).click();
  await page.getByRole("menuitem", { name: "克隆为新环境" }).click();
  const dialog = page.getByRole("dialog", {
    name: "克隆为新环境",
    exact: true,
  });
  await dialog.getByRole("textbox", { name: "环境名称" }).fill("环境副本");
  await dialog.getByRole("button", { name: "创建环境", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "环境副本", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "资产连接" })).toHaveCount(0);
  expect(connections.every((url) => url.includes("/environments/env/"))).toBe(
    true,
  );
  await expect(consolePage).toHaveURL(
    /\/environments\/env\/console\/web\/terminal$/,
  );
  await expect(
    consolePage.getByRole("region", { name: "资产连接" }),
  ).toBeVisible();
  await consolePage.close();
});

test("虚拟机按完整 PCI 设备组绑定节点并保存到原草稿", async ({ page }) => {
  const calls = await fixture(page);
  await page.route("**/api/v1/nodes**", (route) =>
    route.fulfill({
      json: [
        {
          id: "node",
          name: "Compute A",
          state: "ready",
          vmHardware: {
            pciGroups: [
              {
                id: "gpu",
                name: "Graphics controller",
                available: true,
                devices: ["0000:03:00.0", "0000:03:00.1"],
              },
              {
                id: "nic",
                name: "Host NIC",
                available: false,
                devices: ["0000:04:00.0"],
              },
            ],
          },
        },
      ],
    }),
  );
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑资产" });
  await editor.getByRole("button", { name: "PCI 直通" }).click();
  await editor.getByRole("textbox", { name: "宿主节点", exact: true }).click();
  await page.getByRole("option", { name: "Compute A", exact: true }).click();
  await editor.getByRole("textbox", { name: "设备组", exact: true }).click();
  await expect(
    page.getByRole("option", { name: "Host NIC", exact: true }),
  ).toHaveAttribute("data-combobox-disabled", "true");
  await page
    .getByRole("option", { name: "Graphics controller", exact: true })
    .click();
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await editor.evaluate((element) => element.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await editor.getByRole("button", { name: "更新资产", exact: true }).click();
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  expect(
    calls.find((call) => call.path.endsWith("/draft"))?.body,
  ).toMatchObject({
    spec: {
      assets: [
        expect.anything(),
        expect.objectContaining({
          id: "windows",
          pciBinding: { nodeId: "node", groupIds: ["gpu"] },
        }),
      ],
    },
  });
});

test("资产迁移选择节点并提交原运行修订", async ({ page }) => {
  await fixture(page);
  let submitted: unknown;
  await page.route(
    "**/api/v1/environments/env/assets/windows/migrations",
    async (route) => {
      if (route.request().method() === "POST") {
        submitted = route.request().postDataJSON();
        await route.fulfill({
          status: 202,
          json: { id: "migration", state: "queued", phase: "queued" },
        });
      } else {
        await route.fulfill({
          json: [
            {
              id: "other",
              name: "Worker B",
              live: true,
              available: { cpu: 8, memoryMiB: 8192 },
            },
          ],
        });
      }
    },
  );
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "迁移节点", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "迁移 windows-01" });
  await dialog.getByRole("radio", { name: /Worker B/ }).check();
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await dialog.evaluate((element) => element.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await dialog.getByRole("button", { name: "在线迁移", exact: true }).click();
  await expect
    .poll(() => submitted)
    .toEqual({
      expectedRevision: 1,
      targetNodeId: "other",
      clientRequestId: expect.any(String),
    });
  await expect(dialog).not.toBeVisible();
});

test("资产附加持久卷，容量取自目录并通过现有草稿提交", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/v1/volumes", (route) =>
    route.fulfill({
      json: [
        {
          id: "durable-data",
          name: "业务文件",
          nodeId: "node",
          storagePoolId: "default:node",
          kind: "container",
          sizeGiB: 3,
          state: "ready",
          references: [],
        },
      ],
    }),
  );
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑资产" });
  await editor.getByRole("button", { name: "数据卷", exact: true }).click();
  await editor.getByRole("button", { name: "添加数据卷", exact: true }).click();
  await editor.getByRole("textbox", { name: "数据来源" }).click();
  await page.getByRole("option", { name: "业务文件", exact: true }).click();
  await expect(
    editor.getByRole("textbox", { name: "容量 · GiB", exact: true }),
  ).toBeDisabled();
  await expect(
    editor.getByRole("textbox", { name: "容量 · GiB", exact: true }),
  ).toHaveValue("3");
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await editor.evaluate((element) => element.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await editor.getByRole("button", { name: "更新资产", exact: true }).click();
  const saved = page.waitForRequest(
    (request) =>
      request.method() === "PUT" &&
      new URL(request.url()).pathname === "/api/v1/environments/env/draft",
  );
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  expect((await saved).postDataJSON()).toMatchObject({
    spec: {
      assets: [
        expect.objectContaining({
          id: "web",
          volumes: [
            expect.objectContaining({
              persistentVolumeId: "durable-data",
              sizeGiB: 3,
              mountPath: "/data",
            }),
          ],
        }),
        expect.anything(),
      ],
    },
  });
});

import type { Identity, Operation, Schema } from "../src/api/client";

test("系统更新展示正式发布日志并提交指定版本", async ({ page }) => {
  await fixture(page);
  const now = new Date().toISOString();
  let state: Schema<"SystemUpdate"> = {
    currentVersion: "v1.0.0",
    available: true,
    canApply: true,
    checkedAt: now,
    latest: {
      version: "v1.1.0",
      name: "Netlab v1.1.0",
      notes: "## 网络\n\n- 改进跨节点连接\n\n## 运维\n\n- 完善资源曲线",
      publishedAt: now,
      url: "https://github.com/scmypapa/netlab/releases/tag/v1.1.0",
    },
  };
  const submitted: unknown[] = [];
  await page.route("**/api/v1/system/update**", (route) => {
    if (
      route.request().method() === "POST" &&
      !route.request().url().endsWith("/check")
    ) {
      submitted.push(route.request().postDataJSON());
      state = {
        ...state,
        activity: { version: "v1.1.0", phase: "queued", updatedAt: now },
      };
      return route.fulfill({ status: 202, json: state });
    }
    return route.fulfill({ json: state });
  });
  await page.goto("/environments/env");
  await page.getByRole("button", { name: /operator/ }).click();
  await page.getByRole("menuitem", { name: "系统更新" }).click();
  const panel = page.getByRole("dialog", { name: "系统更新", exact: true });
  await expect(panel.getByText("v1.0.0", { exact: true })).toBeVisible();
  await expect(
    panel.getByRole("heading", { name: "网络", exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText("改进跨节点连接", { exact: true }),
  ).toBeVisible();
  await panel.getByRole("button", { name: "检查更新" }).click();
  await panel.getByRole("button", { name: "更新到 v1.1.0" }).click();
  await page.getByRole("button", { name: "开始更新", exact: true }).click();
  await expect(panel.getByText("准备更新", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "更新到 v1.1.0", exact: true }),
  ).toHaveCount(0);
  expect(submitted).toEqual([{ version: "v1.1.0" }]);
  state.activity = {
    version: "v1.1.0",
    phase: "updating_nodes",
    updatedAt: now,
    nodeName: "Worker A",
    completedNodes: 1,
    totalNodes: 2,
  };
  await expect(panel.getByText("更新节点", { exact: true })).toBeVisible();
  await expect(
    panel.getByText("Worker A · 1/2", { exact: true }),
  ).toBeVisible();
  state = {
    ...state,
    currentVersion: "v1.1.0",
    latest: { ...state.latest!, version: "v1.2.0" },
    activity: {
      version: "v1.1.0",
      phase: "failed",
      updatedAt: now,
      error: "Worker A 更新失败",
    },
  };
  await panel.getByRole("button", { name: "继续更新 v1.1.0" }).click();
  await page.getByRole("button", { name: "开始更新", exact: true }).click();
  await expect(panel.getByText("准备更新", { exact: true })).toBeVisible();
  expect(submitted).toEqual([{ version: "v1.1.0" }, { version: "v1.1.0" }]);
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("资产资源曲线按对象查询，时间切换和窄屏布局贯通", async ({ page }) => {
  await fixture(page);
  const requests: URL[] = [];
  await page.route("**/api/v1/environments/env/metrics**", (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const end = new Date();
    const start = new Date(
      end.getTime() - Number(url.searchParams.get("range")) * 1000,
    );
    return route.fulfill({
      json: {
        start: start.toISOString(),
        end: end.toISOString(),
        stepSeconds: 10,
        series: [
          "cpu",
          "memory",
          "receive",
          "transmit",
          "disk_read",
          "disk_write",
          "receive_packets",
          "transmit_packets",
          "receive_drops",
          "transmit_drops",
        ].map((metric) => ({
          metric,
          assetId: "windows",
          instanceId: "instance",
          nodeId: "node",
          ...(metric.startsWith("receive") || metric.startsWith("transmit")
            ? { interfaceId: "eth-win" }
            : {}),
          points: [30, 20, 10].map((offset) => ({
            time: new Date(end.getTime() - offset * 1000).toISOString(),
            value: metric.endsWith("drops") ? 0 : 128,
          })),
        })),
      },
    });
  });
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "资源曲线", exact: true }).click();
  await expect(page.getByRole("img", { name: /历史曲线/ })).toHaveCount(4);
  await expect(
    page.getByLabel("网络指标").getByText("B/s", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("table")
      .filter({ has: page.getByText("接口速率", { exact: true }) }),
  ).toContainText("应用网段 · 网卡1");
  expect(requests[0].searchParams.get("assetId")).toBe("windows");
  await page.getByText("1 小时", { exact: true }).click();
  await expect
    .poll(() => requests.at(-1)?.searchParams.get("range"))
    .toBe("3600");
  for (const width of [1366, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "切换夜间主题" }).click();
  await expect(page.getByRole("img", { name: /历史曲线/ })).toHaveCount(4);
  await page.getByRole("button", { name: "返回资产列表", exact: true }).click();
  await expect(page.getByLabel("资源观察")).toHaveCount(0);
  await expect(
    page
      .getByRole("radiogroup", { name: "工作区视图" })
      .getByRole("radio", { name: "资产", exact: true }),
  ).toBeChecked();
});

// API fixtures verify browser interaction. Runtime acceptance uses the real node separately.
async function fixture(
  page: Pick<Page, "route">,
  options: {
    permissions?: string[];
    assetPermissions?: Record<string, string[]>;
    identity?: Identity;
    operation?: Operation;
    status?: string;
    additionalAssets?: string[];
  } = {},
) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const spec = {
    networks: [
      {
        id: "lan",
        name: "应用网段",
        cidr: "10.10.0.0/24",
        gateway: "10.10.0.1",
      },
    ],
    assets: [
      {
        id: "web",
        name: "web-01",
        templateId: "linux",
        resources: { cpu: 2, memoryMiB: 2048, diskGiB: 20 },
        interfaces: [
          {
            id: "eth-web",
            networkId: "lan",
            address: "10.10.0.10",
            mac: "02:00:00:00:00:10",
            primary: true,
          },
        ],
      },
      {
        id: "windows",
        name: "windows-01",
        templateId: "win",
        resources: { cpu: 4, memoryMiB: 4096, diskGiB: 40 },
        interfaces: [
          {
            id: "eth-win",
            networkId: "lan",
            address: "10.10.0.11",
            mac: "02:00:00:00:00:11",
            primary: true,
          },
        ],
      },
    ],
  };
  for (const [index, name] of (options.additionalAssets ?? []).entries()) {
    spec.assets.push({
      ...spec.assets[0],
      id: name,
      name,
      interfaces: [
        {
          ...spec.assets[0].interfaces[0],
          id: `eth-${name}`,
          address: `10.10.0.${20 + index}`,
          mac: `02:00:00:00:00:${20 + index}`,
        },
      ],
    });
  }
  const environment = {
    id: "env",
    projectId: "lab-project",
    name: "混合环境",
    revision: 1,
    status: options.status ?? "running",
    permissions: options.permissions ?? [
      "read",
      "operate",
      "compose",
      "manage",
      "session",
      "file",
      "observe",
      "network",
      "access",
    ],
    assetPermissions: options.assetPermissions,
    spec,
    appliedSpec: spec,
    view: { positions: {} },
    draft: undefined as unknown,
    createdAt: "2026-10-02T08:00:00Z",
    updatedAt: "2026-10-02T08:10:00Z",
  };
  const templates = [
    {
      id: "linux",
      name: "Ubuntu Web",
      kind: "container",
      os: "Linux",
      version: 1,
      source: "docker.io/library/nginx:alpine",
      state: "ready",
      resources: { cpu: 2, memoryMiB: 2048, diskGiB: 20 },
    },
    {
      id: "win",
      name: "Windows Server",
      kind: "vm",
      os: "Windows",
      version: 1,
      source: "https://example.test/windows.qcow2",
      initialization: "cloudbase-init",
      state: "ready",
      resources: { cpu: 4, memoryMiB: 4096, diskGiB: 40 },
      hardware: {
        firmware: "uefi",
        machine: "q35",
        nicModel: "virtio",
        diskBus: "virtio",
      },
    },
  ];
  if (options.identity && !options.identity.administrator)
    for (const template of templates) template.source = "";
  const blueprints = [
    {
      id: "training",
      projectId: "lab-project",
      name: "混合组网模板",
      latestVersionId: "training-v2",
      latestVersion: 2,
      assetCount: 2,
      networkCount: 1,
      createdAt: environment.createdAt,
      updatedAt: environment.updatedAt,
    },
  ];
  const versions = [1, 2].map((version) => ({
    id: `training-v${version}`,
    blueprintId: "training",
    version,
    assetCount: version,
    networkCount: 1,
    createdAt: environment.createdAt,
    spec: { ...spec, assets: spec.assets.slice(0, version) },
    view: { positions: {} },
    sourceEnvironmentId: "env",
    sourceRevision: 1,
  }));
  let createdEnvironment: typeof environment | undefined;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const body = request.postDataJSON();
    calls.push({ method: request.method(), path, body });
    if (path.endsWith("/events"))
      return route.fulfill({
        contentType: "text/event-stream",
        body: ": connected\n\n",
      });
    let response: unknown;
    let status = 200;
    if (path === "/identity")
      response = options.identity ?? {
        id: "user",
        name: "operator",
        administrator: true,
      };
    else if (path === "/environments" && request.method() === "POST") {
      const version = versions.find(
        (item) => item.id === body.blueprintVersionId,
      );
      createdEnvironment = {
        ...environment,
        id: "env-created",
        projectId: body.projectId ?? "default",
        name: body.name,
        status: body.run ? "deploying" : "draft",
        spec: version?.spec ?? body.spec,
        appliedSpec: version?.spec ?? body.spec,
      };
      response = createdEnvironment;
      status = 201;
    } else if (path === "/environments/summary") {
      const items = [
        environment,
        ...(createdEnvironment ? [createdEnvironment] : []),
      ];
      response = {
        total: items.length,
        statuses: items.reduce<Record<string, number>>((counts, item) => {
          counts[item.status] = (counts[item.status] ?? 0) + 1;
          return counts;
        }, {}),
      };
    } else if (path === "/environments")
      response = [
        environment,
        ...(createdEnvironment ? [createdEnvironment] : []),
      ].map(({ spec, appliedSpec, view, draft, ...item }) => ({
        ...item,
        assetCount: (appliedSpec ?? spec).assets.length,
        networkCount: (appliedSpec ?? spec).networks.length,
      }));
    else if (path === "/environments/env") response = environment;
    else if (path === "/environments/env-created")
      response = createdEnvironment;
    else if (path === "/environments/env-created/state")
      response = {
        id: "env-created",
        revision: 1,
        status: createdEnvironment!.status,
        assets: [],
        updatedAt: environment.updatedAt,
      };
    else if (path === "/environments/env/state")
      response = {
        id: "env",
        status: environment.status,
        revision: 1,
        operation: options.operation,
        assets: spec.assets.map((asset) => ({
          assetId: asset.id,
          instanceId: asset.id,
          nodeId: "node",
          state: environment.status,
          observedAt: environment.updatedAt,
        })),
        updatedAt: environment.updatedAt,
      };
    else if (path === "/environments/env/security")
      response = {
        alerts: [],
        counts: { high: 0, medium: 0, low: 0 },
        sensors: [],
        start: new Date().toISOString(),
        end: new Date().toISOString(),
      };
    else if (path.endsWith("/services")) response = [];
    else if (path === "/templates") response = templates;
    else if (path === "/blueprints") response = blueprints;
    else if (path.startsWith("/blueprint-versions/"))
      response = versions.find((item) => item.id === path.split("/").at(-1));
    else if (path === "/environments/env/blueprints") {
      const blueprint = {
        ...blueprints[0],
        id: "saved",
        name: body.name,
        latestVersionId: "saved-v1",
        latestVersion: 1,
        assetCount: body.spec.assets.length,
        networkCount: body.spec.networks.length,
      };
      blueprints.push(blueprint);
      response = blueprint;
      status = 201;
    } else if (path === "/nodes")
      response = [
        {
          id: "node",
          name: "计算节点",
          endpoint: "https://node.test:9443",
          capacity: { cpu: 16, memoryMiB: 32768, diskGiB: 500 },
          reserved: { cpu: 6, memoryMiB: 6144, diskGiB: 60 },
          capabilities: ["container", "vm"],
          slots: 4,
          observedAt: environment.updatedAt,
          state: "ready",
        },
      ];
    else if (path === "/nodes/node/interfaces")
      response = [
        {
          name: "eth0",
          kind: "ethernet",
          mac: "02:00:00:00:00:01",
          mtu: 1500,
          addresses: ["192.0.2.10/24"],
          available: false,
        },
        {
          name: "br-lan",
          kind: "linux-bridge",
          mac: "02:00:00:00:00:02",
          mtu: 1500,
          addresses: ["192.0.2.254/24"],
          available: true,
        },
      ];
    else if (path.endsWith("/retry")) {
      options.operation = {
        ...options.operation!,
        state: "queued",
        retryable: false,
      };
      response = options.operation;
      status = 202;
    } else if (path === "/operations")
      response = options.operation ? [options.operation] : [];
    else if (path === "/environments/env/actions") {
      response = {
        id: "environment-action",
        environmentId: "env",
        kind: body.action,
        state: "queued",
        phase: "queued",
        completed: 0,
        total: 2,
        retryable: false,
        createdAt: environment.updatedAt,
        updatedAt: environment.updatedAt,
      };
      status = 202;
    } else if (
      path.startsWith("/environments/env/assets/") &&
      path.endsWith("/actions")
    ) {
      status = 202;
      response = {
        id: "asset-action",
        environmentId: "env",
        kind: body.action,
        state: "queued",
        phase: "queued",
        completed: 0,
        total: 1,
        retryable: false,
        createdAt: environment.updatedAt,
        updatedAt: environment.updatedAt,
      };
    } else if (path.endsWith("/view")) {
      environment.view = body;
      status = 204;
    } else if (path.endsWith("/draft")) {
      environment.draft = request.method() === "DELETE" ? undefined : body;
      status = 204;
    } else if (path.endsWith("/changes") && !body.apply)
      response = {
        revision: 1,
        changes: [
          {
            id: "windows",
            name: "windows-01",
            kind: "asset",
            effect: "remove",
            requiresStop: true,
            dataEffect: "删除系统盘",
          },
        ],
      };
    else if (path.endsWith("/changes") && body.apply) {
      status = 202;
      response = {
        id: "task",
        environmentId: "env",
        kind: "changes",
        state: "queued",
        phase: "queued",
        completed: 0,
        total: 1,
        createdAt: environment.updatedAt,
        updatedAt: environment.updatedAt,
      };
    } else {
      status = 404;
      response = { status, title: "Not found", detail: path };
    }
    await route.fulfill({
      status,
      contentType: "application/json",
      body: status === 204 ? undefined : JSON.stringify(response),
    });
  });
  return calls;
}

test("设计迁移：手动选择不移画布，定位器和属性栏保持稳定", async ({ page }) => {
  const calls = await fixture(page);
  await page.goto("/environments/env");
  const viewport = page.locator(".react-flow__viewport").first();
  const web = page.locator('.react-flow__node[data-id="web"]');
  const windows = page.locator('.react-flow__node[data-id="windows"]');
  await expect(web).toBeVisible();
  // Initial fit is the only automatic viewport change.
  await expect.poll(() => viewport.getAttribute("style")).toMatch(/transform:/);
  await page.getByRole("button", { name: "定位对象", exact: true }).click();
  await expect(page.getByRole("option")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const before = await viewport.getAttribute("style");
  const tabs = page.getByRole("radiogroup", { name: "工作区视图" });
  const toolbarBefore = await tabs.boundingBox();
  await web.click();
  const inspector = page.getByRole("complementary", { name: "对象详情" });
  await expect(inspector).toContainText("web-01");
  const primaryButton = inspector.getByRole("button", {
    name: "终端",
    exact: true,
  });
  const connectionMenu = inspector.getByRole("button", {
    name: "连接方式",
    exact: true,
  });
  await expect(primaryButton).toHaveCSS("background-color", "rgb(23, 92, 211)");
  await expect(connectionMenu).toHaveCSS(
    "background-color",
    "rgb(23, 92, 211)",
  );
  await expect(viewport).toHaveAttribute("style", before!);
  await windows.click();
  await expect(inspector).toContainText("windows-01");
  await expect(viewport).toHaveAttribute("style", before!);
  expect((await tabs.boundingBox())?.x).toBe(toolbarBefore?.x);
  await page.getByRole("button", { name: "关闭对象详情" }).click();
  await expect(inspector).toHaveCount(0);
  await expect(viewport).toHaveAttribute("style", before!);
  await page.keyboard.press("Control+k");
  await page.getByRole("textbox", { name: "搜索拓扑对象" }).fill("10.10.0.11");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(inspector).toContainText("windows-01");
  await expect(viewport).not.toHaveAttribute("style", before!);
  await tabs.getByText("资产", { exact: true }).click();
  await expect(page.getByRole("button", { name: "定位对象" })).toHaveCount(0);
  const typeSwitch = page.getByRole("radiogroup", { name: "对象类型" });
  const switchWidth = (await typeSwitch.boundingBox())!.width;
  await page.getByRole("button", { name: "关闭对象详情" }).click();
  await expect(inspector).toHaveCount(0);
  expect((await typeSwitch.boundingBox())!.width).toBe(switchWidth);
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("设计迁移：独立控制台沿用会话权限且不占用工作台", async ({
  page,
  context,
}) => {
  await fixture(context, {
    permissions: [],
    assetPermissions: { windows: ["read", "session"] },
    identity: { id: "scoped", name: "scoped", administrator: false },
  });
  const connections: string[] = [];
  await context.routeWebSocket(/\/console\?kind=serial$/, (socket) => {
    connections.push(socket.url());
    socket.close();
  });
  await page.goto("/environments/env");
  await page.locator('.react-flow__node[data-id="windows"]').click();
  await page.getByRole("button", { name: "连接方式", exact: true }).click();
  const popupPromise = context.waitForEvent("page");
  await page.getByRole("menuitem", { name: "串口控制台", exact: true }).click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(
    /\/environments\/env\/console\/windows\/serial$/,
  );
  await expect(popup.getByRole("region", { name: "资产连接" })).toBeVisible();
  await expect.poll(() => connections.length).toBeGreaterThan(0);
  await expect(page.getByRole("region", { name: "资产连接" })).toHaveCount(0);
  await popup.goto("/environments/env/console/web/terminal");
  await expect(popup.getByText("无法访问该资产的控制台")).toBeVisible();
  await popup.close();
});

test("设计迁移：保留固化模板，桌面和日夜布局不溢出", async ({ page }) => {
  await fixture(page, { status: "stopped" });
  await page.goto("/environments/env");
  await page.locator('.react-flow__node[data-id="windows"]').click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "固化模板" })).toBeEnabled();
  await page.keyboard.press("Escape");
  for (const theme of ["light", "dark"]) {
    if (theme === "dark")
      await page.getByRole("button", { name: "切换夜间主题" }).click();
    for (const width of [1366, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`workspace-${theme}-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
    }
  }
});

test("恢复点：只读查看、捕获、恢复与删除请求、真实错误呈现", async ({
  page,
}) => {
  const options = { permissions: ["read"] };
  await fixture(page, options);
  let created = false,
    rejectCapture = true,
    restored = false;
  const point = {
    id: "point",
    environmentId: "env",
    name: "调整前",
    revision: 1,
    state: "ready",
    assetCount: 2,
    memoryAssetCount: 1,
    consistency: "crash",
    sizeBytes: 64 * 2 ** 20,
    createdAt: "2026-10-03T08:00:00Z",
  };
  await page.route(
    "**/api/v1/environments/env/recovery-points**",
    async (route) => {
      const request = route.request();
      let status = 200,
        response: unknown = created ? [point] : [];
      if (request.url().endsWith("/restore")) {
        expect(request.postDataJSON()).toEqual({ expectedRevision: 1 });
        restored = true;
        status = 202;
        response = { id: "restore" };
      } else if (request.method() === "POST") {
        expect(request.postDataJSON()).toEqual({
          name: "调整前",
          expectedRevision: 1,
          includeMemory: true,
        });
        if (rejectCapture) {
          status = 409;
          response = { detail: "请等待当前任务完成" };
        } else {
          status = 201;
          created = true;
          response = point;
        }
      } else if (request.method() === "DELETE") {
        expect(new URL(request.url()).pathname).toBe(
          "/api/v1/environments/env/recovery-points/point",
        );
        status = 202;
        created = false;
        response = { id: "delete" };
      }
      await route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(response),
      });
    },
  );
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "环境操作" }).click();
  await page.getByRole("menuitem", { name: "恢复点", exact: true }).click();
  await expect(page.getByText("暂无恢复点", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "创建恢复点" })).toHaveCount(0);
  options.permissions.push("manage");
  await page.reload();
  await page.getByRole("button", { name: "环境操作" }).click();
  await page.getByRole("menuitem", { name: "恢复点", exact: true }).click();
  await page.getByRole("button", { name: "创建恢复点", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "创建恢复点" });
  await dialog.getByRole("textbox", { name: "名称" }).fill("调整前");
  await dialog.getByRole("checkbox", { name: "保存虚拟机内存" }).check();
  await dialog.getByRole("button", { name: "开始捕获" }).click();
  await expect(dialog.getByText("请等待当前任务完成")).toBeVisible();
  rejectCapture = false;
  await dialog.getByRole("button", { name: "开始捕获" }).click();
  await expect(page.getByRole("heading", { name: "调整前" })).toBeVisible();
  await expect(page.getByText("含 1 台虚拟机内存")).toBeVisible();
  await expect(page.getByText("崩溃一致", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "调整前操作" }).click();
  await page.getByRole("menuitem", { name: "恢复", exact: true }).click();
  const restore = page.getByRole("dialog", { name: "恢复环境", exact: true });
  await expect(restore).toContainText("当前资产配置与数据将被替换");
  await restore.getByRole("button", { name: "恢复", exact: true }).click();
  await expect(restore).toHaveCount(0);
  expect(restored).toBe(true);
  await page.getByRole("button", { name: "调整前操作" }).click();
  await page.getByRole("menuitem", { name: "删除", exact: true }).click();
  await page
    .getByRole("dialog", { name: "删除恢复点" })
    .getByRole("button", { name: "删除", exact: true })
    .click();
  await expect(page.getByText("暂无恢复点", { exact: true })).toBeVisible();
});

test("恢复点克隆通过创建接口打开独立环境", async ({ page }) => {
  await fixture(page, {
    identity: {
      id: "administrator",
      name: "admin",
      administrator: true,
      grants: [],
    },
  });
  await page.route("**/api/v1/environments/env/recovery-points**", (route) =>
    route.fulfill({
      json: [
        {
          id: "point",
          environmentId: "env",
          name: "完整环境",
          revision: 1,
          state: "ready",
          assetCount: 2,
          sizeBytes: 64 * 2 ** 20,
          createdAt: "2026-10-03T08:00:00Z",
        },
      ],
    }),
  );
  let submitted: unknown;
  await page.route("**/api/v1/environments", (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { id: "clone" } });
  });
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "环境操作" }).click();
  await page.getByRole("menuitem", { name: "恢复点", exact: true }).click();
  await page.getByRole("button", { name: "完整环境操作" }).click();
  await page.getByRole("menuitem", { name: "克隆为新环境" }).click();
  const dialog = page.getByRole("dialog", {
    name: "克隆为新环境",
    exact: true,
  });
  await expect(
    dialog.getByRole("checkbox", { name: "创建后启动" }),
  ).not.toBeChecked();
  await dialog.getByRole("textbox", { name: "环境名称" }).fill("环境副本");
  await dialog.getByRole("checkbox", { name: "创建后启动" }).check();
  await dialog.getByRole("button", { name: "创建环境", exact: true }).click();
  await expect(page).toHaveURL(/\/environments\/clone$/);
  expect(submitted).toEqual({
    name: "环境副本",
    projectId: "lab-project",
    recoveryPointId: "point",
    run: true,
  });
});

test("备份复用恢复工作区，提交、恢复和克隆请求贯通", async ({ page }) => {
  await fixture(page, {
    identity: {
      id: "administrator",
      name: "admin",
      administrator: true,
      grants: [],
    },
  });
  const point = {
    id: "point",
    environmentId: "env",
    name: "调整前",
    revision: 1,
    state: "ready",
    assetCount: 2,
    sizeBytes: 1024,
    createdAt: "2026-10-03T08:00:00Z",
  };
  const backup = {
    id: "backup",
    environmentId: "env",
    repositoryId: "repository",
    name: "独立备份",
    state: "ready",
    sizeBytes: 1024,
    createdAt: point.createdAt,
  };
  let saved = false,
    restored = false,
    cloned: unknown;
  await page.route("**/api/v1/environments/env/recovery-points**", (route) =>
    route.fulfill({ json: [point] }),
  );
  await page.route("**/api/v1/backup-repositories", (route) =>
    route.fulfill({
      json: [
        { id: "repository", name: "存储仓库", nodeId: "node", state: "ready" },
      ],
    }),
  );
  await page.route("**/api/v1/environments/env/backups**", async (route) => {
    const request = route.request();
    if (request.url().endsWith("/restore")) {
      expect(request.postDataJSON()).toEqual({ expectedRevision: 1 });
      restored = true;
      await route.fulfill({ status: 202, json: { id: "restore" } });
    } else if (request.method() === "POST") {
      expect(request.postDataJSON()).toEqual({
        name: "独立备份",
        repositoryId: "repository",
        recoveryPointId: "point",
      });
      saved = true;
      await route.fulfill({ status: 201, json: backup });
    } else await route.fulfill({ json: saved ? [backup] : [] });
  });
  await page.route("**/api/v1/environments", (route) => {
    cloned = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { id: "clone" } });
  });
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "环境操作" }).click();
  await page.getByRole("menuitem", { name: "恢复点", exact: true }).click();
  await page.getByRole("button", { name: "调整前操作" }).click();
  await page.getByRole("menuitem", { name: "保存为备份" }).click();
  const save = page.getByRole("dialog", { name: "保存为备份", exact: true });
  await save.getByRole("textbox", { name: "名称" }).fill("独立备份");
  await save.getByRole("textbox", { name: "备份仓库" }).click();
  await page.getByRole("option", { name: "存储仓库", exact: true }).click();
  await save.getByRole("button", { name: "备份", exact: true }).click();
  await expect(page.getByRole("heading", { name: "独立备份" })).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "独立备份操作" }).click();
  await page.getByRole("menuitem", { name: "恢复", exact: true }).click();
  await page
    .getByRole("dialog", { name: "恢复环境" })
    .getByRole("button", { name: "恢复", exact: true })
    .click();
  await expect.poll(() => restored).toBe(true);
  await page.getByRole("button", { name: "独立备份操作" }).click();
  await page.getByRole("menuitem", { name: "克隆为新环境" }).click();
  const clone = page.getByRole("dialog", { name: "克隆为新环境", exact: true });
  await clone.getByRole("textbox", { name: "环境名称" }).fill("备份副本");
  await clone.getByRole("button", { name: "创建环境", exact: true }).click();
  await expect(page).toHaveURL(/\/environments\/clone$/);
  expect(cloned).toEqual({
    name: "备份副本",
    projectId: "lab-project",
    backupId: "backup",
    run: false,
  });
});

test("draft persists across exit; applying removal uses preview revision", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "移除资产", exact: true }).click();
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "继续调整", exact: true }),
  ).toBeVisible();
  expect(
    calls.find((call) => call.path.endsWith("/draft"))?.body,
  ).toMatchObject({ baseRevision: 1, spec: { assets: [{ id: "web" }] } });
  await page.getByRole("button", { name: "继续调整", exact: true }).click();
  await page.getByRole("button", { name: "预览变更", exact: true }).click();
  await expect(page.getByText("需要停机")).toBeVisible();
  await page.getByRole("button", { name: "应用变更", exact: true }).click();
  expect(
    calls
      .filter((call) => call.path.endsWith("/changes"))
      .map((call) => call.body),
  ).toEqual([
    expect.objectContaining({ apply: false, expectedRevision: 1 }),
    expect.objectContaining({ apply: true, expectedRevision: 1 }),
  ]);
});

test("container image volumes are visible and adjustable before saving", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.route("**/api/v1/templates?**", (route) =>
    route.fulfill({
      json: [
        {
          id: "volume-image",
          name: "Volume image",
          kind: "container",
          os: "Linux",
          version: 1,
          state: "ready",
          source: "oci-archive",
          imageVolumes: ["/data"],
          resources: { cpu: 1, memoryMiB: 128, diskGiB: 2 },
        },
      ],
    }),
  );
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await page.getByRole("menuitem", { name: "资产", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("textbox", { name: "资产模板", exact: true }).click();
  await page
    .getByRole("option", { name: "Volume image · 容器", exact: true })
    .click();
  await expect(
    drawer.getByRole("textbox", { name: "镜像挂载目录", exact: true }),
  ).toHaveValue("/data");
  await expect(
    drawer.getByRole("textbox", { name: "镜像挂载目录", exact: true }),
  ).toHaveAttribute("readonly", "");
  await expect(
    drawer.getByRole("button", { name: "移除数据卷 1", exact: true }),
  ).toHaveCount(0);
  await drawer.getByLabel("容量 · GiB", { exact: true }).fill("3");
  await drawer.getByRole("button", { name: "添加到环境", exact: true }).click();
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  expect(
    calls.find((call) => call.path.endsWith("/draft"))?.body,
  ).toMatchObject({
    spec: {
      assets: expect.arrayContaining([
        expect.objectContaining({
          templateId: "volume-image",
          volumes: [{ id: "image-volume-0", mountPath: "/data", sizeGiB: 3 }],
        }),
      ]),
    },
  });
});

test("asset creation carries template resources and optional guest configuration", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await page.getByRole("menuitem", { name: "资产", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await expect(
    drawer.getByRole("button", { name: "来宾设置", exact: true }),
  ).toHaveCount(0);
  await drawer.getByRole("textbox", { name: "资产模板", exact: true }).click();
  await page
    .getByRole("option", { name: "Windows Server · 虚拟机", exact: true })
    .click();
  await expect(drawer.getByLabel("CPU · 核", { exact: true })).toHaveValue("4");
  await expect(drawer.getByLabel("内存 · GiB", { exact: true })).toHaveValue(
    "4",
  );
  await drawer.getByRole("button", { name: "来宾设置", exact: true }).click();
  await drawer
    .getByRole("textbox", { name: "主机名", exact: true })
    .fill("windows-new");
  await drawer
    .getByRole("textbox", { name: "登录用户", exact: true })
    .fill("operator");
  await drawer
    .getByRole("textbox", { name: "SSH 公钥", exact: true })
    .fill("ssh-ed25519 fixture-public-key");
  await drawer.getByRole("button", { name: "添加到环境", exact: true }).click();
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect
    .poll(() => calls.some((call) => call.path.endsWith("/draft")))
    .toBe(true);
  const draft = calls.find((call) => call.path.endsWith("/draft"))?.body as {
    spec: { assets: Record<string, unknown>[] };
  };
  expect(
    draft.spec.assets.find((asset) => asset.name === "Windows Server-2"),
  ).toMatchObject({
    resources: { cpu: 4, memoryMiB: 4096, diskGiB: 40 },
    guest: {
      hostname: "windows-new",
      username: "operator",
      sshAuthorizedKeys: ["ssh-ed25519 fixture-public-key"],
    },
  });
});

test("automatic topology cannot be repositioned and performs no view write", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.goto("/environments/env");
  const node = page.locator('.react-flow__node[data-id="web"]');
  await expect(node).toBeVisible();
  const position = await node.getAttribute("style");
  const bounds = (await node.boundingBox())!;
  await page.mouse.move(bounds.x + 35, bounds.y + 35);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 80, bounds.y + 55, { steps: 8 });
  await page.mouse.up();
  expect(await node.getAttribute("style")).toBe(position);
  expect(
    calls
      .filter((call) => ["PUT", "POST", "DELETE"].includes(call.method))
      .map((call) => call.path),
  ).toEqual([]);
});

test("工作台直达视图可刷新，切换视图不修改环境", async ({ page }) => {
  const calls = await fixture(page);
  await page.goto("/environments/env?view=assets");
  await expect(
    page
      .getByRole("radiogroup", { name: "工作区视图" })
      .getByRole("radio", { name: "资产", exact: true }),
  ).toBeChecked();
  await page.reload();
  await expect(page.getByRole("table", { name: "运行资产" })).toBeVisible();
  await page
    .getByRole("radio", { name: "拓扑", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await expect(page).toHaveURL(/\/environments\/env$/);
  const asset = page.locator(".react-flow__node-asset").first();
  await expect(asset).toBeVisible();
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("working area fits supported widths and both themes", async ({ page }) => {
  test.setTimeout(60_000);
  await fixture(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(
      (scheme) => localStorage.setItem("mantine-color-scheme-value", scheme),
      theme,
    );
    for (const width of [1366, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/environments/env");
      await expect(
        page.getByRole("heading", { name: "混合环境" }),
      ).toBeVisible();
      await page
        .getByRole("radio", { name: "资产", exact: true })
        .locator("..")
        .locator("label")
        .click();
      await page
        .getByRole("button", { name: "windows-01", exact: true })
        .click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
  await expect(page.locator("html")).toHaveAttribute(
    "data-mantine-color-scheme",
    "dark",
  );
});

test("saving an edited environment saves the current content as a template without applying the draft", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "移除资产", exact: true }).click();
  await page.getByRole("button", { name: "草稿操作", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "保存为环境模板", exact: true })
    .click();
  await page.getByRole("textbox", { name: "模板名称" }).fill("Web 环境模板");
  await page.getByRole("button", { name: "保存模板", exact: true }).click();
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "完成", exact: true }).click();
  await expect(page.getByText("调整中", { exact: true })).toBeVisible();
  const writes = calls.filter((call) => call.method === "POST");
  expect(writes).toEqual([
    {
      method: "POST",
      path: "/environments/env/blueprints",
      body: expect.objectContaining({
        name: "Web 环境模板",
        expectedRevision: 1,
        spec: expect.objectContaining({
          assets: [expect.objectContaining({ id: "web" })],
        }),
      }),
    },
  ]);
});

test("template details create and run the current template", async ({
  page,
}) => {
  const calls = await fixture(page);
  const attempts: unknown[] = [];
  await page.route("**/api/v1/environments*", async (route) => {
    if (route.request().method() === "POST") {
      attempts.push(route.request().postDataJSON());
      if (attempts.length === 1) {
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({ detail: "连接中断，请重试" }),
        });
        return;
      }
    }
    await route.fallback();
  });
  await page.goto("/templates?tab=environments");
  await page.getByRole("button", { name: "混合组网模板", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "版本", exact: true }),
  ).toHaveCount(0);
  const details = page.getByRole("dialog", {
    name: "混合组网模板",
    exact: true,
  });
  await expect(details).toContainText("web-01");
  await expect(details).toContainText("windows-01");
  for (const width of [1366]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "创建环境", exact: true }).click();
  await page.getByRole("textbox", { name: "环境名称" }).fill("独立 Web 环境");
  await page.getByRole("button", { name: "创建并运行", exact: true }).click();
  await expect(
    page.getByText("连接中断，请重试", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "创建并运行", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "独立 Web 环境", exact: true }),
  ).toBeVisible();
  const create = calls.find(
    (call) => call.path === "/environments" && call.method === "POST",
  );
  expect(create?.body).toEqual({
    name: "独立 Web 环境",
    projectId: "lab-project",
    blueprintVersionId: "training-v2",
    run: true,
    clientRequestId: expect.any(String),
  });
  expect(attempts).toEqual([create?.body, create?.body]);
  expect(
    calls.some((call) => call.path === "/blueprint-versions/training-v2"),
  ).toBe(true);
  expect(calls.some((call) => call.path.endsWith("/actions"))).toBe(false);
});

test("the shared creation dialog also creates an empty environment", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.goto("/environments");
  await page.getByRole("button", { name: "新建环境", exact: true }).click();
  await page.getByRole("textbox", { name: "环境名称" }).fill("空白实验环境");
  await page.getByRole("button", { name: "创建环境", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "空白实验环境", exact: true }),
  ).toBeVisible();
  expect(calls.find((call) => call.method === "POST")?.body).toEqual({
    name: "空白实验环境",
    clientRequestId: expect.any(String),
    spec: { assets: [], networks: [] },
  });
});

test("the environment list selects a template without starting it", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/environments");
  await page.getByRole("button", { name: "新建环境", exact: true }).click();
  await page.getByRole("textbox", { name: "环境模板", exact: true }).click();
  await page.getByRole("option", { name: "混合组网模板", exact: true }).click();
  await page.getByLabel("创建后运行", { exact: true }).uncheck();
  await page.getByRole("textbox", { name: "环境名称" }).fill("待运行模板环境");
  await page.getByRole("button", { name: "创建环境", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "待运行模板环境", exact: true }),
  ).toBeVisible();
  expect(calls.find((call) => call.method === "POST")?.body).toEqual({
    name: "待运行模板环境",
    projectId: "lab-project",
    clientRequestId: expect.any(String),
    blueprintVersionId: "training-v2",
    run: false,
  });
});

test("asset rebuild requires scoped manage and confirms its system disk effect", async ({
  page,
}) => {
  const calls = await fixture(page, {
    permissions: ["read", "operate"],
    assetPermissions: { windows: ["manage"] },
  });
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: "重建资产", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "重建资产", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "重建 windows-01" });
  await expect(dialog).toContainText("系统盘上的改动将清除");
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  expect(calls.some((call) => call.path.endsWith("/actions"))).toBe(false);
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "重建资产", exact: true }).click();
  await dialog.getByRole("button", { name: "重建资产", exact: true }).click();
  await expect
    .poll(() => calls.filter((call) => call.path.endsWith("/actions")))
    .toEqual([
      {
        method: "POST",
        path: "/environments/env/assets/windows/actions",
        body: {
          action: "rebuild",
          resetVolumes: false,
          expectedRevision: 1,
          clientRequestId: expect.any(String),
        },
      },
    ]);
});

for (const retryable of [true, false]) {
  test(`failed task retry follows server eligibility ${retryable}`, async ({
    page,
  }) => {
    const calls = await fixture(page, {
      operation: {
        id: "failed-task",
        environmentId: "env",
        kind: "change",
        state: "failed",
        phase: "prepare",
        completed: 0,
        total: 1,
        retryable,
        error: "节点连接中断",
        createdAt: "2026-10-02T08:00:00Z",
        updatedAt: "2026-10-02T08:10:00Z",
      },
    });
    await page.goto("/environments/env");
    await expect(
      page.getByRole("button", { name: "运行任务", exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "运行任务", exact: true }).click();
    const retry = page.getByRole("button", { name: "重试", exact: true });
    if (!retryable) {
      await expect(retry).toHaveCount(0);
      return;
    }
    await retry.click();
    await expect
      .poll(() => calls.filter((call) => call.path.endsWith("/retry")))
      .toEqual([
        { method: "POST", path: "/operations/failed-task/retry", body: null },
      ]);
    await expect(retry).toHaveCount(0);
  });
}

for (const [projectId, permission, canCreate] of [
  ["lab-project", "read", false],
  ["other-project", "compose", false],
  ["lab-project", "compose", true],
] as const) {
  test(`blueprint creation follows project compose ${projectId} ${permission}`, async ({
    page,
  }) => {
    await fixture(page, {
      identity: {
        id: "user",
        name: "operator",
        administrator: false,
        grants: [
          {
            scopeKind: "project",
            scopeId: projectId,
            permissions: [permission],
          },
        ],
      },
    });
    await page.goto("/templates?tab=environments");
    await page
      .getByRole("button", { name: "混合组网模板", exact: true })
      .click();
    const drawer = page.getByRole("dialog", { name: "混合组网模板" });
    await expect(drawer).toContainText("2 个资产");
    await expect(
      drawer.getByRole("button", { name: "创建环境", exact: true }),
    ).toHaveCount(canCreate ? 1 : 0);
  });
}

test("suspended environment and asset both offer a normal stop", async ({
  page,
}) => {
  const calls = await fixture(page, { status: "suspended" });
  await page.goto("/environments/env");
  await expect(
    page.getByRole("button", { name: "继续运行", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "环境操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "停止环境", exact: true }).click();
  await expect
    .poll(() =>
      calls.filter((call) => call.path === "/environments/env/actions"),
    )
    .toEqual([
      {
        method: "POST",
        path: "/environments/env/actions",
        body: {
          action: "stop",
          resetVolumes: false,
          expectedRevision: 1,
          clientRequestId: expect.any(String),
        },
      },
    ]);
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: "继续运行", exact: true }),
  ).toBeEnabled();
  await page.getByRole("menuitem", { name: "关机", exact: true }).click();
  await expect
    .poll(
      () =>
        calls.find(
          (call) => call.path === "/environments/env/assets/windows/actions",
        )?.body,
    )
    .toEqual({
      action: "stop",
      resetVolumes: false,
      expectedRevision: 1,
      clientRequestId: expect.any(String),
    });
});

test("HTTP 浏览器缺少 randomUUID 时仍能启动资产", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, "randomUUID", { value: undefined });
  });
  const calls = await fixture(page, { status: "stopped" });
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "启动", exact: true }).click();
  await expect
    .poll(
      () =>
        calls.find(
          (call) => call.path === "/environments/env/assets/windows/actions",
        )?.body,
    )
    .toMatchObject({
      action: "start",
      clientRequestId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
    });
});

test("stopped assets cannot pause", async ({ page }) => {
  await fixture(page, { status: "stopped" });
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: "暂停", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("menuitem", { name: "启动", exact: true }),
  ).toBeEnabled();
});

test("asset-scoped session opens its console without environment management", async ({
  page,
  context,
}) => {
  await fixture(context, {
    permissions: [],
    assetPermissions: { windows: ["read", "session"] },
    identity: { id: "scoped", name: "scoped", administrator: false },
  });
  const connections: string[] = [];
  await context.routeWebSocket(
    /\/api\/v1\/environments\/env\/assets\/windows\/console\?kind=vnc$/,
    (socket) => {
      connections.push(socket.url());
      socket.close({ code: 1000, reason: "fixture completed" });
    },
  );
  await page.goto("/environments/env");
  await expect(
    page.getByRole("button", { name: "共享环境", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "环境操作", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "终端", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByText("模板与硬件", { exact: true }).click();
  await expect(
    page.getByRole("complementary", { name: "对象详情" }),
  ).toContainText("UEFI");
  const opened = context.waitForEvent("page");
  await page.getByRole("button", { name: "控制台", exact: true }).click();
  const consolePage = await opened;
  await expect
    .poll(() => [...new Set(connections)])
    .toEqual([
      `${new URL(page.url()).origin.replace(/^http/, "ws")}/api/v1/environments/env/assets/windows/console?kind=vnc`,
    ]);
  await consolePage.close();
});

test("ordinary asset editing retains VM specifications while source is hidden", async ({
  page,
}) => {
  const calls = await fixture(page, {
    permissions: ["read", "compose"],
    identity: { id: "composer", name: "composer", administrator: false },
  });
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "windows-01", exact: true }).click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑资产" });
  await expect(
    editor.getByRole("textbox", { name: "资产模板", exact: true }),
  ).toHaveValue("Windows Server · 虚拟机");
  await expect(editor.getByLabel("CPU · 核", { exact: true })).toHaveValue("4");
  await editor.getByRole("button", { name: "来宾设置", exact: true }).click();
  await editor
    .getByRole("textbox", { name: "主机名", exact: true })
    .fill("desktop-01");
  await editor.getByRole("button", { name: "更新资产", exact: true }).click();
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect
    .poll(() => calls.find((call) => call.path.endsWith("/draft"))?.body)
    .toMatchObject({
      spec: {
        assets: [
          { id: "web" },
          {
            id: "windows",
            templateId: "win",
            resources: { cpu: 4, memoryMiB: 4096, diskGiB: 40 },
            guest: { hostname: "desktop-01" },
          },
        ],
      },
    });
});

test("container logs distinguish stderr and switch the requested stream", async ({
  page,
}) => {
  await fixture(page);
  const queries: string[] = [];
  await page.route(
    "**/api/v1/environments/env/assets/web/logs?**",
    async (route) => {
      const stream = new URL(route.request().url()).searchParams.get("stream")!;
      queries.push(stream);
      const chunks = [
        { stream: "stdout", data: "request complete\n" },
        { stream: "stderr", data: "worker failed\n" },
      ].filter((chunk) => stream === "all" || chunk.stream === stream);
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: chunks
          .map((chunk) => `event: output\ndata: ${JSON.stringify(chunk)}\n\n`)
          .join(""),
      });
    },
  );
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await page.getByRole("button", { name: "对象操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "进程日志", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "web-01 · 进程日志" });
  await expect(drawer.getByLabel("容器日志")).toContainText("request complete");
  await expect(drawer.getByLabel("容器日志")).toContainText("worker failed");
  await drawer.getByText("错误", { exact: true }).click();
  await expect.poll(() => [...new Set(queries)]).toEqual(["all", "stderr"]);
  await expect(drawer.getByLabel("容器日志")).not.toContainText(
    "request complete",
  );
  await expect(drawer.getByLabel("容器日志")).toContainText("worker failed");
});

test("container restart policy is edited with the ordinary asset draft", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑资产" });
  await editor
    .getByRole("textbox", { name: "进程退出后", exact: true })
    .click();
  await page
    .getByRole("option", { name: "异常退出时重启", exact: true })
    .click();
  await editor.getByRole("button", { name: "更新资产", exact: true }).click();
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect
    .poll(() => calls.find((call) => call.path.endsWith("/draft"))?.body)
    .toMatchObject({
      spec: {
        assets: [{ id: "web", restartPolicy: "on-failure" }, { id: "windows" }],
      },
    });
});

test("service endpoints follow the selected asset and acceptance does not imply an applied mapping", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/api/v1/environments/env/services", (route) =>
    route.fulfill({
      json: [
        {
          id: "http-entry",
          assetId: "web",
          interfaceId: "eth-web",
          protocol: "tcp",
          targetPort: 80,
          address: "192.0.2.10",
          port: 32000,
          updatedAt: "2026-10-02T08:10:00Z",
        },
      ],
    }),
  );
  const submitted: unknown[] = [];
  await page.route(
    "**/api/v1/environments/env/assets/web/services",
    (route) => {
      submitted.push(route.request().postDataJSON());
      return route.fulfill({
        status: 202,
        json: {
          id: "service-op",
          kind: "change",
          state: "queued",
          phase: "queued",
          completed: 0,
          total: 1,
        },
      });
    },
  );
  const revoked: URL[] = [];
  await page.route(
    "**/api/v1/environments/env/services/http-entry?**",
    (route) => {
      revoked.push(new URL(route.request().url()));
      expect(route.request().method()).toBe("DELETE");
      return route.fulfill({
        status: 202,
        json: {
          id: "revoke-op",
          kind: "change",
          state: "queued",
          phase: "queued",
          completed: 0,
          total: 1,
        },
      });
    },
  );
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await page.getByRole("button", { name: "管理服务入口", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "web-01 · 服务" });
  await expect(drawer).toContainText("192.0.2.10:32000");
  await drawer.getByRole("button", { name: "开放服务", exact: true }).click();
  await drawer
    .getByRole("textbox", { name: "资产端口", exact: true })
    .fill("8080");
  await drawer.getByRole("button", { name: "开放服务", exact: true }).click();
  await expect
    .poll(() => submitted)
    .toEqual([
      expect.objectContaining({
        interfaceId: "eth-web",
        protocol: "tcp",
        targetPort: 8080,
        expectedRevision: 1,
      }),
    ]);
  expect(submitted[0]).not.toHaveProperty("listenPort");
  await expect(drawer).not.toContainText("TCP 8080");
  await drawer
    .getByRole("button", { name: "服务 tcp/80 操作", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "撤销入口", exact: true }).click();
  await expect.poll(() => revoked.length).toBe(1);
  expect(revoked[0].searchParams.get("expectedRevision")).toBe("1");
});

test("asset read permission does not expose service management", async ({
  page,
}) => {
  await fixture(page, { permissions: ["read"] });
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "web-01", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "管理服务入口", exact: true }),
  ).toHaveCount(0);
});

test("external LAN editor reads live interfaces and preserves the LAN gateway", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/environments/env");
  await page.getByRole("button", { name: "调整环境", exact: true }).click();
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page
    .getByRole("radio", { name: "网段", exact: true })
    .locator("..")
    .locator("label")
    .click();
  await page.getByRole("button", { name: "应用网段", exact: true }).click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑交换机" });
  await editor.getByText("现场网络", { exact: true }).click();
  await editor.getByRole("textbox", { name: "接入节点", exact: true }).click();
  await page.getByRole("option", { name: "计算节点", exact: true }).click();
  await editor.getByRole("textbox", { name: "接入网口", exact: true }).click();
  await expect(page.getByRole("option", { name: /eth0/ })).toHaveCount(0);
  await page
    .getByRole("option", {
      name: "虚拟网桥 · br-lan · 192.0.2.254/24",
      exact: true,
    })
    .click();
  if (
    (await editor
      .getByRole("button", { name: "网络参数", exact: true })
      .getAttribute("aria-expanded")) === "false"
  )
    await editor.getByRole("button", { name: "网络参数", exact: true }).click();
  await editor.getByRole("textbox", { name: "VLAN", exact: true }).fill("100");
  await editor
    .getByRole("textbox", { name: "现场网段", exact: true })
    .fill("192.0.2.0/24");
  await editor
    .getByRole("textbox", { name: "虚拟资产预留地址段", exact: true })
    .fill("192.0.2.128/26");
  await editor
    .getByRole("textbox", { name: "现有网关", exact: true })
    .fill("192.0.2.1");
  await page.setViewportSize({ width: 1366, height: 900 });
  expect(
    await editor.evaluate((element) => element.scrollWidth),
  ).toBeLessThanOrEqual(1366);
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  const saved = page.waitForRequest(
    (request) =>
      request.method() === "PUT" &&
      new URL(request.url()).pathname === "/api/v1/environments/env/draft",
  );
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  expect((await saved).postDataJSON()).toMatchObject({
    spec: {
      networks: [
        {
          id: "lan",
          cidr: "192.0.2.0/24",
          gateway: "192.0.2.1",
          allocationPool: "192.0.2.128/26",
          external: { nodeId: "node", interface: "br-lan", vlan: 100 },
        },
      ],
    },
  });
});

test("大型环境资产分页保留筛选和对象选择", async ({ page }) => {
  await fixture(page, {
    additionalAssets: Array.from(
      { length: 51 },
      (_, index) => `设备${String(index + 1).padStart(2, "0")}`,
    ),
  });
  await page.goto("/environments/env");
  await page
    .getByRole("radio", { name: "资产", exact: true })
    .locator("..")
    .locator("label")
    .click();
  const table = page.getByRole("table", { name: "运行资产", exact: true });
  await expect(table.getByRole("row")).toHaveCount(21);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(
    table.getByRole("button", { name: "设备19", exact: true }),
  ).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(21);
  await page
    .getByRole("textbox", { name: "查找资产", exact: true })
    .fill("设备51");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(page.getByLabel("列表分页")).toHaveCount(0);
  await table.getByRole("button", { name: "设备51", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "设备51", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("assets-pagination.png"),
    animations: "disabled",
  });
});
