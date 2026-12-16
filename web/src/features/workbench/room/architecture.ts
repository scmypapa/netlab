import { bankSkin } from "./rack";
import * as T from "three";
import { art, Batch } from "./mesh";
import type { Layout, Zone } from "./model";
import type { Surface } from "./mesh";

const pi = Math.PI;
// Structural equipment is neutral. Only selectable equipment carries a network colour.
const louver = art(384, 768, (c, w, h) => {
  c.fillStyle = "#0a101a";
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++) {
    const y = i * 192;
    const gradient = c.createLinearGradient(0, y, 0, y + 192);
    gradient.addColorStop(0, "#0a111c");
    gradient.addColorStop(0.23, "#202d3c");
    gradient.addColorStop(1, "#0e1823");
    c.fillStyle = gradient;
    c.fillRect(0, y, w, 188);
    for (let j = 0; j < 14; j++) {
      c.fillStyle = "#070d14";
      c.fillRect(9, y + 6 + j * 13, 366, 8);
      c.fillStyle = "#405268";
      c.fillRect(9, y + 13 + j * 13, 366, 1.5);
    }
    for (const x of [4, 184, 372]) {
      c.fillStyle = "#111e2c";
      c.fillRect(x, y, 8, 191);
      c.fillStyle = "#35495d";
      c.fillRect(x, y, 2, 191);
    }
    c.fillStyle = "#435060";
    c.fillRect(2, y + 1, w - 4, 2);
  }
});
const linen = art(512, 512, (c, w, h) => {
  c.fillStyle = "#101921";
  c.fillRect(0, 0, w, h);
  for (let y = 0; y < 512; y += 64) {
    const g = c.createLinearGradient(0, y, 0, y + 57);
    g.addColorStop(0, "#32455a");
    g.addColorStop(0.08, "#152130");
    g.addColorStop(0.8, "#1d2a39");
    g.addColorStop(1, "#121a26");
    c.fillStyle = g;
    c.fillRect(0, y, w, 60);
    for (let x = 4; x < 512; x += 65) {
      c.fillStyle = "#0a121c";
      c.fillRect(x, y, 3, 60);
    }
  }
});
const bloom = art(256, 128, (c, w, h) => {
  c.scale(w / 2, h / 2);
  const g = c.createRadialGradient(1, 1, 0, 1, 1, 1);
  g.addColorStop(0, "#ffffffbd");
  g.addColorStop(0.29, "#ffffff49");
  g.addColorStop(1, "#ffffff00");
  c.fillStyle = g;
  c.fillRect(0, 0, 2, 2);
});
function instances(parent: T.Group, batch: Batch, coords: [number, number, number?][]) {
  const kit = new T.Group();
  batch.finish(kit);
  const bounds = new T.Box3().setFromObject(kit);
  const matrices = coords.map(([x, z, a = 0]) => new T.Matrix4().makeRotationY(a).setPosition(x, 0, z));
  const boxes = matrices.map((m) => bounds.clone().applyMatrix4(m));
  const instances = new T.InstancedBufferAttribute(new Float32Array(coords.length * 16), 16).setUsage(
    T.DynamicDrawUsage,
  );
  const meshes = (kit.children as Surface[]).map(({ geometry, material }) => {
    const object = new T.InstancedMesh(geometry, material, coords.length);
    object.instanceMatrix = instances;
    object.frustumCulled = false;
    if (material.map === bloom) material.blending = T.AdditiveBlending;
    if (material.map === groundShade) material.fog = false;
    parent.add(object);
    return object;
  });
  // All materials of one kit have the same transforms. Pack them only when visibility changes.
  const indices: number[] = [];
  return (frustum: T.Frustum) => {
    let count = 0,
      changed = false;
    for (let i = 0; i < boxes.length; i++) {
      if (!frustum.intersectsBox(boxes[i])) continue;
      if (indices[count] !== i) {
        indices[count] = i;
        matrices[i].toArray(instances.array, count * 16);
        changed = true;
      }
      count++;
    }
    if (changed) instances.needsUpdate = true;
    for (const mesh of meshes) mesh.count = count;
  };
}
const groundShade = art(256, 256, (c, w, h) => {
  const image = c.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const x = Math.abs((i % w) / w - 0.5),
      y = Math.abs(Math.floor(i / w) / h - 0.5);
    const d = Math.hypot(Math.max(0, x - 0.322) * 6.1, Math.max(0, y - 0.199) * 3.2);
    image.data[4 * i + 3] = 195 * Math.max(0, 1 - d) ** 2;
  }
  c.putImageData(image, 0, 0);
});
// Fade the repeating trusses into the background before the next tile enters view.
function ceilingHaze(shader: T.WebGLProgramParametersWithUniforms) {
  shader.vertexShader =
    "varying vec3 eyeToBeam;\n" +
    shader.vertexShader.replace(
      "#include <project_vertex>",
      "#include <project_vertex>\n eyeToBeam = mvPosition.xyz;",
    );
  shader.fragmentShader =
    "varying vec3 eyeToBeam;\n" +
    shader.fragmentShader.replace(
      "#include <fog_fragment>",
      `
  float distanceFade = smoothstep(10., 20., length(eyeToBeam));
  float heightFade = smoothstep(3.85, 5.08, abs(cameraPosition.y));
  float fade = 1. - (1. - heightFade) * (1. - distanceFade);
  #ifdef OPAQUE
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fade);
  #else
    gl_FragColor.a *= 1. - fade;
  #endif`,
    );
}
function trusses(scene: T.Group) {
  const b = new Batch(),
    box = b.box.bind(b),
    panel = b.panel.bind(b);
  // Structural grid, insulated pipework, suspended linear luminaires.
  const w = 7.8;
  panel(linen, 0, 6.06, 0, w, w, 0, pi / 2);
  for (const side of [-1, 1]) {
    for (const z of [-3.42, 0, 3.42]) {
      box(side * 2.05, 5.68, z, 0.044, 0.76, 0.043, 0x8e9fab);
      box(side * 3.5, 5.68, z, 0.044, 0.76, 0.043, 0x5c7385);
      box(side * 2.77, 5.29, z, 1.69, 0.082, 0.085, 0x455970);
      box(side * 2.77, 5.34, z, 1.69, 0.013, 0.096, 0x798796);
    }
    box(side * 2.36, 5.55, 0, 0.5, 0.35, w, 0x495865);
    box(side * 2.36, 5.365, 0, 0.44, 0.014, w, 0x192736);
    for (const x of [2.095, 2.62]) box(side * x, 5.53, 0, 0.019, 0.367, w, 0x6c7d89);
    for (let j = 0; j < 3; j++) {
      const x = side * (2.84 + j * 0.27),
        r = j === 0 ? 0.127 : 0.098;
      const cylinder = new T.CylinderGeometry(r, r, w, 10);
      cylinder.rotateX(pi / 2);
      cylinder.translate(x, 5.48, 0);
      b.add(cylinder, b.frame, [0x657d8f, 0x435d6a, 0x215496][j]);
      cylinder.dispose();
    }
    const x = side * 1.25;
    box(x, 5.63, 0, 0.42, 0.23, w, 0x223346);
    box(x, 5.47, 0, 0.31, 0.143, w, 0x060d19);
    for (const s of [-1, 1]) {
      box(x + s * 0.133, 5.384, 0, 0.027, 0.057, w, 0x617686);
      box(x + s * 0.116, 5.367, 0, 0.016, 0.016, w, 0x7da8cb, true);
    }
    for (let i = -1; i < 2; i++) {
      box(x, 5.365, i * 2.6, 0.182, 0.027, 2.34, 0xc7e3f1, true);
      panel(bloom, x, 5.34, i * 2.6, 1.27, 4.78, 0, pi / 2, 0x239dff, true);
    }
  }
  box(0, 5.875, 0, w, 0.32, 0.135, 0x364454);
  box(0, 5.708, 0, w, 0.04, 0.258, 0x21304a);
  box(0, 5.66, 0, 0.395, 0.28, w, 0x102031);
  for (const x of [-0.18, 0.18]) box(x, 5.5, 0, 0.052, 0.064, w, 0x53657a);
  for (let i = 0; i < 30; i++) box(0, 5.505, (i - 14.5) * 0.26, 0.34, 0.027, 0.062, 0x314157);
  const slots: [number, number][] = [];
  for (let i = -3; i <= 3; i++)
    for (let j = -3; j <= 3; j++) if (i * i + j * j <= 13) slots.push([i * w, j * w]);
  const visible = instances(scene, b, slots);
  for (const mesh of scene.children as Surface[]) mesh.material.onBeforeCompile = ceilingHaze;
  return visible;
}
function stanchions(scene: T.Group, { extent, obstacles }: Layout) {
  const b = new Batch(),
    box = b.box.bind(b);
  b.panel(groundShade, 0, 0.005, 0, 1.97, 3.23, 0, -pi / 2, 0x000000, true);
  box(0, 0.18, 0, 1.13, 0.36, 1.25, 0x253241);
  box(0, 2.95, 0, 0.8, 5.56, 0.79, 0x2c4050);
  for (const s of [-1, 1]) {
    box(0.38 * s, 2.95, 0, 0.15, 5.8, 0.94, 0x24384b);
    box(0.405 * s, 2.95, 0.458 * s, 0.067, 5.43, 0.052, 0x7b8c95);
    box(0, 2.9, 0.402 * s, 0.55, 5.17, 0.037, 0x131e2a);
    box(0, 2.91, 0.439 * s, 0.143, 3.7, 0.045, 0x21ccff, true);
    b.panel(bloom, 0, 2.91, 0.47 * s, 1, 5.33, s < 0 ? pi : 0, 0, 0x038bff, true);
    box(0, 4.98, 0.44 * s, 0.545, 0.232, 0.1, 0x455b70);
    box(0, 0.53, 0.45 * s, 0.73, 0.39, 0.13, 0x192637);
    for (let j = -2; j < 3; j++)
      box(j * 0.13, 0.53, 0.525 * s, 0.054, 0.19, 0.01, 0xe19541, false, 0, 0, -0.46);
    box(s * 0.71, 5.79, 0, 1.7, 0.305, 0.59, 0x566372);
    box(s * 0.77, 5.18, 0, 1.69, 0.211, 0.34, 0x394d5f, false, 0, 0, s * 0.87);
  }
  const positions: [number, number, number?][] = [];
  for (let i = -3; i <= 3; i++)
    for (let j = -3; j <= 3; j++) {
      const x = i * 9.6 + 4.8,
        z = j * 10.2 - 2.65;
      if (x > extent.x0 - 1.4 && x < extent.x1 + 1.4 && z > extent.z0 - 2.1 && z < extent.z1 + 9) continue;
      positions.push([x, z]);
      obstacles.push({ x, z, rx: 0.85, rz: 0.9 });
    }
  return instances(scene, b, positions);
}
// One instanced mesh for all background banks. Only active banks have a label or a hit target.
function districts(scene: T.Scene, { zones, laneX: dx, laneZ: dz, extent, obstacles }: Layout) {
  const geo = new T.BoxGeometry();
  const { uv, normal } = geo.attributes;
  for (let i = 0; i < uv.count; i++) {
    const face = normal.getY(i) === 1 ? 2 : Math.abs(normal.getZ(i)) === 1 ? 0 : 1;
    uv.setX(i, (face + uv.getX(i) * 0.98 + 0.01) / 3);
  }
  const occupied = new Set(zones.map((z) => Math.round(z.x / dx) + ":" + Math.round(z.z / dz)));
  const transforms: T.Matrix4[] = [],
    colors: T.Color[] = [];
  const shade = new Batch();
  for (let i = Math.floor(extent.x0 / dx) - 2; i <= Math.ceil(extent.x1 / dx) + 2; i++)
    for (let j = Math.floor(extent.z0 / dz) - 3; j <= Math.ceil(extent.z1 / dz) + 3; j++) {
      if (occupied.has(i + ":" + j) || occupied.has(i + ":" + (j - 1))) continue;
      let seed = Math.imul(i + 43, 73856093) ^ Math.imul(j + 47, 19349663);
      const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
      const outside =
        i * dx < extent.x0 - 3 || i * dx > extent.x1 + 3 || j * dz < extent.z0 - 2 || j * dz > extent.z1 + 2;
      const rows = outside ? 3 : rand() < 0.52 ? 1 : 2;
      const side = rand() > 0.55;
      for (let row = 0; row < rows; row++) {
        const count = 2 + Math.floor(rand() * (side ? 3 : 5));
        const x = i * dx + (side ? (row - (rows - 1) / 2) * 2.45 : rand() * 1.45 - 0.72);
        const z = j * dz + (side ? 0 : (row - (rows - 1) / 2) * 1.96);
        const scale = 0.74 + rand() * 0.22,
          size = count * scale,
          width = side ? 1.24 : size,
          depth = side ? size : 1.24;
        const h = (outside ? 2.6 : 1.65) * scale * (0.79 + rand() * 0.42);
        const tint = new T.Color(0x4492ed).multiplyScalar(0.28 + 0.32 * rand());
        for (let k = 0; k < count; k++) {
          const shift = (k - (count - 1) / 2) * scale;
          const m = new T.Matrix4().makeRotationY(side ? pi / 2 : 0);
          m.scale(new T.Vector3(scale * 0.99, h, 1.24)).setPosition(
            x + (side ? 0 : shift),
            h / 2,
            z + (side ? shift : 0),
          );
          transforms.push(m);
          colors.push(tint);
        }
        obstacles.push({ x, z, rx: width / 2 + 0.2, rz: depth / 2 + 0.2 });
        shade.panel(groundShade, x, 0.005, z, width * 1.55, depth * 2.45, 0, -pi / 2, 0x000000, true);
      }
    }
  const blocks = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ map: bankSkin() }), transforms.length);
  transforms.forEach((m, i) => {
    blocks.setMatrixAt(i, m);
    blocks.setColorAt(i, colors[i]);
  });
  const district = new T.Group();
  shade.finish(district);
  district.add(blocks);
  scene.add(district);
  return blocks.material;
}

