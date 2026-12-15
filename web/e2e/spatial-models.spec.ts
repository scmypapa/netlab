import { expect, test, type Page } from "@playwright/test";
import ELK from "elkjs";
import type { EnvironmentSpec } from "../src/api/client";
import { topology } from "../src/features/workbench/topology";
import {
  spatialScene,
  spatialLayout,
} from "../src/features/workbench/spatialScene";
import { defaultCamera } from "../src/foundation/DeviceHousing";
import { lab, orderSpec } from "./workbenchLab";

function campus(count: number): EnvironmentSpec {
  const sample = orderSpec();
  const networks = Array.from({ length: count }, (_, i) => ({
    id: "lan-" + i,
    name: "区域 " + (i + 1),
    cidr: "10.77." + i + ".0/24",
  }));
  const routers = networks.map((n, i) => ({
    id: "r-" + i,
    name: "边界 " + (i + 1),
    interfaces: [i, (i + 1) % count].map((j, k) => ({
      id: "r-" + i + "-" + k,
      networkId: networks[j].id,
      address: "10.77." + j + "." + (k + 1),
    })),
  }));
  const assets = networks.flatMap((n, i) =>
    [0, 1, 2, 3].map((j) => ({
      id: "a-" + i + "-" + j,
      name: "节点 " + i + "-" + j,
      templateId: j === 3 ? "vm" : "container",
      resources: sample.assets[0].resources,
      interfaces: [
        {
          id: "p-" + i + "-" + j,
          primary: true,
          networkId: n.id,
          address: "10.77." + i + "." + (11 + j),
          mac: "",
        },
      ],
    })),
  );
  return { networks, routers, assets };
}

test("纯几何：双网、环网和 384 个对象，镜头旋转不丢节点、不伪造线路", async () => {
  const engine = new ELK();
  for (const spec of [orderSpec(), campus(11), campus(64)]) {
    const graph = await topology(spec, [], engine);
    const shown = graph.edges
      .filter((e) => !e.hidden)
      .map((e) => e.id)
      .sort();
    const names = [...spec.assets, ...(spec.routers ?? [])]
      .map((n) => n.id)
      .sort();
    const layout = spatialLayout(graph.nodes);
    const samples = [];
    for (const yaw of [45, 60, 90, 135, 170, 210, 270, 315, 360]) {
      const start = performance.now();
      const scene = spatialScene(layout, graph.edges, {
        ...defaultCamera,
        yaw,
      });
      samples.push(performance.now() - start);
      expect(scene.labels.map((n) => n.node.id).sort()).toEqual(names);
      expect(scene.networkLabels.map((n) => n.node.id).sort()).toEqual(
        spec.networks.map((n) => n.id).sort(),
      );
      expect(scene.wires.map((w) => w.edge.id).sort()).toEqual(shown);
      expect(Object.values(scene.bounds).every(Number.isFinite)).toBe(true);
      for (const { box } of scene.labels) {
        if (
          !Number.isFinite(box.x + box.y) ||
          box.x < scene.bounds.x ||
          box.y < scene.bounds.y ||
          box.x + box.width > scene.bounds.x + scene.bounds.width ||
          box.y + box.height > scene.bounds.y + scene.bounds.height
        )
          throw new Error("标签超出空间范围");
      }
    }
    await record("projection-" + graph.nodes.length, samples);
  }
});
async function record(name: string, samples: number[]) {
  const sorted = samples.slice().sort((a, b) => a - b);
  const data = {
    name,
    ms: samples.map((v) => Number(v.toFixed(2))),
    median:
      (sorted[Math.floor((sorted.length - 1) / 2)] +
        sorted[Math.floor(sorted.length / 2)]) /
      2,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
  };
  await test.info().attach(name, {
    body: JSON.stringify(data),
    contentType: "application/json",
  });
  console.info("spatial-measure", JSON.stringify(data));
}
async function inspect(page: Page, n: number) {
  const svg = page.getByRole("group", { name: "空间拓扑" });
  await expect(svg).toBeVisible();
  const samples = await svg.evaluate(async (el) => {
    const values = [];
    const frame = () =>
      new Promise<void>((r) => requestAnimationFrame(() => r()));
    await frame();
    for (let i = 0; i < 14; i++) {
      const old = el.getAttribute("viewBox"),
        start = performance.now();
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: i % 2 === 0 ? "ArrowLeft" : "ArrowRight",
          bubbles: true,
          cancelable: true,
        }),
      );
      do {
        await frame();
      } while (
        old === el.getAttribute("viewBox") &&
        performance.now() - start < 2500
      );
      if (old === el.getAttribute("viewBox")) throw Error("键盘没有转动镜头");
      // This is a browser scheduling interval, not a claim about GPU frame rate.
      if (i >= 2) values.push(performance.now() - start);
    }
    return values;
  });
  await record("key-to-updated-svg-raf-" + n, samples);
}
for (const [name, size] of [
  ["双网", 9],
  ["环网", 66],
] as const) {
  test("浏览器空间采样与选中一致性：" + name, async ({ page }) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const f = await lab(page),
      spec = size === 9 ? orderSpec() : campus(11);
    f.env.spec = spec;
    f.env.appliedSpec = spec;
    f.state.assets = spec.assets.map((a) => ({
      ...f.state.assets[0],
      assetId: a.id,
      instanceId: a.id + "-current",
    }));
    await page.goto("/environments/order");
    await expect(page.locator(".react-flow__node")).toHaveCount(size);
    await page.getByRole("button", { name: "空间", exact: true }).click();
    await expect(page.locator("[data-model-id]")).toHaveCount(
      spec.assets.length + (spec.routers?.length ?? 0),
    );
    const view = page.getByRole("group", { name: "空间拓扑" });
    await expect(view).toHaveAttribute(
      "data-detail",
      size === 9 ? "full" : "compact",
    );
    await expect(view.locator("[data-switch-id]")).toHaveCount(
      spec.networks.length,
    );
    await inspect(page, size);
    if (size === 66) {
      const ids = await view
        .locator("[data-model-id]")
        .evaluateAll((nodes) =>
          nodes.map((el) => el.getAttribute("data-model-id")).sort(),
        );
      const wireCount = await view.locator("[data-wire]").count();
      await view.evaluate((el) =>
        el.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -2000,
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        ),
      );
      await expect(view).toHaveAttribute("data-detail", "full");
      expect(
        await view
          .locator("[data-model-id]")
          .evaluateAll((nodes) =>
            nodes.map((el) => el.getAttribute("data-model-id")).sort(),
          ),
      ).toEqual(ids);
      await expect(view.locator("[data-wire]")).toHaveCount(wireCount);
      await page.getByRole("button", { name: "适应画布", exact: true }).click();
      await expect(view).toHaveAttribute("data-detail", "compact");
    }
    const chosen = spec.assets[0],
      target = page.locator('[data-model-id="' + chosen.id + '"]');
    await target.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("complementary", { name: "对象详情" }),
    ).toContainText(chosen.name);
    await page.getByRole("button", { name: "平面", exact: true }).click();
    await expect(
      page.locator(
        '.react-flow__node[data-id="' + chosen.id + '"] [data-selected=true]',
      ),
    ).toBeVisible();
    expect(f.writes).toEqual([]);
  });
}
