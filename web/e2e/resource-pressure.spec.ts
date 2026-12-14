import { expect, test, type Page } from "@playwright/test";
import { racks } from "./rackReadings";

function row(page: Page, name: string) {
  return page.getByRole("article", { name, exact: true });
}

test("只用实测容量与同一时点负载分档，配置不触发发热或常驻说明", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reads = await racks(page, [
    { name: "baseline", cpu: 0.799, ram: 0.2 },
    { name: "warm", cpu: 0.8, ram: 0.4 },
    { name: "tight", cpu: 0.1, ram: 0.9 },
    { name: "offline", cpu: 0.91, ram: 0.99, state: "offline" },
  ]);
  const warm = row(page, "warm"),
    tight = row(page, "tight");
  await expect(row(page, "baseline")).toHaveAttribute(
    "data-pressure",
    "measured",
  );
  await expect(warm).toHaveAttribute("data-pressure", "elevated");
  await expect(warm).toContainText("CPU偏高");
  await expect(warm).not.toContainText("余 ");
  await warm.getByRole("button", { name: "共享节点资源" }).click();
  await expect(warm).toContainText("80%");
  await expect(tight).toHaveAttribute("data-pressure", "constrained");
  await expect(tight).toContainText("内存紧张");
  await expect(tight).not.toContainText("余 ");
  await tight.getByRole("button", { name: "共享节点资源" }).click();
  await expect(tight).toContainText("90%");
  await expect(
    tight.getByRole("img", { name: "最近一分钟使用率" }),
  ).toHaveCount(0);
  await expect(row(page, "offline")).toHaveAttribute(
    "data-pressure",
    "unknown",
  );
  await expect(row(page, "offline")).not.toContainText("%");
  await expect(
    row(page, "offline").locator("svg[data-rack=unknown]"),
  ).toHaveCount(1);
  expect(
    await page
      .locator("[data-rack]")
      .evaluateAll((items) =>
        items.reduce(
          (sum, e) => sum + e.getAnimations({ subtree: true }).length,
          0,
        ),
      ),
  ).toBe(0);
  await expect(tight.getByRole("group", { name: "已分配" })).not.toContainText(
    /%|提供|余 |宿主|趋势|提示|实测/,
  );
  expect(
    reads.files.filter((file) =>
      /SpatialView|StudioModel|AssetModels/.test(file),
    ),
  ).toEqual([]);
  expect(reads.writes).toEqual([]);
});

test("分母缺失、计数器错时、冲突、陈旧与未知节点都没有暖色或伪趋势", async ({
  page,
}) => {
  await racks(page, [
    { name: "missing", cpu: 1, ram: 0.9, missing: true },
    { name: "gap", cpu: 1, ram: 0.9, split: true },
    { name: "stale", cpu: 1, ram: 0.9, age: 22 },
    { name: "ambiguous", cpu: 1, ram: 0.9, duplicate: true },
    { name: "not-ready", cpu: 1, ram: 0.9, state: "unknown" },
  ]);
  await expect(row(page, "missing")).toContainText("采样不完整");
  await expect(row(page, "gap")).toContainText("采样不完整");
  await expect(row(page, "stale")).toContainText("暂无近期读数");
  await expect(row(page, "ambiguous")).toContainText("采样不完整");
  await expect(row(page, "not-ready")).toContainText("状态未知");
  await row(page, "not-ready")
    .getByRole("button", { name: "共享节点资源" })
    .click();
  await expect(row(page, "not-ready")).toContainText("按上次上报容量");
  await expect(page.locator("[data-rack=unknown]")).toHaveCount(5);
  await expect(page.getByRole("img", { name: "最近一分钟使用率" })).toHaveCount(
    0,
  );
  await expect(
    page.locator('[data-level]:not([data-level="unknown"])'),
  ).toHaveCount(0);
});
test("过期时在下一轮请求前清掉压力提示和读数", async ({ page }) => {
  await page.clock.install();
  const { writes } = await racks(page, [
    { name: "idle", cpu: 0.94, ram: 0.1, age: 14 },
  ]);
  const target = row(page, "idle");
  await expect(target).toHaveAttribute("data-pressure", "constrained");
  await page.clock.fastForward(7100);
  await expect(target).toHaveAttribute("data-pressure", "unknown");
  await expect(target).toContainText("暂无近期读数");
  await expect(target).not.toContainText("94%");
  expect(writes).toEqual([]);
});

test("指标接口报错不会加载模型或编造百分比", async ({ page }) => {
  const { writes } = await racks(page, undefined, true);
  const target = row(page, "kvm-b");
  await expect(target).toContainText("读取负载失败");
  await expect(target).not.toContainText("%");
  await expect(target).toHaveAttribute("data-pressure", "unknown");
  expect(writes).toEqual([]);
});