export function infrastructure(scene: T.Scene, layout: Layout) {
  const overhead = new T.Group(),
    ground = new T.Group();
  const blocks = districts(scene, layout);
  const ceiling = trusses(overhead),
    posts = stanchions(ground, layout);
  const view = new T.Frustum(),
    clip = new T.Matrix4();

  const near = new T.Color(0x568de5),
    distant = new T.Color(0x4a73bd);
  scene.add(overhead, ground);
  return (cam: T.PerspectiveCamera) => {
    const y = cam.position.y;
    overhead.visible = y < 5.08;
    const focus = T.MathUtils.smoothstep(y, 4.4, 12);
    blocks.color.setScalar(1.95 - 0.95 * focus);
    cam.updateMatrixWorld();
    clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    view.setFromProjectionMatrix(clip);
    posts(view);
    if (overhead.visible) {
      overhead.position.set(Math.round(cam.position.x / 7.8) * 7.8, 0, Math.round(cam.position.z / 7.8) * 7.8);
      overhead.updateMatrix();
      ceiling(view.setFromProjectionMatrix(clip.multiply(overhead.matrix)));
    }
    const fraction = T.MathUtils.smoothstep(y, 4, 15);
    for (const item of ground.children as Surface[]) item.material.color.lerpColors(near, distant, fraction);
  };
}

