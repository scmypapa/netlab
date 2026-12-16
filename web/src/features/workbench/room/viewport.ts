import * as T from "three";
import { V } from "./mesh";
import { base, slotY } from "./rack";
import { hologram } from "./floor";
import { buildHall } from "./hall";
import { type Zone, type Cabinet, type Channel, type Device, type Layout } from "./model";
import { illuminate } from "./flow";
import { center, front, glide, orbit, overview, row, smooth, type Pose } from "./camera";
import type { TrafficLink } from "../trafficModel";

export type Mode = "overview" | "walk" | "tour";
export type Hit = Device | Cabinet | Channel | "signal";
type Options = {
  mode: (mode: Mode) => void;
  click: (hit: Hit | undefined, context?: MouseEvent) => void;
  describe: (hit: Hit) => string;
};
const clamp = T.MathUtils.clamp;

export function createViewport(host: HTMLDivElement, layout: Layout, options: Options) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  if (!context) return;
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "机房视图");
  host.prepend(canvas);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(61, 1, 0.2, 360);
  const { zones, devices, channels } = layout;
  const obstacles = layout.obstacles.slice();
  const hall = buildHall(scene, { ...layout, obstacles });
  const effect = hologram(hall.ground);
  const tooltip = host.querySelector("output")!;
  const tags = Array.from(host.querySelectorAll<HTMLButtonElement>("[data-room-zone]"));
  const labels = Array.from(host.querySelectorAll<HTMLButtonElement>("[data-room-cabinet]"));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let w = host.clientWidth,
    h = host.clientHeight;
  const aspect = () => Math.max(1, w) / Math.max(1, h);
  function home() {
    const pitch = -0.62,
      fov = 28;
    const span = layout.radius * Math.max(1.31 / aspect(), 0.845);
    const d = span / Math.tan((fov * Math.PI) / 360);
    return orbit(0, 0.8, layout.radius * 0.11, d, 0.083, pitch, fov);
  }
  let mode: Mode = "overview";
  const start = () => (mode === "walk" ? row(zones[0], aspect(), -0.32) : home());
  let pose = start(),
    goal = pose,
    previous: Pose | undefined;
  let motion: { from: Pose; start: number; duration: number } | undefined;
  let scheduled = 0,
    last = 0,
    dirty = true,
    elapsed = 0,
    seconds = 0,
    lastDraw = 0,
    paused = false,
    tour = 0,
    fitted = true;
  let stream: ReturnType<typeof illuminate>,
    signalKey = "";
  let drag: { id: number; pose: Pose; x: number; y: number; pan: boolean; moved: boolean } | undefined;
  const keys = new Set<string>();
  const marker = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({
      color: 0x80dfff,
      transparent: true,
      opacity: 0.29,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  marker.visible = false;
  scene.add(marker);
  const point = V();
  const boxes = zones.flatMap((z) =>
    z.cabinets.map((cab) => ({
      cab,
      box: new T.Box3().setFromCenterAndSize(V(cab.x, 1.46 + base, cab.z), V(1.18, 2.9, 1.59)),
    })),
  );
  const ray = new T.Raycaster(),
    pointer = new T.Vector2(),
    floor = new T.Plane(V(0, 1, 0), -0.148);
  const segment = new T.Line3(),
    closest = V();
  function pick(e: MouseEvent): Hit | undefined {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - rect.left) * 2) / w - 1, 1 - ((e.clientY - rect.top) * 2) / h);
    ray.setFromCamera(pointer, cam);
    let dist = Infinity,
      match: Device | Cabinet | undefined;
    for (const { box, cab } of boxes) {
      const p = ray.ray.intersectBox(box, point);
      if (!p || p.distanceToSquared(cam.position) >= dist) continue;
      dist = p.distanceToSquared(cam.position);
      match =
        cab.devices.find(
          (d) => Math.abs(base + slotY(d) - p.y) < d.units * 0.029 + 0.044 && p.z >= d.z + 0.754,
        ) ?? (cab.devices.length === 1 ? cab.devices[0] : cab);
    }
    if (stream?.path && ray.intersectObject(stream.path, false)[0]?.distance < Math.sqrt(dist)) return "signal";
    if (match) return match;
    if (!ray.ray.intersectPlane(floor, point)) return;
    for (const z of zones)
      if (z.id && Math.abs(z.x - point.x) < z.width / 2 + 0.46 && Math.abs(z.z - point.z) < 1.26)
        return devices.get(z.id);
    let cable: Channel | undefined;
    dist = 0.17 ** 2;
    for (const ch of channels)
      for (let i = 1; i < ch.points.length; i++) {
        segment.set(ch.points[i - 1], ch.points[i]).closestPointToPoint(point, true, closest);
        const d = closest.distanceToSquared(point);
        if (d < dist) {
          dist = d;
          cable = ch;
        }
      }
    return cable;
  }
  const sizes = new Map<
    HTMLButtonElement,
    { r: number; height: number; nameWidth: number; nameHeight: number }
  >();
  let header = 0,
    controlWidth = 0;
  let closeTo: Zone | undefined;
  const occupied = zones.map((zone) => ({
    zone,
    box: new T.Box3().setFromCenterAndSize(V(zone.x, 1.6, zone.z), V(zone.width + 0.32, 3.1, 1.54)),
  }));
  const projection = new T.Matrix4(),
    bounds = new T.Box3();
  function project() {
    const compact =
      (pose.d * Math.tan((pose.fov * Math.PI) / 360)) / layout.radius > 1.03 || (zones.length > 7 && h < 700);
    if (host.dataset.far !== String(compact)) {
      host.dataset.far = String(compact);
      sizes.clear();
    }
    const taken: { x: number; y: number; r: number; height: number; zone?: Zone }[] = [];
    // Reserve projected equipment before placing labels. A tag can slide on
    // its leader without moving the anchor or covering a neighbouring router.
    projection.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (!closeTo && mode !== "tour")
      for (const a of occupied) {
        bounds.copy(a.box).applyMatrix4(projection);
        const { min, max } = bounds;
        if (min.z < 0 || min.z > 1 || max.x < -1 || min.x > 1 || max.y < -1 || min.y > 1) continue;
        taken.push({
          zone: a.zone,
          x: w * (2 + min.x + max.x) * 0.25,
          r: w * (max.x - min.x) * 0.25,
          y: h * (1 - min.y) * 0.5,
          height: h * (max.y - min.y) * 0.5,
        });
      }
    function place(tag: HTMLButtonElement, dx: number, dz: number, cabinet: boolean, zone?: Zone) {
      point.set(dx, cabinet ? 3.19 : 3.22, dz).project(cam);
      const x = Math.round((w * (1 + point.x)) / 2),
        y = Math.round((h * (1 - point.y)) / 2) - (cabinet ? 10 : 0);
      if (point.z > 1 || point.z < 0 || x < 0 || x > w || y < 0 || y > h - 64) {
        tag.hidden = true;
        return;
      }
      if (!sizes.has(tag)) {
        tag.hidden = false;
        tag.removeAttribute("data-short");
        const name = tag.querySelector("strong");
        sizes.set(tag, {
          nameWidth: name ? name.offsetWidth / 2 + 8 : 0,
          nameHeight: name ? name.offsetHeight + 12 : 0,
          r: tag.offsetWidth / 2,
          height: tag.offsetHeight - parseFloat(getComputedStyle(tag).marginTop),
        });
      }
      const { r, height, nameWidth, nameHeight } = sizes.get(tag)!;
      function position(radius: number, fullHeight: number, leader: number) {
        const top = y - fullHeight,
          edge = y - leader;
        if (top < header) return;
        const offsets = [0, -0.54, 0.54, -0.82, 0.82];
        if (leader === 6) offsets.push(-1.32, 1.32, -1.85, 1.85);
        return offsets
          .map((s) => x + s * radius)
          .find(
            (cx) =>
              cx >= radius &&
              cx <= w - radius &&
              (cx - radius >= controlWidth || top >= header * 0.65 + 65) &&
              !taken.some(
                (b) =>
                  (!zone || b.zone !== zone) &&
                  top < b.y + 2 &&
                  b.y - b.height < edge + 2 &&
                  Math.abs(b.x - cx) < b.r + radius + 3,
              ),
          );
      }
      let cx = position(r, height, cabinet ? 0 : compact ? 10 : 12);
      const short = cx === undefined && !cabinet;
      if (short) cx = position(nameWidth, nameHeight, 6);
      if (cx === undefined) {
        tag.hidden = true;
        return;
      }
      taken.push({ x: cx, y, r: short ? nameWidth : r, height: short ? nameHeight : height });
      tag.toggleAttribute("data-short", short);
      tag.hidden = false;
      const shift = x - cx;
      if (short) {
        const reach = shift - clamp(shift, 5 - nameWidth, nameWidth - 5);
        tag.style.setProperty("--slant", String(reach / 6));
        tag.style.setProperty("--anchor", shift - reach + "px");
      } else tag.style.setProperty("--anchor", clamp(shift, 7 - r, r - 7) + "px");
      tag.style.transform = "translate3d(" + cx + "px," + y + "px,0) translate(-50%,-100%)";
    }
    const focus = mode === "tour" ? zones[Math.floor(Math.max(0, last - tour) / 8200) % zones.length] : closeTo;
    for (const [i, { cab }] of boxes.entries()) {
      if (cab.zone === focus) place(labels[i], cab.x, cab.z + 0.71, true);
      else labels[i].hidden = true;
    }
    for (const [i, z] of zones.entries()) {
      if (focus) tags[i].hidden = true;
      else place(tags[i], z.x, z.z - 0.7, false, z);
    }
  }
  function schedule(update = true) {
    dirty ||= update;
    if (!scheduled && !document.hidden && w && h) scheduled = requestAnimationFrame(tick);
  }
  function fly(next: Pose, duration = 920) {
    tooltip.hidden = true;
    goal = next;
    fitted = false;
    if (reduced.matches) {
      pose = next;
      motion = undefined;
    } else motion = { from: pose, start: performance.now(), duration };
    schedule();
  }
  function setMode(next: Mode) {
    mode = next;
    options.mode(next);
  }
  function stop() {
    if (mode === "tour") setMode("overview");
    goal = pose;
    motion = undefined;
    previous = undefined;
    fitted = false;
    closeTo = undefined;
    schedule();
    tooltip.hidden = true;
  }
  function change(next: Mode) {
    stop();
    setMode(next);
    if (next === "tour") {
      tour = performance.now() + 1200;
      fly(row(zones[0], aspect(), 0.39), 1200);
    } else {
      fly(start(), 1350);
      fitted = true;
    }
  }
  function frame(ids: string[], auto = false) {
    closeTo = undefined;
    if (!ids.length) {
      if (previous) fly(previous, auto ? 1700 : 810);
      previous = undefined;
      return;
    }
    const items = ids.map((id) => devices.get(id)).filter((d): d is Device => !!d);
    if (!items.length) return;
    if (mode === "tour") stop();
    previous ??= goal;
    const single = items[0],
      set = [...new Set(items.map((d) => d.zone))];
    if (set.length === 1 && (single.type === "network" || items.length > 1)) closeTo = single.zone;
    fly(
      set.length > 1
        ? overview(set, aspect())
        : items.length > 1 || single.type === "network"
          ? row(single.zone, aspect())
          : front(single),
      auto ? 1950 : 900,
    );
  }
  function tourFrame(time: number) {
    const step = Math.max(0, time - tour) / 8200,
      i = Math.floor(step) % zones.length,
      t = step % 1;
    const waypoint = (n: number) => row(zones[n], aspect(), n % 2 ? -0.325 : 0.39);
    const a = waypoint(i);
    if (t < 0.32) return { ...a, yaw: a.yaw - 0.13 * smooth(t / 0.32) };
    a.yaw -= 0.13;
    return glide(a, waypoint((i + 1) % zones.length), smooth((t - 0.32) / 0.68), true);
  }
  function constrain() {
    if (mode === "walk") {
      for (const z of obstacles) {
        const dx = z.rx - Math.abs(goal.x - z.x),
          dz = z.rz - Math.abs(goal.z - z.z);
        if (dx > 0 && dz > 0) {
          if (dx < dz) goal.x += Math.sign(goal.x - z.x || 1) * dx;
          else goal.z += Math.sign(goal.z - z.z || 1) * dz;
        }
      }
    } else goal.y = clamp(goal.y, 0.67, Math.max(170, home().y * 2));
  }
  function steer() {
    if (mode === "tour") stop();
    if (motion) {
      motion = undefined;
      goal = pose;
    }
    fitted = false;
    previous = undefined;
    closeTo = undefined;
    tooltip.hidden = true;
  }
  function zoomBy(factor: number) {
    steer();
    if (mode === "walk") {
      const step = Math.log(factor) * 3.4;
      goal = { ...goal, x: goal.x - step * Math.sin(goal.yaw), z: goal.z - step * Math.cos(goal.yaw) };
    } else {
      const c = center(goal);
      goal = orbit(c.x, c.y, c.z, clamp(goal.d / factor, 1.48, home().d * 2), goal.yaw, goal.pitch, goal.fov);
    }
    constrain();
    schedule();
  }
  function tick(now: number) {
    scheduled = 0;
    const dt = clamp((now - last) / 1000, 0, 0.06);
    last = now;
    if (motion) {
      const t = clamp((now - motion.start) / motion.duration, 0, 1);
      pose = glide(motion.from, goal, smooth(t), true);
      if (t === 1) {
        motion = undefined;
        pose = goal;
      }
    } else if (mode === "tour") pose = goal = tourFrame(now);
    else {
      if (keys.size) {
        const f = Number(keys.has("w")) - Number(keys.has("s")),
          r = Number(keys.has("d")) - Number(keys.has("a"));
        const step = ((mode === "walk" ? 2.45 : 5) * dt) / Math.max(1, Math.hypot(f, r));
        goal = {
          ...goal,
          x: goal.x + step * (Math.cos(goal.yaw) * r - Math.sin(goal.yaw) * f),
          z: goal.z - step * (Math.cos(goal.yaw) * f + Math.sin(goal.yaw) * r),
        };
        constrain();
      }
      if (pose !== goal) {
        const ease = reduced.matches ? 1 : 1 - Math.exp(-dt * (drag ? 30 : 15));
        pose = glide(pose, goal, ease, false);
        if (
          Math.abs(pose.x - goal.x) +
            Math.abs(pose.z - goal.z) +
            Math.abs(pose.y - goal.y) +
            Math.abs(pose.yaw - goal.yaw) +
            Math.abs(pose.pitch - goal.pitch) <
          0.00018
        )
          pose = goal;
      }
    }
    const moving = !!(motion || mode === "tour" || keys.size || pose !== goal);
    const pulse = !!stream?.update && !paused && !reduced.matches;
    const glass = !reduced.matches && !paused;
    const refresh = dirty || moving;
    if (!refresh && glass && now - lastDraw < (pulse ? 30 : 40)) {
      schedule(false);
      return;
    }
    if (refresh) {
      cam.position.set(pose.x, pose.y, pose.z);
      cam.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
      cam.fov = pose.fov;
      cam.aspect = aspect();
      cam.near = Math.max(0.2, (pose.y - 6.2) * 0.18);
      cam.far = Math.max(360, pose.d * 3);
      cam.updateProjectionMatrix();
    }
    if (pulse) elapsed += Math.min(90, now - lastDraw);
    stream?.update?.(elapsed);
    if (glass) seconds += Math.min(0.1, (now - lastDraw) / 1000);
    lastDraw = now;
    if (refresh) hall.update(cam);
    if (refresh || pulse) renderer.render(scene, cam);
    effect.draw(renderer, cam, refresh || pulse, seconds);
    if (refresh) project();
    dirty = moving;
    if (moving || glass) schedule(false);
  }
  const events = new AbortController(),
    { signal } = events;
  reduced.addEventListener("change", () => schedule(), { signal });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoomBy(
        Math.exp(-clamp((e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1)) / 660, -0.38, 0.38)),
      );
    },
    { passive: false, signal },
  );
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button > 1) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pose, pan: e.button === 0, moved: false };
  };
  canvas.onpointermove = (e) => {
    if (!drag) {
      const hit = pick(e);
      canvas.style.cursor = hit ? "pointer" : "grab";
      tooltip.hidden = !hit;
      if (hit) {
        tooltip.textContent = options.describe(hit);
        tooltip.style.left = clamp(e.offsetX + 13, 6, Math.max(6, w - tooltip.offsetWidth - 8)) + "px";
        tooltip.style.top = Math.min(h - tooltip.offsetHeight - 6, e.offsetY + 18) + "px";
      }
      return;
    }
    if (e.pointerId !== drag.id) return;
    const p = drag.pose,
      dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    steer();
    canvas.style.cursor = "grabbing";
    if (mode === "walk")
      goal = { ...p, yaw: p.yaw - dx * 0.0036, pitch: clamp(p.pitch - dy * 0.0036, -1.2, 0.96) };
    else if (drag.pan) {
      const speed = (2 * p.d * Math.tan((p.fov * Math.PI) / 360)) / h,
        v = dy / Math.max(0.42, -Math.sin(p.pitch));
      goal = {
        ...p,
        x: p.x - (dx * Math.cos(p.yaw) + v * Math.sin(p.yaw)) * speed,
        z: p.z - (-dx * Math.sin(p.yaw) + v * Math.cos(p.yaw)) * speed,
      };
    } else {
      const c = center(p);
      goal = orbit(c.x, c.y, c.z, p.d, p.yaw - dx * 0.004, clamp(p.pitch - dy * 0.003, -1.51, -0.064), p.fov);
    }
    constrain();
    schedule();
  };
  canvas.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    const click = !drag.moved && e.button === 0;
    drag = undefined;
    canvas.style.cursor = "grab";
    if (click) {
      tooltip.hidden = true;
      options.click(pick(e));
    }
  };
  canvas.onlostpointercapture = () => {
    drag = undefined;
  };
  canvas.onpointerleave = () => {
    tooltip.hidden = true;
  };
  canvas.oncontextmenu = (e) => {
    e.preventDefault();
    options.click(pick(e), e);
  };
  canvas.onkeydown = (e) => {
    const key = e.key.toLowerCase();
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (["w", "a", "s", "d"].includes(key)) {
      e.preventDefault();
      steer();
      keys.add(key);
      schedule();
    }
    if (e.key === "Home") change("overview");
    if (e.key === "+" || e.key === "=") zoomBy(1.2);
    if (e.key === "-") zoomBy(1 / 1.2);
    if (e.key === "Escape") options.click(undefined);
  };
  canvas.onkeyup = (e) => keys.delete(e.key.toLowerCase());
  canvas.onblur = () => keys.clear();
  let hiddenAt = 0;
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) {
        hiddenAt = performance.now();
        keys.clear();
        cancelAnimationFrame(scheduled);
        scheduled = 0;
      } else {
        const dt = performance.now() - hiddenAt;
        if (motion) motion.start += dt;
        if (mode === "tour") tour += dt;
        schedule();
      }
    },
    { signal },
  );
  let resizeTimer = 0;
  function resize() {
    if (!w || !h) return;
    const frame = host.parentElement!;
    const reveal = !header && fitted && !reduced.matches && mode === "overview";
    header = frame.querySelector("header")?.offsetHeight ?? 0;
    controlWidth = (frame.querySelector<HTMLElement>("[data-room-controls]")?.offsetWidth ?? 0) + 22;
    const scale = Math.min(1.5, Math.max(1.25, devicePixelRatio), Math.sqrt(2400000 / (w * h)));
    renderer.setDrawingBufferSize(w, h, scale);
    if (fitted) {
      goal = start();
      if (reveal && header) {
        pose = orbit(0, 0.7, layout.radius * 0.08, goal.d * 1.53, goal.yaw - 0.37, -0.552, goal.fov);
        motion = { from: pose, start: performance.now(), duration: 2350 };
      } else if (!motion) pose = goal;
    }
    schedule();
  }
  const observer = new ResizeObserver(() => {
    const width = host.clientWidth,
      height = host.clientHeight;
    if (width === w && height === h) return;
    w = width;
    h = height;
    sizes.clear();
    clearTimeout(resizeTimer);
    // Resize the buffer once at the end of a sliding inspector transition.
    resizeTimer = window.setTimeout(resize, 110);
    schedule();
  });
  observer.observe(host);
  resize();
  setMode(mode);
  return {
    reset: () => change("overview"),
    zoomBy,
    frame,
    change,
    stop,
    highlight(id?: string) {
      const device = id && devices.get(id);
      marker.visible = !!device;
      if (device) {
        marker.position.set(device.x, base + slotY(device), device.z + 0.821);
        marker.scale.set(1.04, device.units * 0.058 + 0.055, 1);
      }
      schedule();
    },
    traffic(link: TrafficLink | undefined, freeze: boolean) {
      const key = link
        ? JSON.stringify([link.source, link.target, link.sourceNetworkId, link.targetNetworkId, link.severity])
        : "";
      if (signalKey === key && paused === freeze) return;
      if (signalKey !== key) {
        stream?.dispose();
        signalKey = key;
        stream = link && illuminate(scene, layout, link);
        elapsed = reduced.matches || freeze ? 970 : 0;
      }
      paused = freeze;
      schedule();
    },
    dispose() {
      events.abort();
      cancelAnimationFrame(scheduled);
      clearTimeout(resizeTimer);
      observer.disconnect();
      stream?.dispose();
      const textures = new Set<T.Texture>();
      scene.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        if (o instanceof T.InstancedMesh) o.dispose();
        o.geometry.dispose();
        if (o.material.map) textures.add(o.material.map);
        if (o.material.uniforms?.tiles) textures.add(o.material.uniforms.tiles.value);
        o.material.dispose();
      });
      for (const t of textures) t.dispose();
      hall.dispose();
      effect.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
