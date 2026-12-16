import { MathUtils } from "three";
import { V } from "./mesh";
import type { Zone, Device } from "./model";
import { base, slotY } from "./rack";

export function orbit(x: number, y: number, z: number, d: number, yaw: number, pitch: number, fov: number) {
  return {
    x: x + Math.sin(yaw) * d * Math.cos(pitch),
    y: y - d * Math.sin(pitch),
    z: z + Math.cos(yaw) * d * Math.cos(pitch),
    yaw,
    pitch,
    fov,
    d,
  };
}
export type Pose = ReturnType<typeof orbit>;
export const center = (p: Pose) =>
  V(
    p.x - Math.sin(p.yaw) * p.d * Math.cos(p.pitch),
    p.y + p.d * Math.sin(p.pitch),
    p.z - Math.cos(p.yaw) * p.d * Math.cos(p.pitch),
  );

export function overview(set: Zone[], aspect: number) {
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const z of set) {
    x0 = Math.min(x0, z.x - z.width / 2 - 0.38);
    x1 = Math.max(x1, z.x + z.width / 2 + 0.38);
    z0 = Math.min(z0, z.z - 1.18);
    z1 = Math.max(z1, z.z + 1.28);
  }
  const x = (x0 + x1) / 2,
    z = (z0 + z1) / 2;
  const wide = set.length > 3;
  const yaw = wide ? 0.108 : 0.24,
    pitch = wide ? -0.715 : -0.615,
    fov = wide ? 27 : 32;
  const lens = Math.tan((fov * Math.PI) / 360);
  let distance = 6;
  for (const o of set)
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const a = o.x - x + i * (o.width / 2 + 0.33),
          b = o.z - z + j * 1.15;
        const u = a * Math.cos(yaw) - b * Math.sin(yaw),
          depth = a * Math.sin(yaw) + b * Math.cos(yaw);
        const v = Math.abs(depth * Math.sin(pitch)) + 1.65 * Math.cos(pitch);
        distance = Math.max(
          distance,
          depth * Math.cos(pitch) +
            Math.max(v / (lens * (wide ? 0.756 : 0.69)), Math.abs(u) / (aspect * lens * 0.886)),
        );
      }
  return orbit(x, wide ? 2 : 1.43, z, distance, yaw, pitch, fov);
}
export function row(z: Zone, aspect: number, yaw = 0.085) {
  const d = Math.max(6, (z.width + 1.3) / (0.75 * aspect));
  return orbit(z.x, 1.68, z.z, d, yaw, -0.18, 51);
}
export function front(d: Device) {
  return orbit(d.x, base + slotY(d), d.z + 0.72, 2.28, 0.03, -0.085, 53);
}
export const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export function glide(a: Pose, b: Pose, t: number, lift: boolean) {
  const lerp = (v: number, w: number) => MathUtils.lerp(v, w, t);
  const angle = b.yaw - a.yaw;
  const p = {
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    z: lerp(a.z, b.z),
    d: lerp(a.d, b.d),
    pitch: lerp(a.pitch, b.pitch),
    yaw: a.yaw + Math.atan2(Math.sin(angle), Math.cos(angle)) * t,
    fov: lerp(a.fov, b.fov),
  };
  const span = Math.hypot(a.x - b.x, a.z - b.z);
  if (lift && Math.min(a.y, b.y) < 4.2 && span > 4.1) {
    const rise =
      4 * t * (1 - t) * Math.min(10, span * 0.37, Math.max(a.y, b.y) < 4.7 ? Math.max(0, 4.68 - p.y) : 10);
    p.y += rise;
    p.pitch -= Math.atan2(rise, p.d) * 0.72;
  }
  return p;
}
