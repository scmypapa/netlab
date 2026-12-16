import * as T from "three";
import { V, art } from "./mesh";
import { slotY, base } from "./rack";
import type { Device, Zone, Layout } from "./model";
import type { TrafficLink } from "../trafficModel";
const glow = art(128, 128, (c, w, h) => {
  const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(0.22, "#ffffffa3");
  gradient.addColorStop(0.6, "#ffffff27");
  gradient.addColorStop(1, "#ffffff00");
  c.fillStyle = gradient;
  c.fillRect(0, 0, w, h);
});
export function rounded(points: T.Vector3[]) {
  const curve = new T.CurvePath<T.Vector3>();
  let last = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i],
      q = points[i + 1],
      r = Math.min(0.23, last.distanceTo(p) * 0.4, p.distanceTo(q) * 0.4);
    const before = p.clone().addScaledVector(last.clone().sub(p).normalize(), r);
    const after = p.clone().addScaledVector(q.clone().sub(p).normalize(), r);
    curve.add(new T.LineCurve3(last, before));
    curve.add(new T.QuadraticBezierCurve3(before, p, after));
    last = after;
  }
  curve.add(new T.LineCurve3(last, points.at(-1)));
  return curve;
}
function halo(color: string, scale: number) {
  const s = new T.Sprite(
    new T.SpriteMaterial({
      map: glow,
      color,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  s.scale.setScalar(scale);
  return s;
}
// Resolve only connections supported by the modeled ports. Never draw a shortcut
// between segments just because an observation mentions both endpoints.
function tray(a: Device, b: Device, link: TrafficLink) {
  if (a.x === b.x && a.zone === b.zone) {
    const start = slotY(a) + base + 0.025,
      end = slotY(b) + base + 0.025;
    return [
      V(a.x + 0.28, start, a.z + 0.823),
      V(a.x + 0.416, start, a.z + 0.99),
      V(b.x + 0.416, end, b.z + 0.99),
      V(b.x + 0.28, end, b.z + 0.823),
    ];
  }
  const queue = [a.zone],
    via = new Map<Zone, Zone>();
  for (const zone of queue) {
    if (zone === b.zone) break;
    for (const [next, channel] of zone.neighbors) {
      if (next === a.zone || via.has(next)) continue;
      if (
        !channel.ports.some(
          (p) =>
            p.device.type === "router" ||
            (p.device === a && (!link.sourceNetworkId || link.sourceNetworkId === p.network.id)) ||
            (p.device === b && (!link.targetNetworkId || link.targetNetworkId === p.network.id)),
        )
      )
        continue;
      via.set(next, zone);
      queue.push(next);
    }
  }
  if (a.zone !== b.zone && !via.has(b.zone)) return [];
  const run: T.Vector3[] = [];
  for (let z = b.zone; z !== a.zone;) {
    const parent = via.get(z)!;
    const channel = parent.neighbors.get(z)!;
    // Lift the signal over each connector, then descend along the inlay.
    const points = channel.from === parent ? channel.points : [...channel.points].reverse();
    const first = points[0],
      last = points.at(-1)!;
    const ramp = (start: T.Vector3, next: T.Vector3) =>
      start.clone().lerp(next, Math.min(0.35, 0.41 / start.distanceTo(next)));
    run.unshift(
      V(first.x, 0.343, first.z),
      ramp(first, points[1]),
      ...points.slice(1, -1),
      ramp(last, points.at(-2)!),
      V(last.x, 0.343, last.z),
    );
    z = parent;
  }
  function feeder(d: Device) {
    const x = d.x + 0.416,
      z = d.z + 0.99,
      h = slotY(d) + base + 0.025;
    return [V(d.x + 0.28, h, d.z + 0.823), V(x, h, z), V(x, 0.343, z)];
  }
  return [...feeder(a), ...run, ...feeder(b).reverse()].filter(
    (p, i, points) => !i || p.distanceToSquared(points[i - 1]) > 1e-6,
  );
}

const locator = art(256, 256, (ctx, w, h) => {
  ctx.translate(w / 2, h / 2);
  ctx.lineWidth = 4;
  ctx.shadowColor = "white";
  ctx.shadowBlur = 9;
  ctx.strokeStyle = "white";
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.arc(0, 0, 89, 0.08, 1.49);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 105, 0.56, 1);
    ctx.stroke();
  }
});
export const signalColor = (severity?: number) =>
  severity === 1 ? "#ff3038" : severity === 2 ? "#ffac3e" : severity ? "#65afff" : "#42e5e8";

export function illuminate(scene: T.Scene, layout: Layout, link: TrafficLink) {
  const a = layout.devices.get(link.source),
    b = layout.devices.get(link.target);
  if (!a && !b) return;
  const color = signalColor(link.severity),
    group = new T.Group();
  scene.add(group);
  const dispose = () => {
    scene.remove(group);
    group.traverse((o) => {
      if (o instanceof T.Mesh) o.geometry.dispose();
      if (o instanceof T.Mesh || o instanceof T.Sprite) o.material.dispose();
    });
  };
  const endpoint = (d: Device, c: string, to: boolean) => {
    const g = new T.Group();
    g.position.set(d.x, base + slotY(d), d.z);
    const face = new T.Mesh(
      new T.PlaneGeometry(0.95, d.units * 0.058),
      new T.MeshBasicMaterial({ color: c, transparent: true, opacity: to ? 0.63 : 0.32, depthWrite: false }),
    );
    face.position.z = 0.812;
    g.add(face);
    const led = new T.MeshBasicMaterial({ color: c });
    for (const sign of [-1, 1]) {
      const bar = new T.Mesh(new T.BoxGeometry(0.943, 0.018, 0.013), led);
      bar.position.set(0, sign * d.units * 0.029, 0.82);
      g.add(bar);
      const end = new T.Mesh(new T.BoxGeometry(0.064, d.units * 0.058, 0.043), led);
      end.position.set(sign * 0.445, 0, 0.82);
      g.add(end);
    }
    const light = halo(c, to ? 2.5 : 1.19);
    light.position.z = 0.88;
    light.material.opacity = to ? 0.52 : 0.35;
    g.add(light);
    if (to && link.severity) {
      const floor = new T.Mesh(
        new T.PlaneGeometry(3.8, 3.8),
        new T.MeshBasicMaterial({
          map: glow,
          color: c,
          transparent: true,
          blending: T.AdditiveBlending,
          depthWrite: false,
          opacity: 0.87,
        }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(d.x, 0.26, d.z + 0.91);
      const beacon = new T.Mesh(
        new T.PlaneGeometry(1.85, 1.85),
        new T.MeshBasicMaterial({
          map: locator,
          color: c,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      );
      beacon.rotation.x = -Math.PI / 2;
      beacon.position.set(d.x, 3.24, d.z);
      const flare = halo(c, 2.2);
      flare.position.set(d.x, 3.2, d.z);
      flare.material.opacity = 0.63;
      group.add(floor, beacon, flare);
    }
    group.add(g);
    return light;
  };
  if (a && a !== b) endpoint(a, "#7cdaff", false);
  const destination = b && endpoint(b, color, true);
  const points = a && b && a !== b ? tray(a, b, link) : [];
  if (!points.length) return { dispose };
  const hue = new T.Color(color),
    curve = rounded(points);
  const width = a?.zone === b?.zone ? 0.76 : 1.22;
  const path = new T.TubeGeometry(curve, 184, 0.036 * width, 7, false);
  const surface = new T.ShaderMaterial({
    uniforms: { progress: { value: 0.52 }, col: { value: hue } },
    vertexShader: `varying float t;void main(){t=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying float t;uniform vec3 col;uniform float progress;
  void main(){float a=progress-t;float energy=step(0.,a)*pow(max(0.,1.-max(a,0.)*3.1),2.);
  gl_FragColor=vec4(col*(.84+energy*2.2)+vec3(.26,.14,.062)*energy,1.);
  #include <colorspace_fragment>
  }`,
  });
  const beam = new T.Mesh(path, surface);
  group.add(beam);
  const point = new T.Mesh(
    new T.SphereGeometry(0.094 * width, 18, 12),
    new T.MeshBasicMaterial({ color: 0xfff6ef }),
  );
  const flare = halo(color, 1.76 * width);
  const tails = new T.Mesh(
    new T.TubeGeometry(curve, 184, 0.096 * width, 6, false),
    new T.ShaderMaterial({
      uniforms: surface.uniforms,
      vertexShader: surface.vertexShader,
      fragmentShader: `varying float t;uniform vec3 col;uniform float progress;void main(){float a=progress-t;gl_FragColor=vec4(col,step(0.,a)*pow(max(0.,1.-max(a,0.)*4.),2.)*.86);
  #include <colorspace_fragment>
  }`,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  );
  group.add(point, flare, tails);
  const travel = Math.max(2100, Math.min(5400, curve.getLength() * 220));
  return {
    update(t: number) {
      // Let the trailing light clear the destination before restarting the pulse.
      const u = (t / travel) % 1.33;
      surface.uniforms.progress.value = u;
      curve.getPointAt(Math.min(1, u), point.position);
      flare.position.copy(point.position);
      const strength = T.MathUtils.smoothstep(u, 0, 0.035) * (1 - T.MathUtils.smoothstep(u, 0.985, 1.04));
      point.scale.setScalar(strength);
      flare.material.opacity = strength;
      destination!.material.opacity =
        0.47 + 0.49 * T.MathUtils.smoothstep(u, 0.65, 1) * (1 - T.MathUtils.smoothstep(u, 1, 1.32));
    },
    dispose,
    path: beam,
  };
}
