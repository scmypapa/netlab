import { expect, test, type Page } from "@playwright/test";
import { lab, operation } from "./workbenchLab";

async function noEvents(
  page: Page,
  kind: "stop" | "change",
  forbidden = false,
) {
  await page.clock.install();
  const f = await lab(page);
  let reads = 0,
    streams = 0,
    lists = 0;
  f.state.status = f.env.status = "changing";
  f.state.operation = {
    ...operation(kind),
    state: "queued",
    phase: "queued",
    retryable: false,
    error: undefined,
  };
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.endsWith("/events")) streams++;
    if (path.endsWith("/operations")) lists++;
  });
  // lab returns HTTP 204 for EventSource. Only the per-environment state
  // endpoint can report progress in this scenario, including the queued state.
  await page.route("**/api/v1/environments/order/state", async (route) => {
    expect(route.request().method()).toBe("GET");
    ++reads;
    if (reads === 2) {
      if (forbidden)
        return route.fulfill({
          status: 403,
          json: { detail: "无权读取当前环境" },
        });
      f.state.operation = {
        ...f.state.operation!,
        state: "running",
        phase: kind === "stop" ? "control" : "plan",
      };
    } else if (reads === 3) {
      f.env.status = "running";
      if (kind === "stop") f.setStop("running");
      else {
        f.state.status = "running";
        f.env.revision = f.state.revision = 8;
        f.env.spec.assets[2].interfaces[0].address = "10.42.10.31";
        f.state.operation = {
          ...f.state.operation!,
          state: "succeeded",
          phase: "complete",
        };
      }
    } else if (reads === 4 && kind === "stop") {
      f.env.status = "stopped";
      f.setStop("stopped");
    }
    return route.fulfill({ json: f.state });
  });
  await page.goto("/environments/order");
  const tasks = page.getByRole("button", { name: "运行任务", exact: true });
  await expect(tasks).toContainText("等待执行");
  await expect.poll(() => streams).toBeGreaterThan(0);
  expect(reads).toBe(1);
  return { f, tasks, reads: () => reads, lists: () => lists };
}

for (const kind of ["stop", "change"] as const) {
  test(
    "事件流关闭时只读跟进 " + kind + "，未下发进度也能退出排队",
    async ({ page }) => {
      const x = await noEvents(page, kind);
      // StrictMode can abort and restart the initial list request. No further
      // operations list reads should be caused by any state polling interval.
      const initialLists = x.lists();
      expect(initialLists).toBeGreaterThan(0);
      await page.clock.fastForward(2700);
      await expect(x.tasks).toContainText("运行中");
      expect(x.reads()).toBe(2);
      await page.clock.fastForward(2700);
      if (kind === "stop") {
        await expect(
          page.getByRole("button", { name: "已确认停止 5/6" }),
        ).toBeVisible();
        await page.clock.fastForward(4000);
        expect(x.reads()).toBe(3);
        await page.clock.fastForward(12000);
        await expect(
          page.getByRole("button", { name: "运行", exact: true }),
        ).toBeEnabled();
        expect(x.reads()).toBe(4);
      } else {
        await expect(
          page.getByRole("complementary", { name: "对象详情" }),
        ).toContainText("10.42.10.31");
        expect(x.reads()).toBe(3);
      }
      const done = x.reads();
      await page.clock.fastForward(32_000);
      expect(x.reads()).toBe(done);
      expect(x.lists()).toBe(initialLists);
      expect(x.f.writes).toEqual([]);
    },
  );
}
test("事件流关闭时读取被拒：展示错误并停止状态轮询", async ({ page }) => {
  const x = await noEvents(page, "stop", true);
  await page.clock.fastForward(2700);
  await expect(page.getByText("无权读取当前环境")).toBeVisible();
  await page.clock.fastForward(32000);
  expect(x.reads()).toBe(2);
  expect(x.f.writes).toEqual([]);
});
