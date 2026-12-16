import * as T from "three";
import { Batch, art, type Surface } from "./mesh";
import type { Layout } from "./model";
import { racks } from "./rack";
import { rounded } from "./flow";
import { perimeter, bayTrim } from "./architecture";
import { floor, plinth, floorDetails } from "./floor";
// One rail with a continuous inlay. Straight spans need only two cross-sections.
const inlay = art(128, 4, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, w, 0);
  for (const [offset, col] of [
    [0, "#0c1928"],
    [0.207, "#0a3a68"],
    [0.28, "#21adf5"],
    [0.37, "#b8eaff"],
  ] as const) {
    g.addColorStop(offset, col);
    g.addColorStop(1 - offset, col);
  }
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
});
function addRail(batch: Batch, path: T.Vector3[]) {
  const points = rounded(path).getPoints(7);
  const section = [
    [-0.105, 0, 0],
    [-0.105, 0.091, 0.2],
    [-0.078, 0.13, 0.28],
    [-0.039, 0.148, 0.38],
    [0.039, 0.148, 0.62],
    [0.078, 0.13, 0.72],
    [0.105, 0.091, 0.8],
    [0.105, 0, 1],
  ];
  const coords = [],
    uv = [],
    indices = [];
  const dir = new T.Vector3();
  for (const [i, p] of points.entries()) {
    dir.subVectors(points[i + 1] || p, points[i - 1] || p).normalize();
    for (const [j, [x, y, u]] of section.entries()) {
      coords.push(p.x + dir.z * x * 0.92, y, p.z - dir.x * x * 0.92);
      uv.push(u, 0.5);
      if (!i || !j) continue;
      const k = i * section.length + j,
        a = k - section.length;
      indices.push(a - 1, k - 1, k, a - 1, k, a);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  batch.add(g, batch.frame, 0xffffff, inlay, true);
  g.dispose();
}
export function buildHall(scene: T.Scene, layout: Layout) {
  const { zones, channels } = layout;
  const skin = perimeter(scene, layout);
  scene.background = new T.Color(0x041735);
  const fog = (scene.fog = new T.Fog(0x041735, 7, 38));
  const shell = new Batch(),
    terminals = new Set();
  for (const z of zones) {
    plinth(shell, z);
    bayTrim(shell, z);
  }
  shell.at(0, 0, 0);
  for (const { points: pts } of channels) {
    addRail(shell, pts);
    for (const p of [pts[0], pts.at(-1)!]) {
      const key = p.x + "," + p.z;
      if (terminals.has(key)) continue;
      terminals.add(key);
      shell.box(p.x, 0.146, p.z, 0.28, 0.292, 0.33, 0x277db5);
      shell.box(p.x, 0.3, p.z, 0.19, 0.016, 0.2, 0xb9f9ff, true);
    }
  }
  shell.finish(scene);
  for (const o of scene.children)
    if (o instanceof T.Mesh && o.material.transparent && o.material.map)
      o.material.blending = T.AdditiveBlending;
  const mirrors = floorDetails(scene, zones);
  const ground = floor(scene, layout.radius);
  const banks = zones.map((z) => {
    const group = new T.Group(),
      details = new T.Group();
    racks(group, details, z.cabinets);
    scene.add(group, details);
    return { z, details };
  });
  return {
    ground,
    dispose: () => skin.dispose(),
    update(cam: T.PerspectiveCamera) {
      const lens = Math.tan((cam.fov * Math.PI) / 360);
      for (const { z, details } of banks) {
        const distance = Math.hypot(
          Math.max(0, Math.abs(cam.position.x - z.x) - z.width / 2),
          cam.position.z - z.z,
          cam.position.y - 1.5,
        );
        details.visible = distance * lens < (details.visible ? 10 : 9);
      }
      const scale = T.MathUtils.smoothstep(cam.position.y, 3, 16);
      const distanceToFloor = Math.hypot(cam.position.x, cam.position.z) - layout.radius;
      fog.near = 7 + Math.max(distanceToFloor, Math.max(39, cam.position.y * 1.65) * scale);
      fog.far = fog.near + 37 + 41 * scale;
      for (const face of mirrors.children as Surface[]) face.material.opacity = 0.81 - 0.08 * scale;
      ground.position.set(Math.round(cam.position.x / 10) * 10, 0, Math.round(cam.position.z / 10) * 10);
    },
  };
}
