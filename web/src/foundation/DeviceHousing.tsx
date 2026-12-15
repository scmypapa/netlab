import type { ReactNode } from "react";
type Vector = [number, number, number];
export interface Camera {
  yaw: number;
  pitch: number;
}
export const defaultCamera: Camera = { yaw: 45, pitch: 29 };

// One shared orthographic camera, including the full-screen device viewer.
// Depth orders independent objects. Local x/y/z axes are right/forward/up.
export function projection({ yaw, pitch }: Camera) {
  const a = (yaw * Math.PI) / 180,
    b = (pitch * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    elevation = Math.sin(b),
    vertical = Math.cos(b);
  return ([x, y, z]: Vector) => {
    const depth = x * s + y * c;
    return {
      x: x * c - y * s,
      y: depth * elevation - z * vertical,
      depth: depth * vertical + z * elevation,
    };
  };
}

// Project the panel coordinate frame once. Entire engravings, grilles and
// port groups then turn together without rebuilding their individual paths.
export function panelMatrix(
  project: ReturnType<typeof projection>,
  origin: Vector,
  u: Vector,
  v: Vector,
) {
  const o = project(origin),
    p = project(u),
    q = project(v);
  if (p.x * q.y - p.y * q.x < 0.003) return;
  return (
    "matrix(" +
    [p.x, p.y, q.x, q.y, o.x, o.y].map((n) => +n.toFixed(5)).join(" ") +
    ")"
  );
}

type Position = ReturnType<typeof projection>;
type Finish = "blue" | "rack" | "steel" | "shoe";
type Panel = {
  front: string;
  back: string;
  side: string;
  top?: string;
};
export type Housing = {
  w: number;
  d: number;
  h: number;
  z: number;
  corner: number;
  lip: number;
  finish: Finish;
  skin?: Panel;
};
const trim = {
  blue: ["#052965", "#0756b3", "#147be6", "#72c6ff", "#dcf7ff"],
  rack: ["#080f1d", "#142136", "#3b536b", "#788fa5", "#a5b8ce"],
  steel: ["#0b2342", "#1a385f", "#47678e", "#80a9db", "#d8ecff"],
  shoe: ["#050e19", "#0c1727", "#192c42", "#314765", "#6b85a2"],
};
// A bevel is narrower than a panel, but its highlight should still travel
// continuously. Quantize only the light, never the camera. Precomputing the
// two ramps per finish keeps color parsing out of pointer movement.
function ramp(dark: string, bright: string) {
  const low = parseInt(dark.slice(1), 16),
    high = parseInt(bright.slice(1), 16);
  const colors = Array.from({ length: 33 }, (_, index) => {
    const t = index / 32;
    const weight = t * t * (3 - 2 * t);
    return (
      "rgb(" +
      [16, 8, 0]
        .map((shift) =>
          Math.round(
            ((low >> shift) & 255) * (1 - weight) +
              ((high >> shift) & 255) * weight,
          ),
        )
        .join(",") +
      ")"
    );
  });
  return (light: number) =>
    colors[Math.max(0, Math.min(32, Math.round(16 + light * 64)))];
}
function highlights(key: Finish) {
  const palette = trim[key];
  return {
    edge: ramp(palette[2], palette[3]),
    lip: ramp(palette[3], palette[4]),
  };
}
const gleam = {
  blue: highlights("blue"),
  steel: highlights("steel"),
  rack: highlights("rack"),
  shoe: highlights("shoe"),
};

const part = (n: number) => +n.toFixed(4);
const pt = (p: ReturnType<Position>) => part(p.x) + "," + part(p.y);
const ring = (w: number, d: number, c: number, z: number): Vector[] => {
  const x = w / 2,
    y = d / 2;
  return [
    [-x + c, -y, z],
    [x - c, -y, z],
    [x, -y + c, z],
    [x, y - c, z],
    [x - c, y, z],
    [-x + c, y, z],
    [-x, y - c, z],
    [-x, -y + c, z],
  ];
};

// All objects sharing a camera use the same projected panel frames.
// Artwork stays in SVG definitions while the camera moves.
export function DeviceHousing({
  id,
  camera,
  parts,
}: {
  id: string;
  camera: Camera;
  parts: Housing[];
}) {
  const project = projection(camera);
  const slabs = parts.map((part, i) => (
    <Case key={i} id={id} part={part} camera={camera} project={project} />
  ));
  const footprint = parts[0];
  return (
    <>
      {/* Soft contact uses four shallow, nested footprint projections instead of
        a per-frame full-model blur. The turntable owns the larger soft shadow. */}
      {[3.8, 1.8, 0.7, 0].map((s, i) => (
        <polygon
          key={s}
          points={ring(footprint.w + s, footprint.d + s, 1 + s * 0.5, 0)
            .map((p) => pt(project(p)))
            .join(" ")}
          transform={
            "translate(" + (0.36 + s * 0.15) + " " + (0.2 + s * 0.16) + ")"
          }
          fill="#041121"
          opacity={[0.055, 0.11, 0.24, 0.52][i]}
        />
      ))}
      {slabs}
    </>
  );
}

function Case({
  id,
  part: spec,
  project,
  camera,
}: {
  id: string;
  part: Housing;
  project: Position;
  camera: Camera;
}) {
  const { w, d, h, z, corner: c, lip: b, finish, skin } = spec;
  const colors = trim[finish];
  const a = (camera.yaw * Math.PI) / 180,
    x = Math.sin(a),
    y = Math.cos(a);
  const sx = x >= 0 ? 1 : -1,
    sy = y >= 0 ? 1 : -1;
  const lower = ring(w, d, c, z).map(project),
    upper = ring(w, d, c, z + h - b).map(project),
    cap = ring(w - b * 2, d - b * 2, Math.max(0.15, c - b * 0.55), z + h).map(
      project,
    );
  const sides: ReactNode[] = [];
  const face = (
    start: Vector,
    u: Vector,
    v: Vector,
    label: string,
    glaze = 0,
  ) => {
    const m = panelMatrix(project, start, u, v);
    if (!m) return null;
    return (
      <g transform={m}>
        <use href={"#" + id + "-" + label} />
        {glaze > 0.015 && (
          <use href={"#" + id + "-" + label + "-glaze"} opacity={glaze} />
        )}
      </g>
    );
  };
  // Each chamfered ring is convex. Reject every face pointing away; the
  // remaining facets share an edge and need no per-pointer depth sort.
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const dx = upper[j].x - upper[i].x;
    const slope = ((i - 2) * Math.PI) / 4;
    const intensity = Math.cos(slope - a) * -0.25 + Math.sin(slope + a) * 0.4;
    if (dx < -0.0001) {
      const edge = i % 2 ? gleam[finish].edge(intensity) : colors[1];
      sides.push(
        <polygon
          key={i}
          fill={edge}
          stroke={edge}
          strokeWidth=".065"
          points={[lower[i], lower[j], upper[j], upper[i]].map(pt).join(" ")}
        />,
      );
    }
    const vx = cap[i].x - upper[i].x,
      vy = cap[i].y - upper[i].y;
    const cross = dx * vy - (upper[j].y - upper[i].y) * vx;
    if (cross > 0)
      sides.push(
        <polygon
          key={8 + i}
          points={[upper[i], upper[j], cap[j], cap[i]].map(pt).join(" ")}
          fill={gleam[finish].lip(intensity - 0.08)}
          stroke={colors[3]}
          strokeWidth=".035"
        />,
      );
  }
  const reflect = (normal: number) =>
    Math.max(0, 1 - Math.abs(Math.abs(normal) - 0.58) * 2.35) * 0.42;
  return (
    <g>
      {sides}
      <polygon
        points={cap.map(pt).join(" ")}
        fill={skin && !skin.top ? colors[0] : colors[2]}
        stroke={colors[3]}
        strokeWidth=".08"
      />
      {skin && (
        <>
          {face(
            [(-sy * w) / 2, (sy * d) / 2, z + h],
            [sy, 0, 0],
            [0, 0, -1],
            sy > 0 ? skin.front : skin.back,
            reflect(y),
          )}
          {face(
            [(sx * w) / 2, (sx * d) / 2, z + h],
            [0, -sx, 0],
            [0, 0, -1],
            skin.side,
            reflect(x),
          )}
          {skin.top &&
            face(
              [-w / 2, -d / 2, z + h],
              [1, 0, 0],
              [0, 1, 0],
              skin.top,
              reflect(y),
            )}
        </>
      )}
    </g>
  );
}
