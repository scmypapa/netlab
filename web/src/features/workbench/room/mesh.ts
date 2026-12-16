import * as T from "three";
export const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export function art(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!, w, h);
  const tex = new T.CanvasTexture(el);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
export function lettering(
  str: string,
  fc = "#daedff",
  bc = "",
  w = 512,
  h = 96,
  font = 'bold 58px "Segoe UI","Microsoft YaHei"',
) {
  const label = art(w, h, (c, w, h) => {
    if (bc) {
      c.fillStyle = bc;
      c.fillRect(0, 0, w, h);
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = font;
    c.fillStyle = fc;
    c.fillText(str, w / 2, h * 0.52, w * 0.96);
  });
  label.userData.sign = true;
  return label;
}
const unit = new T.BoxGeometry(),
  plane = new T.PlaneGeometry();
const tone = new T.Color();
const matrix = new T.Matrix4(),
  rot = new T.Quaternion(),
  vec = new T.Vector3();
const orient = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) =>
  new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz, "YXZ")).setPosition(x, y, z);
type Buffer = { p: number[]; c: number[]; uv: number[]; idx: number[]; map: T.Texture | null; alpha: boolean };
export type Surface = T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
export class Batch {
  private data = new Map<T.Texture | string, Buffer>();
  private signs: HTMLCanvasElement[] = [];
  frame = new T.Matrix4();
  at(x: number, y: number, z: number, ry = 0) {
    this.frame = orient(x, y, z, ry);
  }
  add(
    g: T.BufferGeometry,
    m: T.Matrix4,
    color: T.ColorRepresentation,
    map: T.Texture | null = null,
    light = false,
    alpha = false,
  ) {
    let row = null;
    if (map?.userData.sign && !alpha) {
      row = this.signs.length;
      this.signs.push(map.image);
      map = null;
    }
    const key = row !== null ? "atlas" : map || "plain";
    if (!this.data.has(key)) this.data.set(key, { p: [], c: [], uv: [], idx: [], map, alpha });
    let { p, c, uv, idx } = this.data.get(key)!;
    const { position, normal, uv: uvs } = g.attributes;
    const n = p.length / 3;
    tone.set(color);
    for (let i = 0; i < position.count; i++) {
      vec.fromBufferAttribute(position, i).applyMatrix4(m);
      p.push(vec.x, vec.y, vec.z);
      const height = Math.min(1, Math.max(0.45, 0.48 + vec.y * 0.19));
      vec.fromBufferAttribute(normal, i).transformDirection(m);
      let k = light ? 1 : (0.75 + vec.y * 0.43 + vec.x * 0.15 + vec.z * 0.12) * height;
      c.push(tone.r * k, tone.g * k, tone.b * k);
      if (row !== null)
        uv.push(
          ((row % 4) * 512 + 4 + uvs.getX(i) * 504) / 2048,
          1 - (Math.floor(row / 4) * 128 + 4 + (1 - uvs.getY(i)) * 120) / 4096,
        );
      else if (map) uv.push(uvs.getX(i), uvs.getY(i));
    }
    if (g.index) for (const k of g.index.array) idx.push(n + k);
    else for (let i = 0; i < position.count; i++) idx.push(n + i);
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: T.ColorRepresentation,
    light = false,
    ry = 0,
    rx = 0,
    rz = 0,
  ) {
    rot.setFromEuler(new T.Euler(rx, ry, rz, "YXZ"));
    matrix.compose(V(x, y, z), rot, V(w, h, d)).premultiply(this.frame);
    this.add(unit, matrix, color, null, light);
  }
  panel(
    map: T.Texture,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    ry = 0,
    rx = 0,
    color: T.ColorRepresentation = 0xffffff,
    alpha = false,
    rz = 0,
  ) {
    rot.setFromEuler(new T.Euler(rx, ry, rz, "YXZ"));
    matrix.compose(V(x, y, z), rot, V(w, h, 1)).premultiply(this.frame);
    this.add(plane, matrix, color, map, true, alpha);
  }
  tube(points: [number, number, number][], r: number, color: T.ColorRepresentation, steps = 12) {
    const g = new T.TubeGeometry(new T.CatmullRomCurve3(points.map((a) => V(...a))), steps, r, 6, false);
    this.add(g, this.frame, color);
    g.dispose();
  }
  finish(group: T.Object3D) {
    for (const [key, row] of this.data) {
      const { p, c, uv, idx, alpha } = row;
      let map = row.map;
      if (key === "atlas") {
        const h = Math.ceil(this.signs.length / 4) * 128;
        map = art(2048, h, (c) =>
          this.signs.forEach((el, i) =>
            c.drawImage(el, (i % 4) * 512 + 4, Math.floor(i / 4) * 128 + 4, 504, 120),
          ),
        );
        map.userData.sign = true;
        for (let j = 1; j < uv.length; j += 2) uv[j] = 1 - ((1 - uv[j]) * 4096) / h;
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(c, 3));
      if (map) g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      const mat = new T.MeshBasicMaterial({
        vertexColors: true,
        map: map || null,
        transparent: alpha,
        depthWrite: !alpha,
        toneMapped: false,
        forceSinglePass: true,
      });
      group.add(new T.Mesh(g, mat));
    }
    this.data.clear();
  }
}
