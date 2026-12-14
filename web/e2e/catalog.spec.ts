import { expect, test, type Page } from "@playwright/test";
import type { Identity } from "../src/api/client";

const stamp = "2026-10-23T08:00:00Z";
const resources = { cpu: 4, memoryMiB: 4096, diskGiB: 64 };
const nodes = ["计算节点 A", "计算节点 B"].map((name, index) => ({
  id: `node-${index}`,
  name,
  endpoint: `https://node-${index}.example:9443`,
  state: "ready",
  capacity: { cpu: 32, memoryMiB: 131072, diskGiB: 2048 },
  reserved: { cpu: 12, memoryMiB: 32768, diskGiB: 256 },
  capabilities: ["vm", "container"],
  slots: 8,
  cpuAllocationRatio: 4,
  memoryReserveMiB: 0,
  allocatableMemoryMiB: 120000,
  observedAt: stamp,
}));
const templates = [
  {
    id: "windows",
    name: "Windows Server 2022",
    kind: "vm",
    os: "Windows Server",
    format: "qcow2",
    source: "/data/images/server2022.qcow2",
    version: 2,
    state: "ready",
    initialization: "cloudbase-init",
    resources,
    hardware: {
      machine: "pc-q35-10.0",
      firmware: "uefi",
      diskBus: "scsi",
      diskController: "virtio-scsi",
      nicModel: "virtio",
      tpm: true,
    },
  },
  {
    id: "linux",
    name: "Ubuntu 24.04 LTS",
    kind: "vm",
    os: "Linux",
    format: "qcow2",
    source: "/data/images/ubuntu.qcow2",
    version: 1,
    state: "ready",
    resources,
  },
  {
    id: "nginx",
    name: "Nginx 服务",
    kind: "container",
    os: "Linux",
    format: "oci",
    source: "docker.io/library/nginx:stable",
    version: 3,
    state: "ready",
    resources: { cpu: 1, memoryMiB: 512, diskGiB: 4 },
  },
];
const pools = [
  {
    id: "shared",
    name: "共享存储",
    driver: "rbd",
    managed: true,
    default: false,
    nodeIds: nodes.map((node) => node.id),
    state: "ready",
    operationState: "succeeded",
    allocatedGiB: 256,
    capabilities: ["volumes"],
    storage: {
      path: "rbd:netlab",
      filesystem: "ceph",
      capacityBytes: 2 * 2 ** 40,
      availableBytes: 1.5 * 2 ** 40,
      nativeSnapshots: true,
    },
  },
  {
    id: "default:node-0",
    name: "本地存储",
    driver: "directory",
    default: true,
    nodeIds: ["node-0"],
    state: "ready",
    allocatedGiB: 128,
    capabilities: ["volumes"],
    storage: {
      path: "/data/netlab",
      filesystem: "xfs",
      capacityBytes: 2 ** 40,
      availableBytes: 800 * 2 ** 30,
      nativeSnapshots: false,
    },
  },
];
const environments = [
  "企业网络实验室",
  "工业控制联调",
  "Windows 兼容性验证",
  "网络基础课程",
].map((name, index) => ({
  id: `env-${index}`,
  name,
  projectId: "default",
  externalReference: `LAB-2026-0${index + 1}`,
  status: ["running", "running", "stopped", "draft"][index],
  assetCount: [20, 12, 8, 0][index],
  networkCount: [3, 2, 2, 0][index],
  revision: 1,
  createdAt: stamp,
  updatedAt: stamp,
}));
async function fixture(
  page: Page,
  identity: Identity = { id: "admin", name: "admin", administrator: true },
) {
  const requests: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname.replace("/api/v1", "");
    requests.push(path);
    let response: unknown;
    if (path === "/identity") response = identity;
    else if (path === "/environments/summary") {
      const matches = environments.filter((item) =>
        item.name.includes(url.searchParams.get("search") ?? ""),
      );
      response = {
        total: matches.length,
        statuses: Object.fromEntries(
          [...new Set(matches.map((item) => item.status))].map((status) => [
            status,
            matches.filter((item) => item.status === status).length,
          ]),
        ),
      };
    } else if (path === "/environments")
      response = environments.filter(
        (item) =>
          item.name.includes(url.searchParams.get("search") ?? "") &&
          (!url.searchParams.get("status") ||
            item.status === url.searchParams.get("status")),
      );
    else if (path === "/templates")
      response = templates.filter(
        (item) =>
          item.name
            .toLowerCase()
            .includes((url.searchParams.get("search") ?? "").toLowerCase()) &&
          (!url.searchParams.get("kind") ||
            item.kind === url.searchParams.get("kind")),
      );
    else if (path === "/templates/windows/cache")
      response = [
        {
          nodeId: "node-0",
          nodeName: "计算节点 A",
          bytes: 16 * 2 ** 30,
          reclaimable: true,
        },
      ];
    else if (path.endsWith("/cache")) response = [];
    else if (path.endsWith("/references"))
      response = ["环境：企业网络实验室", "恢复点：初始状态"];
    else if (path === "/nodes")
      response = nodes.filter((node) =>
        node.name.includes(url.searchParams.get("search") ?? ""),
      );
    else if (path === "/nodes/metrics") {
      const end = new Date(),
        start = new Date(end.getTime() - 60000);
      response = {
        start: start.toISOString(),
        end: end.toISOString(),
        stepSeconds: 10,
        series: nodes
          .filter(
            (node) =>
              !url.searchParams.has("nodeId") ||
              node.id === url.searchParams.get("nodeId"),
          )
          .flatMap((node) =>
            Object.entries({
              cpu: 9.5,
              cpu_capacity: 32,
              memory: 24 * 2 ** 30,
              memory_capacity: 128 * 2 ** 30,
              memory_available: 104 * 2 ** 30,
              disk_used: 256 * 2 ** 30,
              disk_capacity: 2 * 2 ** 40,
            }).map(([metric, value]) => ({
              metric,
              nodeId: node.id,
              assetId: "",
              instanceId: "",
              points: [0, 10, 20, 30, 40, 50, 60].map((offset) => ({
                time: new Date(start.getTime() + offset * 1000).toISOString(),
                value,
              })),
            })),
          ),
      };
    } else if (path === "/storage-pools") response = pools;
    else if (path === "/storage-pools/shared/ceph")
      response = {
        health: "HEALTH_OK",
        messages: [],
        replicas: 1,
        osdsUp: 2,
        osdsTotal: 2,
        disks: nodes.map((node, index) => ({
          name: `osd.${index}`,
          host: node.name,
          state: "up",
          capacityBytes: 2 ** 40,
          usedBytes: (256 + index * 64) * 2 ** 30,
        })),
        daemons: [
          {
            name: "mon.node-0",
            role: "mon",
            host: "计算节点 A",
            state: "running",
          },
        ],
      };
    else if (path.endsWith("/assets")) response = [];
    else if (path === "/volumes")
      response = [
        {
          id: "data",
          name: "业务数据库",
          kind: "vm",
          storagePoolId: "shared",
          sizeGiB: 100,
          state: "ready",
          references: [],
        },
      ];
    else if (path === "/backup-repositories")
      response = [
        {
          id: "repository",
          name: "归档仓库",
          nodeId: "node-0",
          state: "ready",
          location: "/mnt/backups",
        },
      ];
    else if (path === "/backup-repositories/repository/backups")
      response = [
        {
          id: "backup",
          name: "企业网络实验室",
          repositoryId: "repository",
          state: "ready",
          sizeBytes: 64 * 2 ** 30,
          createdAt: stamp,
        },
      ];
    else if (path === "/blueprints" || path === "/operations") response = [];
    else
      return route.fulfill({
        status: 404,
        json: { detail: `未配置的测试接口：${path}` },
      });
    await route.fulfill({ json: response });
  });
  return requests;
}
async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("环境、模板、节点与存储采用各自工作布局，适配日夜与窄屏", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fixture(page);
  for (const theme of ["light", "dark"]) {
    await page.goto("/environments");
    if (theme === "dark")
      await page
        .getByRole("button", { name: "切换夜间主题", exact: true })
        .click();
    for (const width of [1366, 1920, 2560, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [section, url] of [
        ["environments", "/environments"],
        ["templates", "/templates"],
        ["nodes", "/resources"],
        ["storage", "/resources/storage"],
      ]) {
        await page.goto(url);
        if (section === "environments")
          await expect(
            page.getByRole("link", { name: /企业网络实验室/ }),
          ).toBeVisible();
        if (section === "templates") {
          await expect(
            page.getByRole("group", { name: "模板分类", exact: true }),
          ).toBeVisible();
          const library = page.getByRole("region", {
            name: "资产模板库",
            exact: true,
          });
          await expect(
            library.getByRole("textbox", { name: "搜索模板", exact: true }),
          ).toBeVisible();
          await expect(
            library.getByRole("group", { name: "模板类型", exact: true }),
          ).toBeVisible();
          await expect(
            page.getByRole("region", { name: "资产模板", exact: true }),
          ).toContainText("pc-q35-10.0");
          await page
            .getByRole("button", { name: "Nginx 服务", exact: true })
            .focus();
          await page.keyboard.press("Enter");
          await expect(
            page.getByRole("region", { name: "资产模板", exact: true }),
          ).toContainText("docker.io/library/nginx:stable");
          await page
            .getByRole("button", { name: "Windows Server 2022", exact: true })
            .click();
        }
        if (section === "nodes")
          await expect(
            page.getByRole("article", { name: "计算节点 A", exact: true }),
          ).toContainText("29.7%");
        if (section === "storage")
          await expect(
            page.getByRole("heading", { name: "共享存储", exact: true }),
          ).toBeVisible();
        await fits(page);
      }
    }
  }
  expect(errors).toEqual([]);
});

