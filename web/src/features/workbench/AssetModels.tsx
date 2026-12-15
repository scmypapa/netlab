import { memo } from "react";
import type { TopologyData } from "./topology";
import {
  ContainerModel,
  containerSize,
  whale,
} from "../../foundation/ContainerModel";
import {
  defaultCamera,
  panelMatrix,
  projection,
  type Camera,
} from "../../foundation/DeviceHousing";

type DeviceKind = TopologyData["kind"];
export const housingSize = {
  container: containerSize,
  network: { w: 84, d: 38, h: 19 },
  router: { w: 70, d: 70, h: 26 },
  vm: { w: 72, d: 46, h: 40 },
  external: { w: 56, d: 41, h: 31 },
} as const;
export function modelRef(id: string, kind: DeviceKind, selected: boolean) {
  return "#" + id + "-" + kind + (selected ? "-active" : "");
}
const chassis = ["vm", "network", "external", "container"] as const;
const metal = {
  switch: ["#46baca", "#08778d"],
  route: ["#5872c2", "#293b79"],
  ice: ["#e8eff8", "#adc3dd"],
  blue: ["#96ccff", "#347dd7"],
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

// Reuse one projected symbol per kind and finish across the entire topology.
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
      <linearGradient id={id + "-barrel"} x2="1" y2="0">
        <stop stopColor="#142655" />
        <stop offset=".24" stopColor="#4567a6" />
        <stop offset=".46" stopColor="#29437c" />
        <stop offset=".84" stopColor="#172752" />
        <stop offset="1" stopColor="#273f7a" />
      </linearGradient>
      {[false, true].map((selected) => (
        <g key={String(selected)}>
          {!compact && (
            <g id={modelRef(id, "container", selected).slice(1)}>
              <ContainerModel camera={camera} selected={selected} />
            </g>
          )}
          <g id={modelRef(id, "router", selected).slice(1)}>
            <RouterModel
              id={id}
              camera={camera}
              selected={selected}
              compact={compact}
            />
          </g>
        </g>
      ))}
      {chassis.flatMap((kind) => {
        if (!compact && kind === "container") return [];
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
                  <OverviewPanel {...args} panel="front" />
                </g>
              )}
              {flank && (
                <g transform={flank}>
                  <OverviewPanel {...args} panel="side" />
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
}: {
  id: string;
  kind: (typeof chassis)[number];
  compact: boolean;
  selected: boolean;
  panel: "front" | "side" | "top";
}) {
  const { w, d, h } = housingSize[kind];
  const top = panel === "top",
    side = panel === "side",
    width = side ? d : w;
  if (kind === "container")
    return (
      <>
        <rect
          width={width}
          height={top ? d : h}
          fill={
            top
              ? "#79ceff"
              : side
                ? "#1574df"
                : selected
                  ? "#114ead"
                  : "#0951aa"
          }
          stroke="#1354a1"
          strokeWidth=".65"
        />
        {top ? (
          <path
            d="M10 20l15-8 15 8-15 8ZM10 26l15 8 15-8v4l-15 8-15-8Z"
            fill="#f6fcff"
          />
        ) : side ? (
          <path transform="translate(6.5 8)" d={whale} fill="white" />
        ) : (
          <path
            d="M12 14l10 9-10 9M25 32h12"
            fill="none"
            stroke="#dcfaff"
            strokeWidth="4"
          />
        )}
      </>
    );
  if (kind === "network")
    return (
      <SwitchPanel
        id={id}
        selected={selected}
        panel={panel}
        compact={compact}
      />
    );
  const vm = kind === "vm";
  const high = selected ? "#c2e3ff" : "#f5faff",
    edge = selected ? "#0b3970" : "#527394";
  const material = top
    ? selected
      ? "blue"
      : vm
        ? "ice"
        : "teal"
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
          ) : (
            <path
              d="M11 30L37 10M24 10H37V22"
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
          {vm ? (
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
          {vm ? (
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
                  4,
                  (i) => "M" + (4 + i * 6.35) + " " + (h / 2 + 0.36) + "h4.94",
                )}
                stroke="#060f1b"
                strokeWidth="7.5"
              />
              <path
                d={bands(
                  4,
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
              <path d="M6 24H48M6 27H48" stroke="#508694" strokeWidth=".91" />
            </>
          )}
        </>
      )}
    </>
  );
});

type Finish = { id: string; selected: boolean; compact: boolean };

