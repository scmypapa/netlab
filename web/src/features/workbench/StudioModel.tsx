import { memo, type ReactNode } from "react";
import {
  type Camera,
  projection,
  panelMatrix,
  housingSize,
} from "./AssetModels";
import { EquipmentSurfaces } from "./EquipmentSurfaces";

export type PrecisionKind = "container" | "vm";
type Vector = [x: number, y: number, z: number];
type Position = ReturnType<typeof projection>;
type Finish = "blue" | "rack" | "steel" | "shoe";
type Panel = {
  front: string;
  back: string;
  side: string;
  far?: string;
  top?: string;
};
type Housing = {
  w: number;
  d: number;
  h: number;
  z: number;
  corner: number;
  lip: number;
  finish: Finish;
  skin?: Panel;
};
const cargo: Housing[] = [
  { w: 68.2, d: 34.6, h: 2.5, z: 0, corner: 0.8, lip: 0.22, finish: "shoe" },
  {
    ...housingSize.container,
    h: housingSize.container.h - 2,
    z: 2,
    corner: 0.75,
    lip: 0.36,
    finish: "blue",
    skin: {
      front: "wall",
      back: "utility",
      side: "doors",
      far: "stern",
      top: "canopy",
    },
  },
];
const rack: Housing[] = [
  { w: 68.4, d: 42.8, h: 2.6, z: 0, corner: 1, lip: 0.25, finish: "shoe" },
  ...[0, 1, 2].map((n): Housing => ({
    ...housingSize.vm,
    h: 12.25,
    z: 2.25 + 12.75 * n,
    corner: 0.95,
    lip: 0.34,
    finish: n === 2 ? "steel" : "rack",
    skin: {
      front: n === 2 ? "controller" : "compute",
      back: "rear",
      side: n === 2 ? "alloyPanel" : "graphitePanel",
      top: n === 2 ? "cover" : undefined,
    },
  })),
];
const trim = {
  blue: ["#102a54", "#163d79", "#2e69b7", "#7ab9ff", "#e9f6ff"],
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

/**
 * Only the selected device receives a studio model. The authored panel artwork
 * is immutable. Turn the assembly by transforming UV planes, not by rebuilding
 * thousands of individual fasteners, vents, drive sleds and mesh perforations.
 */
export const StudioModel = memo(function StudioModel({
  id,
  camera,
  kind,
}: {
  id: string;
  camera: Camera;
  kind: PrecisionKind;
}) {
  const project = projection(camera);
  const parts = kind === "vm" ? rack : cargo;
  const slabs = parts.map((part, i) => (
    <Case key={i} id={id} part={part} camera={camera} project={project} />
  ));
  const footprint = parts[0];
  return (
    <>
      <defs>
        <EquipmentSurfaces id={id} kind={kind} />
      </defs>
      <g data-craft={kind}>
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
      </g>
    </>
  );
});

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
            sx > 0 ? skin.side : (skin.far ?? skin.side),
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