test("长模板目录按行滚动，图标与信息不被裁切", async ({ page }) => {
  await fixture(page);
  const list = Array.from({ length: 24 }, (_, index) => ({
    ...templates[0],
    id: String(index),
    name: "Windows Server 2022 测试模板 " + index,
  }));
  await page.route("**/api/v1/templates?*", (route) =>
    route.fulfill({ json: list }),
  );
  await page.goto("/templates");
  const rows = page.getByLabel("资产模板目录").locator("button[aria-pressed]");
  await expect(rows).toHaveCount(20);
  expect(
    await rows.evaluateAll((items) =>
      items.every(
        (row) => row.scrollHeight <= row.clientHeight && row.clientHeight > 38,
      ),
    ),
  ).toBe(true);
  await rows.first().press("End");
  await expect(rows.last()).toBeInViewport();
});

test("模板只读入口与安装权限保持服务端边界", async ({ page }) => {
  const identity: Identity = {
    id: "user",
    name: "operator",
    administrator: false,
  };
  const requests = await fixture(page, identity);
  const iso = {
    ...templates[0],
    id: "install-iso",
    name: "Windows 安装介质",
    format: "iso",
  };
  await page.route("**/api/v1/templates?*", (route) =>
    route.fulfill({ json: [...templates, iso] }),
  );
  for (const scenario of [
    { administrator: false, project: undefined, install: false },
    { administrator: false, project: "another-project", install: false },
    { administrator: false, project: "default", install: true },
    { administrator: true, project: undefined, install: true },
  ]) {
    identity.administrator = scenario.administrator;
    identity.grants = scenario.project
      ? [
          {
            scopeKind: "project",
            scopeId: scenario.project,
            permissions: ["compose"],
          },
        ]
      : [];
    requests.length = 0;
    await page.goto("/templates");
    await expect(
      page.getByRole("region", { name: "资产模板", exact: true }),
    ).toContainText("Windows Server 2022");
    await expect(
      page.getByRole("tab", { name: "节点缓存", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "释放闲置基础盘", exact: true }),
    ).toHaveCount(0);
    if (scenario.administrator) {
      await expect(
        page.getByRole("region", { name: "镜像文件", exact: true }),
      ).toContainText("16 GiB");
      await expect(
        page.getByRole("region", { name: "使用此镜像", exact: true }),
      ).toContainText("环境：企业网络实验室");
    } else {
      expect(
        requests.filter(
          (path) => path.endsWith("/cache") || path.endsWith("/references"),
        ),
      ).toEqual([]);
      await expect(
        page.getByRole("button", { name: "导入模板", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "删除模板", exact: true }),
      ).toHaveCount(0);
    }
    await page
      .getByRole("button", { name: "Windows 安装介质", exact: true })
      .click();
    const install = page.getByRole("button", { name: "安装系统", exact: true });
    await expect(install).toHaveCount(scenario.install ? 1 : 0);
    if (scenario.install) await expect(install).toBeEnabled();
  }
  let submitted:
    { spec: { assets: { templateId: string }[] }; run: boolean } | undefined;
  await page.route("**/api/v1/environments", async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: { id: "installed" } });
  });
  await page.getByRole("button", { name: "安装系统", exact: true }).click();
  await expect(page).toHaveURL(/\/environments\/installed$/);
  expect(submitted).toMatchObject({
    run: true,
    spec: { assets: [{ templateId: "install-iso" }] },
  });
});