// A soft backlight and narrow shafts share one texture for the whole hall.
const wash = art(512, 256, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#fff0");
  g.addColorStop(0.67, "#fff4");
  g.addColorStop(1, "#fff0");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 32; i++) {
    c.fillStyle = i % 5 ? "#ffffff0b" : "#ffffff18";
    c.fillRect((i * 73) % w, 0, 3 + ((i * 23) % 11), h);
  }
  c.globalCompositeOperation = "destination-in";
  c.translate(w / 2, h / 2);
  c.scale(w / 2, h / 2);
  const fade = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  fade.addColorStop(0, "#fff");
  fade.addColorStop(1, "#fff0");
  c.fillStyle = fade;
  c.fillRect(-1, -1, 2, 2);
});
export function bayTrim(b: Batch, z: Zone) {
  const w = z.width + 1.13,
    color = z.color;
  const box = b.box.bind(b),
    panel = b.panel.bind(b);
  b.at(z.x, 0, z.z);
  panel(wash, 0, 3, -0.84, w * 1.7, 6.8, 0, 0, color, true);
  panel(bloom, 0, 3.12, 0.82, w * 1.27, 0.78, 0, 0, color, true);
  panel(bloom, 0, 0.14, 1.31, w * 1.4, 0.52, 0, 0, color, true);
  for (const dir of [-1, 1]) {
    const sideX = dir * (z.width / 2 + 0.051);
    box(sideX, 1.694, 0, 0.128, 2.886, 1.42, 0x101c29);
    box(sideX, 1.52, 0.744, 0.111, 2.48, 0.067, 0x304557);
    box(sideX, 1.63, 0.783, 0.062, 2.395, 0.011, color, true);
    for (const y of [0.55, 2.72]) box(sideX, y, 0.796, 0.031, 0.148, 0.015, 0xf7feff, true);
    panel(bloom, sideX, 1.625, 0.82, 1.02, 3.75, 0, 0, color, true);
    panel(louver, sideX + dir * 0.074, 1.655, 0, 1.16, 2.47, (dir * pi) / 2, 0, 0x87caff);
    for (let j = 0; j < 3; j++) {
      box(sideX + dir * 0.081, 0.52 + j * 0.795, 0, 0.029, 0.027, 1.19, 0x536678);
      box(sideX + dir * 0.093, 0.52 + j * 0.795, -0.482, 0.012, 0.021, 0.151, 0x93a7b8);
    }
    for (const k of [-1, 1]) {
      box(sideX + dir * 0.069, 1.68, k * 0.618, 0.035, 2.684, 0.043, 0x576779);
    }
    box(sideX + dir * 0.082, 2.901, 0, 0.026, 0.033, 1.145, color, true);
  }
  const air = w - 0.91;
  box(0, 3.119, 0.693, air, 0.102, 0.174, 0x1a283c);
  box(0, 3.127, 0.79, air - 0.056, 0.045, 0.014, color, true);
  for (const c of z.cabinets) {
    const dx = c.x - z.x;
    for (const sign of [-1, 1]) box(dx + 0.53 * sign, 3.117, 0, 0.027, 0.022, 1.38, color, true);
    box(dx, 3.084, 0.79, 0.859, 0.037, 0.023, 0xd1f3ff, true);
    panel(bloom, dx, 3.04, 0.816, 1.48, 0.256, 0, 0, color, true);
  }
}