test("占额不等于实测，逻辑 CPU 与宿主读数分母不同也各自成立", async ({
  page,
}) => {
  const { writes, files } = await racks(page, [
    {
      name: "split-sources",
      cpu: 0.875,
      ram: 0.25,
      logical: 32,
      assigned: 48,
      measured: 64,
    },
    { name: "heat-only", cpu: 0.93, ram: 0.25, assigned: 8 },
    { name: "ledger-only", cpu: 0.13, ram: 0.15, assigned: 48 },
    { name: "meter-error", cpu: 0.3, ram: 0.2, missing: true, assigned: 48 },
  ]);
  const target = row(page, "split-sources");
  await expect(target).toHaveAttribute("data-allocation", "shared");
  await expect(target).toContainText("CPU 超配 1.5×");
  await expect(target).toContainText("87.5%");
  await expect(target).not.toContainText(/128 核|余 |上限/);
  await expect(target.getByRole("img")).toHaveCount(0);
  const toggle = target.getByRole("button", { name: "共享节点资源" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(target).toContainText("主机 CPU 32");
  await expect(target).toContainText("已分配 48");
  await expect(target).toContainText("上限 128（4×）");
  await expect(target).toContainText("87.5%");
  await expect(target.getByRole("group", { name: "已分配" })).not.toContainText(
    /%|余 |实测/,
  );
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(row(page, "heat-only")).toHaveAttribute(
    "data-pressure",
    "constrained",
  );
  await expect(row(page, "heat-only")).not.toContainText("超配");
  await expect(row(page, "ledger-only")).toHaveAttribute(
    "data-pressure",
    "measured",
  );
  await expect(row(page, "ledger-only")).toContainText("CPU 超配 1.5×");
  await expect(row(page, "meter-error")).toHaveAttribute(
    "data-pressure",
    "unknown",
  );
  await expect(row(page, "meter-error")).toContainText("CPU 超配 1.5×");
  expect(writes).toEqual([]);
  expect(
    files.filter((f) => /StudioModel|SpatialView|AssetModels/.test(f)),
  ).toEqual([]);
});

test("占额边界：未超配、恰为一倍、额度已满、下调越界、离线与未知", async ({
  page,
}) => {
  const sample = { cpu: 0.12, ram: 0.4 };
  const { writes } = await racks(page, [
    { ...sample, name: "under", assigned: 8 },
    { ...sample, name: "equal", assigned: 32 },
    { ...sample, name: "small", assigned: 32.01 },
    { ...sample, name: "full", assigned: 128 },
    { ...sample, name: "over", assigned: 48, multiple: 1.25 },
    { ...sample, name: "no-ratio", assigned: 48, logical: 0 },
    { ...sample, name: "away", assigned: 48, state: "offline" },
    { ...sample, name: "no-assignment", assigned: -1 },
    { ...sample, name: "near-limit", assigned: 127.99 },
  ]);
  for (const name of ["under", "equal"]) {
    await expect(row(page, name)).toHaveAttribute("data-allocation", "within");
    await expect(row(page, name)).not.toContainText(/×|超配|上限/);
  }
  await expect(row(page, "small")).toHaveAttribute("data-allocation", "shared");
  await expect(row(page, "small")).not.toContainText("超配 1×");
  await expect(row(page, "near-limit")).toContainText("约 4×");
  await expect(row(page, "full")).toHaveAttribute("data-allocation", "full");
  await expect(row(page, "full")).toContainText("CPU 额度已满");
  await expect(row(page, "full")).toHaveAttribute("data-pressure", "measured");
  await expect(row(page, "over")).toHaveAttribute(
    "data-allocation",
    "exceeded",
  );
  await expect(row(page, "over")).toContainText("CPU 超出分配上限");
  await expect(row(page, "over")).toHaveAttribute("data-pressure", "measured");
  await row(page, "over").getByRole("button", { name: "共享节点资源" }).click();
  await expect(row(page, "over")).toContainText("已分配 48");
  await expect(row(page, "over")).toContainText("上限 40（1.25×）");
  for (const name of ["no-ratio", "away", "no-assignment"]) {
    await expect(row(page, name)).toHaveAttribute("data-allocation", "unknown");
    await expect(row(page, name)).not.toContainText(/×|超配|NaN|Infinity/);
  }
  const cold = row(page, "away");
  await expect(cold).toHaveAttribute("data-pressure", "unknown");
  await expect(cold).not.toContainText("%");
  await cold.getByRole("button", { name: "共享节点资源" }).click();
  await expect(cold).toContainText("按上次上报容量");
  await expect(cold).toContainText("已分配 48");
  await expect(cold).toContainText("上限 128（4×）");
  await expect(cold).not.toContainText("%");
  expect(writes).toEqual([]);
});

test.describe("窄屏资源", () => {
  test.use({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  test("点行内占额或读数只收展本行，设置另开，不发送写请求", async ({
    page,
  }) => {
    const { writes } = await racks(page);
    const target = row(page, "kvm-b");
    const toggle = target.getByRole("button", { name: "共享节点资源" });
    const label = target.getByText("CPU 超配 1.5×", { exact: true });
    await expect(label).toBeVisible();
    const bounds = await label.boundingBox();
    await page.touchscreen.tap(
      bounds!.x + bounds!.width / 2,
      bounds!.y + bounds!.height / 2,
    );
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(target).toContainText("已分配 48");
    await expect(target).toContainText("64 / 115.2 GiB");
    await expect(target).not.toContainText("宿主预留");
    await expect(target.locator("time")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const value = await target
      .getByText("93.1%", { exact: true })
      .boundingBox();
    await page.touchscreen.tap(value!.x + 2, value!.y + 2);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    for (const width of [320, 390, 690, 768, 992, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        )
        .toBeLessThanOrEqual(1);
    }
    expect(writes).toEqual([]);
  });
});

test("错层标注不碰撞；基准、已占和策略刻线都按真实数值比例定位", async ({
  page,
}) => {
  const sample = { cpu: 0.2, ram: 0.4 };
  await racks(page, [
    { ...sample, name: "typical", assigned: 48 },
    { ...sample, name: "unused", assigned: 0 },
    { ...sample, name: "matched", assigned: 32, multiple: 1 },
    { ...sample, name: "reduced", assigned: 48, multiple: 1.25 },
    { ...sample, name: "almost", assigned: 127.99 },
  ]);
  const cases = [
    [32 / 128, 48 / 128, 1],
    [32 / 128, 0, 1],
    [1, 1, 1],
    [32 / 48, 1, 40 / 48],
    [32 / 128, 127.99 / 128, 1],
  ];
  const toggles = page.getByRole("button", {
    name: "共享节点资源",
    exact: true,
  });
  await expect(toggles).toHaveCount(cases.length);
  for (const toggle of await toggles.all()) await toggle.click();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 704, 880, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const terms = await page
      .locator("article")
      .evaluateAll((rows) =>
        rows
          .map((row) =>
            [
              row.textContent,
              ...Array.from(
                row.querySelectorAll("[title],[aria-label]"),
              ).flatMap((el) => [
                el.getAttribute("title"),
                el.getAttribute("aria-label"),
              ]),
            ].join(" "),
          )
          .join(" "),
      );
    expect(terms).not.toMatch(
      /基准|锚点|口径|样例|Bay|夹具|提示偏高|提示紧张|短期用量|宿主实测|在途预占|阈值/,
    );
    const values = await page
      .locator("[data-quota-scale]")
      .evaluateAll((scales) =>
        scales.map((el) => {
          const outer = el.getBoundingClientRect();
          const measure = (name: string) =>
            el
              .querySelector('[data-quota-mark="' + name + '"]')!
              .getBoundingClientRect();
          const base = measure("base"),
            filled = measure("used"),
            limit = measure("limit");
          const [a, b] = Array.from(
            el.querySelectorAll("[data-quota-label]"),
            (item) => item.getBoundingClientRect(),
          );
          return {
            width: outer.width,
            marks: [base, filled, limit].map(
              (r) => r.left + r.width / 2 - outer.left,
            ),
            separated: a.bottom <= base.top + 1 && b.top >= filled.bottom - 1,
            inside: [a, b].every(
              (r) => r.left >= outer.left - 1 && r.right <= outer.right + 1,
            ),
          };
        }),
      );
    expect(values).toHaveLength(cases.length);
    for (const [i, scale] of values.entries()) {
      expect(scale.inside, "labels remain inside at " + width).toBeTruthy();
      expect(
        scale.separated,
        "labels remain separated at " + width,
      ).toBeTruthy();
      for (const [k, actual] of scale.marks.entries()) {
        expect(
          Math.abs(actual - scale.width * cases[i][k]),
          "marker position " + i + "/" + k + " at " + width,
        ).toBeLessThan(1.2);
      }
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
});

test("下调上限时清楚预览变更，不把编辑值当成当前，也不自动回收", async ({
  page,
}) => {
  const { writes } = await racks(page);
  const target = row(page, "kvm-b");
  await target.getByRole("button", { name: "查看kvm-b", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "kvm-b" });
  const section = dialog.getByRole("region", { name: "CPU 分配" });
  await expect(section).toContainText("128 核");
  await expect(section).toContainText("80 核");
  await expect(
    dialog.locator("dl > div").filter({ hasText: "宿主预留内存" }),
  ).toContainText("12.8 GiB");
  await section.getByLabel("CPU 分配上限", { exact: true }).fill("1");
  await expect(section.getByRole("status")).toContainText("应用后上限 32 核");
  await expect(section.getByRole("status")).toContainText("现有分配不会被收回");
  await expect(section).toContainText("128 核");
  await dialog.getByRole("button", { name: "关闭节点", exact: true }).click();
  await expect(target).toContainText("CPU 超配 1.5×");
  expect(writes).toEqual([]);
});
