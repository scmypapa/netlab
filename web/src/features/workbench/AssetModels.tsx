import { memo } from "react";
import type { TopologyData } from "./topology";

export type DeviceKind = Exclude<TopologyData["kind"], "network">;
type XYZ = [number, number, number];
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
  return ([x, y, z]: XYZ) => {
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
  origin: XYZ,
  u: XYZ,
  v: XYZ,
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

export const housingSize = {
  container: { w: 70, d: 36, h: 39 },
  vm: { w: 72, d: 46, h: 40 },
  router: { w: 70, d: 43, h: 21 },
  external: { w: 56, d: 41, h: 31 },
} as const;
export function modelRef(id: string, kind: DeviceKind, selected: boolean) {
  return "#" + id + "-" + kind + (selected ? "-active" : "");
}
const devices: DeviceKind[] = ["container", "vm", "router", "external"];
const metal = {
  aluminum: ["#fcfdff", "#b3c8e2"],
  steel: ["#c7d8ec", "#7995b8"],
  ice: ["#e8eff8", "#adc3dd"],
  blue: ["#96ccff", "#347dd7"],
  enamel: ["#579eec", "#143f80"],
  lapis: ["#266cca", "#103367"],
  face: ["#3a546e", "#101f34"],
  carbon: ["#263e5c", "#09172a"],
  deck: ["#6687aa", "#284365"],
  teal: ["#72c3c5", "#276572"],
};
const bands = (n: number, draw: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => draw(i)).join(" ");
const finish = (id: string, material: keyof typeof metal) =>
  "url(#" + id + "-" + material + ")";

// A single reusable symbol per kind and finish. Flat, spatial and miniature
// views share these outlines; only a focused asset loads the studio artwork.
export const AssetModels = memo(function AssetModels({
  id,
  camera = defaultCamera,
  compact = false,
}: {
  id: string;
  camera?: Camera;
  compact?: boolean;
}) {
  const project = projection(camera);
  const sx = Math.sin((camera.yaw * Math.PI) / 180) >= 0 ? 1 : -1;
  const sy = Math.cos((camera.yaw * Math.PI) / 180) >= 0 ? 1 : -1;
  return (
    <defs>
      {Object.entries(metal).map(([name, [light, dark]]) => (
        <linearGradient key={name} id={id + "-" + name} x2=".36" y2="1">
          <stop stopColor={light} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
      ))}
      <radialGradient id={id + "-contact"}>
        <stop stopColor="#071a37" stopOpacity=".45" />
        <stop offset="1" stopColor="#0a203c" stopOpacity="0" />
      </radialGradient>
      {devices.flatMap((kind) => {
        const { w, d, h } = housingSize[kind];
        const face = panelMatrix(
          project,
          [(-sy * w) / 2, (sy * d) / 2, h],
          [sy, 0, 0],
          [0, 0, -1],
        );
        const flank = panelMatrix(
          project,
          [(sx * w) / 2, (sx * d) / 2, h],
          [0, -sx, 0],
          [0, 0, -1],
        );
        const lid = panelMatrix(
          project,
          [-w / 2, -d / 2, h],
          [1, 0, 0],
          [0, 1, 0],
        );
        return [false, true].map((selected) => {
          const args = { id, kind, compact, selected };
          return (
            <g
              key={kind + String(selected)}
              id={modelRef(id, kind, selected).slice(1)}
            >
              <ellipse
                cy="3.3"
                rx="45"
                ry="17"
                fill={"url(#" + id + "-contact)"}
              />
              {face && (
                <g transform={face}>
                  <OverviewPanel {...args} panel="front" reverse={sy < 0} />
                </g>
              )}
              {flank && (
                <g transform={flank}>
                  <OverviewPanel {...args} panel="side" reverse={sx < 0} />
                </g>
              )}
              {lid && (
                <g transform={lid}>
                  <OverviewPanel {...args} panel="top" />
                </g>
              )}
            </g>
          );
        });
      })}
    </defs>
  );
});

const OverviewPanel = memo(function OverviewPanel({
  id,
  kind,
  compact,
  selected,
  panel,
  reverse = false,
}: {
  id: string;
  kind: DeviceKind;
  compact: boolean;
  selected: boolean;
  panel: "front" | "side" | "top";
  reverse?: boolean;
}) {
  const { w, d, h } = housingSize[kind];
  const top = panel === "top",
    side = panel === "side",
    width = side ? d : w;
  const box = kind === "container",
    vm = kind === "vm",
    router = kind === "router";
  const high = selected ? "#c2e3ff" : "#f5faff",
    edge = selected ? "#0b3970" : "#527394";
  const material = top
    ? selected
      ? "blue"
      : router
        ? "deck"
        : box
          ? "aluminum"
          : vm
            ? "ice"
            : "teal"
    : box
      ? selected
        ? side
          ? "lapis"
          : "enamel"
        : side
          ? "steel"
          : "ice"
      : selected && side
        ? "lapis"
        : side
          ? "carbon"
          : "face";
  if (compact) {
    // Keep silhouettes and the major manufacturing cues at small projected
    // sizes. The incident links and keyboard hit area belong to SpatialView.
    return (
      <>
        <rect
          width={width}
          height={top ? d : h}
          fill={finish(id, material)}
          stroke={edge}
          strokeWidth=".6"
        />
        {top ? (
          vm ? (
            <path
              d="M17 21a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M37 21a8 8 0 1 0 16 0a8 8 0 1 0 -16 0"
              fill="#20394f"
            />
          ) : router ? (
            <path
              d="M22 9L48 34M22 34L48 9"
              stroke="#e7f1ff"
              strokeWidth="4.2"
            />
          ) : (
            <path
              d={
                box
                  ? "M12 5V31M27 5V31M42 5V31M57 5V31"
                  : "M11 30L37 10M24 10H37V22"
              }
              stroke={high}
              strokeWidth="2.7"
            />
          )
        ) : vm ? (
          <path
            d={"M0 12.25H" + width + "M0 25H" + width}
            stroke={high}
            strokeWidth="1.75"
          />
        ) : box ? (
          <path
            d={
              side
                ? "M11 4V36M25 4V36"
                : "M8 5V34M21 5V34M34 5V34M47 5V34M60 5V34"
            }
            stroke={side ? high : edge}
            strokeWidth="2.8"
          />
        ) : (
          <path
            d="M6 11H12M16 11H22M26 11H32M36 11H40"
            stroke="#82a7c9"
            strokeWidth="3.5"
          />
        )}
      </>
    );
  }
  return (
    <>
      <rect
        width={width}
        height={top ? d : h}
        rx=".62"
        fill={finish(id, material)}
        stroke={edge}
        strokeWidth=".49"
      />
      {top ? (
        <>
          <path
            d={"M.55 1H" + (w - 0.55) + "V" + (d - 0.7) + "H.55Z"}
            fill="none"
            stroke={high}
            strokeWidth=".67"
          />
          {box ? (
            <g>
              <path
                d={bands(9, (i) => "M" + (6.2 + i * 7.2) + " 4.5v26.8")}
                stroke={selected ? "#235dad" : "#96b0d1"}
                strokeWidth="2.35"
              />
              <path
                d={bands(9, (i) => "M" + (5.4 + i * 7.2) + " 4.5V31")}
                stroke={high}
                strokeWidth="1.14"
              />
            </g>
          ) : vm ? (
            <g>
              <rect
                x="4.6"
                y="4.2"
                width="47.6"
                height="35.9"
                rx="2.2"
                fill={finish(id, selected ? "face" : "deck")}
                stroke="#6184a6"
                strokeWidth=".74"
              />
              <path
                d="M54.3 4.2H67V40H54.3Z"
                fill={selected ? "#174786" : "#6a86a6"}
              />
              <path
                d="M56 9H65M56 13H65M56 17H65M56 21H65M56 25H65"
                stroke="#152941"
                strokeWidth="1.92"
              />
              {[17.5, 39.44].map((x) => (
                <g key={x} transform={"translate(" + x + " 21.62)"}>
                  <circle
                    r="9.8"
                    fill="#0b1d32"
                    stroke="#9eafc2"
                    strokeWidth="1.27"
                  />
                  <path
                    fill="none"
                    strokeWidth="1.24"
                    stroke="#7698b9"
                    d="M-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0M-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M-7 -7L7 7M-7 7L7 -7"
                  />
                  <circle r="2.38" fill="#dbe7f1" />
                </g>
              ))}
            </g>
          ) : router ? (
            <g transform="translate(35 21.5)">
              <path
                d="M-4 -2L-15 -13H-7L-12 -18H-24V-6L-19 -1V-9L-8 2ZM4 2L15 13H7L12 18H24V6L19 1V9L8 -2ZM4 -2L15 -13H7L12 -18H24V-6L19 -1V-9L8 2ZM-4 2L-15 13H-7L-12 18H-24V6L-19 1V9L-8 -2Z"
                transform="scale(.86 .78)"
                fill="#e8f4ff"
              />
            </g>
          ) : (
            <>
              <path
                d="M21 8h16v6h-7L16 28H9L25 12H21ZM15 20v10h11M39 19V9H28"
                fill="none"
                stroke="#e3fdff"
                strokeWidth="3.15"
                strokeLinejoin="round"
              />
              <path
                d="M32 30H49M35 34H49"
                stroke="#205669"
                strokeWidth="1.85"
              />
            </>
          )}
        </>
      ) : (
        <>
          <path
            d={"M.65 .85H" + (width - 0.65)}
            stroke={high}
            strokeWidth=".86"
          />
          {box ? (
            <g>
              <path
                d={"M.48 37.3H" + (width - 0.48)}
                stroke="#162d49"
                strokeWidth="3.1"
              />
              {side && !reverse ? (
                <g>
                  <rect
                    x="2.9"
                    y="2.36"
                    width="30.2"
                    height="32.83"
                    fill={finish(id, selected ? "lapis" : "steel")}
                    stroke={edge}
                    strokeWidth="1.12"
                  />
                  <path d="M18 3V35" stroke={edge} strokeWidth="1.78" />
                  <path
                    d={"M6 5V33M14 5V33M22 5V33M30 5V33"}
                    stroke={high}
                    strokeWidth="1.35"
                  />
                  <path
                    d="M5 20H15M21 20H31M5 9H15M21 9H31"
                    stroke="#92adce"
                    strokeWidth="1.62"
                  />
                </g>
              ) : (
                <>
                  <path
                    d={bands(
                      side ? 4 : 9,
                      (i) =>
                        "M" + (side ? 6 + i * 8 : 5.5 + i * 7.3) + " 3.8v29",
                    )}
                    stroke={selected ? "#16498b" : "#829ebd"}
                    strokeWidth="2.91"
                  />
                  <path
                    d={bands(
                      side ? 4 : 9,
                      (i) =>
                        "M" + (side ? 7.5 + i * 8 : 7 + i * 7.3) + " 3.8v29",
                    )}
                    stroke={high}
                    strokeWidth="1.19"
                  />
                  {!side && (
                    <>
                      <rect
                        x="6"
                        y="5"
                        width="13.8"
                        height="6.4"
                        rx=".66"
                        fill={edge}
                      />
                      <path
                        d="M8 6.6V10M11 6.6V10M14 6.6V9"
                        stroke={high}
                        strokeWidth="1.16"
                      />
                      <path
                        d="M52 6.4H63M52 9.4H63"
                        stroke={edge}
                        strokeWidth="1.61"
                      />
                    </>
                  )}
                </>
              )}
            </g>
          ) : vm ? (
            <g>
              <path
                d={"M0 12.55H" + width + "M0 25.15H" + width + "M0 38H" + width}
                stroke="#081627"
                strokeWidth="2.8"
              />
              <path
                d={
                  "M0 11.83H" + width + "M0 24.43H" + width + "M0 37.4H" + width
                }
                stroke="#a0b2cb"
                strokeWidth=".9"
              />
              {side ? (
                <g>
                  <path
                    d="M14 6.5H42M14 19H42M14 31.8H42"
                    stroke={selected ? "#7dabdb" : "#617d97"}
                    strokeWidth="2.4"
                  />
                  <path
                    d="M4 6.5H11M4 19H11M4 31.8H11"
                    stroke="#0a1424"
                    strokeWidth="6.5"
                  />
                </g>
              ) : (
                <>
                  <path
                    d="M4 6.5H65M4 19H65M4 31.8H65"
                    stroke="#071524"
                    strokeWidth="8.2"
                  />
                  <path
                    d="M14 2V10M25 2V10M36 2V10M14 15V23M25 15V23M36 15V23M47 15V23M58 15V23M14 28V36M25 28V36M36 28V36M47 28V36M58 28V36"
                    stroke="#4c627c"
                    strokeWidth="1.54"
                  />
                  <rect
                    x="38"
                    y="2.58"
                    width="28"
                    height="7.7"
                    fill={selected ? "#1c5da6" : "#3c5672"}
                  />
                  <path
                    d="M60 6.5h4M60 19h4M60 31.8h4"
                    stroke="#78ddd3"
                    strokeWidth="2.65"
                  />
                  <path
                    d="M6 8h4M6 21h4M6 34h4M17 8h4M17 21h4M17 34h4"
                    stroke="#8eaccb"
                    strokeWidth="1.34"
                  />
                </>
              )}
            </g>
          ) : side ? (
            <path
              d={bands(
                8,
                (i) => "M" + (5.5 + i * 4.2) + " " + h * 0.26 + "v" + h * 0.48,
              )}
              stroke="#617d97"
              strokeWidth="1.8"
            />
          ) : (
            <>
              <path
                d={bands(
                  router ? 8 : 4,
                  (i) => "M" + (4 + i * 6.35) + " " + (h / 2 + 0.36) + "h4.94",
                )}
                stroke="#060f1b"
                strokeWidth="7.5"
              />
              <path
                d={bands(
                  router ? 8 : 4,
                  (i) => "M" + (4 + i * 6.35) + " " + (h / 2 - 4) + "h4.94",
                )}
                stroke="#a6bdd4"
                strokeWidth="1.1"
              />
              <path
                d={"M" + (width - 11) + " " + h / 2 + "h5"}
                stroke="#6edbde"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              {!router && (
                <path d="M6 24H48M6 27H48" stroke="#508694" strokeWidth=".91" />
              )}
            </>
          )}
        </>
      )}
    </>
  );
});