test("资源分类切换不移动导航与标题", async ({ page }) => {
  await fixture(page);
  for (const width of [390, 1366, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/resources");
    await page.evaluate(() => document.fonts.ready);
    const navigation = page.getByRole("group", {
      name: "资源分类",
      exact: true,
    });
    const anchor = await navigation.boundingBox();
    for (const name of ["存储", "集群性能", "计算节点"]) {
      await navigation.getByRole("button", { name, exact: true }).click();
      const position = await navigation.boundingBox();
      expect(Math.abs(position!.x - anchor!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(position!.y - anchor!.y)).toBeLessThanOrEqual(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
});

test("创建、导入、卷与备份操作在所属工作区直接可达", async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  const requests = await fixture(page);
  await page.goto("/environments");
  await page.getByRole("button", { name: "新建环境", exact: true }).click();
  const create = page.getByRole("dialog", { name: "新建环境", exact: true });
  await expect(
    create.getByRole("textbox", { name: "环境名称", exact: true }),
  ).toBeFocused();
  await expect(
    create.getByRole("textbox", { name: "环境模板", exact: true }),
  ).toHaveValue("空白环境");
  await page.keyboard.press("Escape");
  await page.goto("/templates");
  await expect(
    page.getByRole("region", { name: "资产模板", exact: true }),
  ).toContainText("pc-q35-10.0");
  await expect(
    page.getByRole("region", { name: "镜像文件", exact: true }),
  ).toContainText("16 GiB");
  await expect(
    page.getByRole("region", { name: "使用此镜像", exact: true }),
  ).toContainText("恢复点：初始状态");
  expect(requests.filter((path) => path.endsWith("/cache"))).toEqual([
    "/templates/windows/cache",
  ]);
  await page.screenshot({
    path: test.info().outputPath("template-storage.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "导入模板", exact: true }).click();
  await expect(
    page
      .getByRole("dialog", { name: "导入资产模板", exact: true })
      .getByRole("heading", { name: "镜像来源", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/resources/storage");
  await page.getByRole("tab", { name: "持久卷", exact: true }).click();
  await page
    .getByRole("row")
    .filter({ hasText: "业务数据库" })
    .getByRole("button", { name: "扩容", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "扩容 业务数据库", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/resources");
  await page.getByRole("button", { name: /计算节点 A/ }).click();
  await page.getByRole("tab", { name: "备份仓库", exact: true }).click();
  await page.getByRole("button", { name: "归档仓库", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "归档仓库", exact: true }),
  ).toContainText("企业网络实验室");
  await page.getByRole("button", { name: "恢复", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "从备份创建环境", exact: true }),
  ).toBeVisible();
});

test("模板按页读取，筛选重置分页", async ({ page }) => {
  const requests = await fixture(page);
  const catalog = Array.from({ length: 45 }, (_, index) => ({
    ...templates[1],
    id: `template-${String(index).padStart(3, "0")}`,
    name: `Linux 镜像 ${index + 1}`,
  }));
  const reads: string[] = [];
  await page.route("**/api/v1/templates?**", (route) => {
    const url = new URL(route.request().url());
    const search = url.searchParams.get("search") ?? "";
    const cursor = url.searchParams.get("cursor") ?? "";
    const limit = Number(url.searchParams.get("limit"));
    expect(limit).toBe(21);
    reads.push(cursor);
    return route.fulfill({
      json: catalog
        .filter((item) => item.id > cursor && item.name.includes(search))
        .slice(0, limit),
    });
  });
  await page.goto("/templates");
  const directory = page.getByRole("complementary", { name: "资产模板目录" });
  await expect(
    directory.getByRole("button", { name: /Linux 镜像/ }),
  ).toHaveCount(20);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(
    directory.getByRole("button", { name: "Linux 镜像 21", exact: true }),
  ).toBeVisible();
  await expect(
    directory.getByRole("button", { name: /Linux 镜像/ }),
  ).toHaveCount(20);
  await page.getByRole("button", { name: "上一页", exact: true }).click();
  await expect(
    directory.getByRole("button", { name: "Linux 镜像 1", exact: true }),
  ).toBeVisible();
  expect(reads.filter(Boolean)).toEqual(["template-019"]);
  await page.getByRole("textbox", { name: "搜索模板", exact: true }).fill("45");
  await expect(
    directory.getByRole("button", { name: "Linux 镜像 45", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("列表分页")).toHaveCount(0);
  await expect(page.getByText(/^v[0-9]+$/)).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("templates-pagination.png"),
    animations: "disabled",
  });
});

test("节点资源通过共享关系区分配置上限和实际负载", async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 960 });
  let saved: unknown;
  await page.route("**/api/v1/nodes/node-0/scheduling", async (route) => {
    saved = route.request().postDataJSON();
    await route.fulfill({ status: 204 });
  });
  await page.goto("/resources");
  const card = page.getByRole("article", { name: "计算节点 A", exact: true });
  const compare = card.getByRole("button", {
    name: "共享节点资源",
    exact: true,
  });
  await expect(compare).toHaveAttribute("aria-expanded", "false");
  await expect(card).not.toContainText(/128 核|上限|超配/);
  await expect(
    card.getByRole("group", { name: "计算节点 A CPU 使用率", exact: true }),
  ).toContainText("29.7%");
  await expect(
    card.getByRole("group", { name: "计算节点 A 内存使用率", exact: true }),
  ).toContainText("18.8%");
  await compare.click();
  await expect(compare).toHaveAttribute("aria-expanded", "true");
  const workloads = card.getByRole("group", {
    name: "计算节点 A 虚拟机与容器",
    exact: true,
  });
  await expect(workloads).toContainText("已分配 12");
  await expect(workloads).toContainText("上限 128（4×）");
  await expect(workloads).toContainText("主机 CPU 32");
  await expect(workloads).not.toContainText(/核算|口径|样例|宿主预留|实测/);
  await expect(card).not.toContainText("虚拟核");
  await expect(
    page.getByRole("button", { name: "部署容量", exact: true }),
  ).toHaveCount(0);
  await card
    .getByRole("button", { name: "查看计算节点 A", exact: true })
    .click();
  const drawer = page.getByRole("dialog", { name: "计算节点 A", exact: true });
  const measured = drawer.getByRole("region", { name: "节点性能" });
  const cpuReading = measured.getByRole("region", { name: "CPU趋势" });
  const ramReading = measured.getByRole("region", { name: "内存趋势" });
  await expect(cpuReading).toContainText("9.5");
  await expect(cpuReading).toContainText("总容量 32 核");
  await expect(ramReading).toContainText("24");
  await expect(ramReading).toContainText("总容量 128 GiB");
  await expect(drawer.getByLabel("CPU 分配上限", { exact: true })).toHaveValue(
    "4 倍",
  );
  await drawer.getByLabel("CPU 分配上限", { exact: true }).fill("2");
  await drawer.getByRole("button", { name: "应用", exact: true }).click();
  await expect
    .poll(() => saved)
    .toEqual({ cpuAllocationRatio: 2, memoryReserveMiB: 0 });
});

test("固定模板后可用键盘对照另一种镜像，磁盘预算不冒充容量也不加载工作台", async ({
  page,
}) => {
  const requests = await fixture(page, {
    id: "guest",
    name: "guest",
    administrator: false,
  });
  const writes: string[] = [],
    scripts: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET")
      writes.push(request.method() + " " + request.url());
    if (request.resourceType() === "script") scripts.push(request.url());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/templates");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const detail = page.getByRole("region", { name: "资产模板", exact: true });
  await expect(detail.locator("svg[data-template-kind=vm]")).toHaveCount(1);
  await button("固定对比").click();
  await button("Windows Server 2022").focus();
  await page.keyboard.press("End");
  await expect(button("Nginx 服务")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(detail.getByText("−3 核", { exact: true })).toBeVisible();
  await expect(detail.getByText("−3.5 GiB", { exact: true })).toBeVisible();
  await expect(detail.getByText("不可对比", { exact: true })).toBeVisible();
  await expect(detail.locator("svg[data-template-kind=container]")).toHaveCount(
    1,
  );
  await page.setViewportSize({ width: 345, height: 800 });
  await fits(page);
  await button("虚拟机").click();
  await expect(button("Nginx 服务")).toHaveCount(0);
  await button("Ubuntu 24.04 LTS").click();
  await expect(detail.getByText("相同", { exact: true })).toHaveCount(3);
  await button("取消固定").click();
  await expect(detail.getByText("相同", { exact: true })).toHaveCount(0);
  expect(writes).toEqual([]);
  expect(
    scripts.filter((path) =>
      /WorkbenchPage|SpatialView|StudioModel/.test(path),
    ),
  ).toEqual([]);
  expect(
    requests.filter(
      (path) => path.endsWith("/cache") || path.endsWith("/references"),
    ),
  ).toEqual([]);
});
test("环境模板按真实网卡归属筛选，双网卡不会重复、不改变模板", async ({
  page,
}) => {
  await fixture(page);
  const writes: string[] = [],
    reads: string[] = [];
  page.on("request", (req) => {
    if (req.method() !== "GET") writes.push(req.url());
  });
  const networks = [
    { id: "first", name: "入口网", cidr: "10.10.0.0/24" },
    { id: "second", name: "数据网", cidr: "10.20.0.0/24" },
  ];
  const node = (id: string, nets: string[]) => ({
    id,
    name: id,
    resources,
    interfaces: nets.map((networkId, index) => ({
      id: id + "-" + index,
      networkId,
    })),
  });
  const spec = {
    networks,
    routers: [{ name: "边界", id: "r", interfaces: [{ networkId: "first" }] }],
    assets: [
      node("app-01", ["first", "second", "second"]),
      node("web-01", ["first"]),
      node("db-01", ["second"]),
    ],
  };
  const row = {
    id: "sample",
    name: "联调环境",
    projectId: "default",
    latestVersionId: "snap",
    latestVersion: 2,
    assetCount: 3,
    networkCount: 2,
    updatedAt: stamp,
  };
  await page.route("**/api/v1/blueprints?*", (route) =>
    route.fulfill({ json: [row] }),
  );
  await page.route("**/api/v1/blueprint-versions/snap", (route) => {
    reads.push(route.request().url());
    return route.fulfill({
      json: { ...row, id: "snap", blueprintId: "sample", version: 2, spec },
    });
  });
  await page.goto("/templates?tab=environments");
  await page.getByRole("button", { name: row.name, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: row.name });
  const members = dialog.getByRole("region", { name: "模板成员" });
  await expect(members).toContainText("web-01");
  await dialog.getByRole("button", { name: /数据网/ }).press("Enter");
  await expect(members).not.toContainText("web-01");
  await expect(members).not.toContainText("边界");
  await expect(members.getByText("app-01", { exact: true })).toHaveCount(1);
  await expect(members).toContainText("db-01");
  await dialog.locator("summary").filter({ hasText: "版本" }).first().click();
  await expect(dialog.getByText("3 个资产")).toBeVisible();
  await dialog.getByRole("button", { name: "查看全部" }).click();
  await expect(members).toContainText("边界");
  await expect(members).toContainText("web-01");
  expect(reads).toHaveLength(1);
  expect(writes).toEqual([]);
});

test("选择存储池只读取其容量，不合并共享磁盘或把缺失读数当作空闲", async ({
  page,
}) => {
  await fixture(page);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  const local = pools[1];
  await page.route("**/api/v1/storage-pools", (route) =>
    route.fulfill({
      json: [
        ...pools,
        {
          ...local,
          id: "invalid",
          name: "离线数据",
          default: false,
          storage: { ...local.storage, capacityBytes: 0 },
        },
        {
          ...local,
          id: "mini",
          name: "小型数据",
          default: false,
          storage: {
            ...local.storage,
            capacityBytes: 2 ** 30,
            availableBytes: 2 ** 29,
          },
        },
      ],
    }),
  );
  await page.route("**/api/v1/storage-pools/*/assets*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto("/resources/storage");
  const details = page.getByRole("group", { name: "存储容量明细" });
  const usage = page.getByRole("progressbar", {
    name: "存储使用率",
    exact: true,
  });
  await expect(details).toContainText("已占用 512 GiB");
  await expect(details).toContainText("已分配 256 GiB");
  await expect(usage).toHaveAttribute("aria-valuenow", "25");
  const chooser = page.getByRole("group", { name: "选择存储池" });
  await page.setViewportSize({ width: 380, height: 844 });
  await chooser.getByRole("button", { name: /离线数据/ }).press("Enter");
  await expect(details).toContainText("容量暂不可用");
  await expect(usage).toHaveCount(0);
  await expect(details).not.toContainText("NaN");
  await chooser.getByRole("button", { name: /小型数据/ }).click();
  await expect(usage).toHaveAttribute("aria-valuenow", "50");
  await expect(chooser.getByRole("button", { name: /小型数据/ })).toContainText(
    "512 MiB 可用",
  );
  await expect(details).toContainText("已占用 512 MiB");
  await fits(page);
  expect(writes).toEqual([]);
});
