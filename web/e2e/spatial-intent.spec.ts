import { expect, test } from "@playwright/test";
import { lab } from "./workbenchLab";
test("cold spatial import leaves 2D usable; the user can cancel and reopen", async ({
  page,
}) => {
  const fixture = await lab(page);
  const address = "/environments/order";
  let requests = 0,
    release!: () => void;
  const gate = new Promise<void>((ok) => {
    release = ok;
  });
  await page.route(
    /\/SpatialView(?:-[^/]+\.js|\.tsx)(?:\?.*)?$/,
    async (route) => {
      requests++;
      await gate;
      await route.continue();
    },
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  const flat = page.getByRole("button", { name: "平面", exact: true });
  const space = page.getByRole("button", { name: "空间", exact: true });
  const target = page.locator('.react-flow__node[data-id="web-01"]');
  await page.goto(address);
  await expect(target).toBeVisible();
  expect(requests).toBe(0);
  try {
    await space.focus();
    await expect.poll(() => requests).toBe(1);
    await space.press("Enter");
    await expect(space).toHaveAttribute("aria-busy", "true");
    await expect(flat).toHaveAttribute("aria-pressed", "true");
    await target.click();
    await expect(page.getByRole("heading", { name: "web-01" })).toBeVisible();
    await flat.click();
    await expect(space).toHaveAttribute("aria-busy", "false");
  } finally {
    release();
  }
  await page.waitForLoadState("networkidle");
  await expect(target).toBeVisible();
  await expect(page.locator("[data-model-id]")).toHaveCount(0);
  await space.click();
  await expect(page.locator('[data-model-id="web-01"]')).toBeVisible();
  expect(requests).toBe(1);
  expect(fixture.writes).toEqual([]);
});
test("a burst of pointer moves schedules one update with the last position", async ({
  page,
}) => {
  const fixture = await lab(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/environments/order");
  await page.getByRole("button", { name: "空间", exact: true }).click();
  await page.locator('[data-model-id="db-01"]').click();
  const stage = page.locator("[data-focus-backdrop]");
  const model = page.locator("[data-focus-model]");
  await expect(model).toBeVisible();
  await stage.focus();
  await page.keyboard.press("Home");
  const at = await model.boundingBox();
  if (!at) throw Error("missing model");
  const x = Math.floor(at.x + at.width / 2),
    y = Math.floor(at.y + at.height / 2);
  await page.mouse.move(x, y);
  await stage.evaluate((el) =>
    el.addEventListener(
      "pointerdown",
      (e) => {
        el.setAttribute(
          "data-test-pointer",
          String((e as PointerEvent).pointerId),
        );
      },
      { once: true },
    ),
  );
  await page.mouse.down();
  const burst = await stage.evaluate(
    (el, { x, y }) => {
      const id = Number(el.getAttribute("data-test-pointer"));
      if (!el.hasPointerCapture(id)) throw Error("not captured");
      let schedules = 0,
        cancels = 0;
      const queue = window.requestAnimationFrame,
        cancel = window.cancelAnimationFrame;
      try {
        window.requestAnimationFrame = (cb) => {
          schedules++;
          return queue.call(window, cb);
        };
        window.cancelAnimationFrame = (id) => {
          cancels++;
          return cancel.call(window, id);
        };
        for (let n = 1; n <= 96; n++)
          el.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              pointerType: "mouse",
              buttons: 1,
              pointerId: id,
              isPrimary: true,
              clientX: x + 5 + n,
              clientY: y,
            }),
          );
      } finally {
        window.requestAnimationFrame = queue;
        window.cancelAnimationFrame = cancel;
      }
      return { schedules, cancels };
    },
    { x, y },
  );
  await expect
    .poll(async () => Number(await model.getAttribute("data-yaw")))
    .toBeCloseTo(45 + 101 * 0.44, 1);
  await page.mouse.move(x + 105, y);
  await page.mouse.up();
  await expect
    .poll(async () => Number(await model.getAttribute("data-yaw")))
    .toBeCloseTo(45 + 105 * 0.44, 1);
  expect(burst.schedules).toBe(1);
  expect(burst.cancels).toBe(0);
  expect(fixture.writes).toEqual([]);
});