function RouterModel({
  id,
  camera,
  selected,
  compact,
}: Finish & { camera: Camera }) {
  const project = projection(camera);
  const { w, h } = housingSize.router;
  const r = w / 2,
    ry = r * Math.sin((camera.pitch * Math.PI) / 180);
  const height = -project([0, 0, h]).y;
  const lid = panelMatrix(project, [0, 0, h], [1, 0, 0], [0, 1, 0]);
  const arc = (y: number) => `M${-r} ${y}a${r} ${ry} 0 0 0 ${w} 0`;
  const band = (top: number, bottom: number) =>
    arc(-height * top) +
    `v${height * (top - bottom)}a${r} ${ry} 0 0 1 ${-w} 0Z`;
  return (
    <>
      <ellipse cy="2" rx="42" ry={ry + 5} fill={"url(#" + id + "-contact)"} />
      <path
        d={band(1, 0)}
        fill={"url(#" + id + "-barrel)"}
        stroke="#1a3159"
        strokeWidth=".5"
      />
      <path d={band(0.18, 0.07)} fill="#0b204a" />
      <path
        d={band(0.87, compact ? 0.74 : 0.8)}
        fill={selected ? "#fff" : "#72dffc"}
      />
      {!compact &&
        Array.from({ length: 24 }, (_, i) => {
          const theta = (i * Math.PI) / 12,
            x = Math.sin(theta),
            y = Math.cos(theta);
          const face = panelMatrix(
            project,
            [r * x, r * y, 18],
            [y, -x, 0],
            [0, 0, -1],
          );
          if (!face) return null;
          return (
            <g key={i} transform={face}>
              {i % 6 < 4 ? (
                <>
                  <rect
                    x="-3.5"
                    y="1"
                    width="7"
                    height="9"
                    rx=".62"
                    fill="#081835"
                    stroke="#8ca8d4"
                    strokeWidth=".55"
                  />
                  <path
                    d="M-2 3h4M-2 8h4"
                    stroke="#6489bd"
                    strokeWidth="1.25"
                  />
                  <path d="M-2 11.8h1.9" stroke="#7ae6ff" strokeWidth="1.2" />
                </>
              ) : (
                <path
                  d="M-2 2v7M.5 2v7M3 2v7"
                  stroke="#0d2246"
                  strokeWidth="1.3"
                />
              )}
            </g>
          );
        })}
      <g transform={lid}>
        <circle
          r={r}
          fill={finish(id, selected ? "blue" : "route")}
          stroke="#b0cafc"
          strokeWidth="1.2"
        />
        {!compact && (
          <>
            <circle
              r={r - 2.1}
              stroke="#173268"
              strokeWidth=".88"
              fill="none"
            />
            <circle r={r - 3} stroke="#7da4de" strokeWidth=".65" fill="none" />
          </>
        )}
        {[0, 90, 180, 270].map((turn) => (
          <path
            key={turn}
            transform={"rotate(" + turn + ")"}
            fill="white"
            d="M-3.2 -5V-17H-10L0 -28 10 -17H3.2V-5Z"
          />
        ))}
      </g>
    </>
  );
}

function SwitchPanel({
  id,
  panel,
  selected,
  compact,
}: Finish & { panel: "front" | "side" | "top" }) {
  const { w, d, h } = housingSize.network;
  if (panel === "top")
    return (
      <>
        <rect
          width={w}
          height={d}
          fill={finish(id, selected ? "blue" : "switch")}
          stroke="#165471"
          strokeWidth=".8"
        />
        {!compact && (
          <path
            d="M1.5 1.5H82.5V36.5H1.5ZM7 3V35M77 3V35"
            fill="none"
            stroke="#92e9f7"
            strokeWidth=".82"
          />
        )}
        <path
          d="M17 9h35V4l15 8-15 8v-5H17ZM67 23H32v-5l-15 8 15 8v-5h35Z"
          fill="white"
        />
      </>
    );
  const width = panel === "side" ? d : w;
  const ports = (detail: string) =>
    bands(8, (i) => "M" + (4.8 + 7.3 * i + (i > 3 ? 2.8 : 0)) + " " + detail);
  return (
    <>
      <rect
        width={width}
        height={h}
        fill={finish(id, panel === "side" ? "carbon" : "face")}
        stroke="#132d48"
        strokeWidth=".6"
      />
      <path
        d={"M0 1H" + width}
        stroke={selected ? "#b0deff" : "#70dde1"}
        strokeWidth="1.7"
      />
      <path d={"M0 17H" + width} stroke="#081925" strokeWidth="1.6" />
      {panel === "side" ? (
        <path
          d={bands(10, (i) => "M" + (5 + i * 3) + " 5v8")}
          stroke="#436578"
          strokeWidth="1.38"
        />
      ) : (
        <>
          <path d="M4 9h30M36 9h30M70 9h10" stroke="#9bb7c6" strokeWidth="10" />
          <path
            d={ports("5h6.4v6.3h-1.5V13h-3.4v-1.7h-1.5Z") + " M71 5h8v8h-8Z"}
            fill="#061427"
          />
          {!compact && (
            <>
              <path
                d={ports(
                  "5.3m1 0v1.9m1.1-1.9v1.9m1.1-1.9v1.9m1.1-1.9v1.9m1.1-1.9v1.9",
                )}
                stroke="#ddb576"
                strokeWidth=".53"
              />
              <path d="M72 8h6M72 10.5h6" stroke="#4f6e90" strokeWidth="1.25" />
            </>
          )}
          <path d={ports("15m1.2 0h3.1")} stroke="#66e7ed" strokeWidth="1.35" />
        </>
      )}
    </>
  );
}
