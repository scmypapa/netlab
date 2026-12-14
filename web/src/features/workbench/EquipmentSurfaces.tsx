import { memo, type ReactNode } from "react";
import type { PrecisionKind } from "./StudioModel";

// The artwork is authored in the same model units as the assembly. Each face
// has a local UV frame so apertures, specular bands and fasteners foreshorten
// with their panel. No screen-space circles, external textures or bitmap atlas.
const materials = {
  // Satin chassis, powder-coated aluminium, polished nickel and inset gaskets.
  ink: ["#070e17", "#0d1726", "#101c2b", "#050a12"],
  joint: ["#06101c", "#10233a", "#293d50"],
  edge: ["#a0b4c9", "#405670", "#132035", "#334459", "#122238"],
  zinc: ["#d4e5f6", "#71889f", "#b3c7dc", "#536980"],
  nickel: ["#334966", "#b2cbdf", "#ffffff", "#7e9dbb", "#293c52", "#627d94"],
  alloy: ["#dce9f8", "#a7bdd8", "#e2ecf8", "#bcccd9", "#9eb0c8"],
  brushed: ["#415975", "#273950", "#344965", "#16283e"],
  graphite: ["#3e4d5f", "#222e40", "#253849", "#101925"],
  steel: ["#0c1829", "#405772", "#627991", "#394c5e", "#17283b"],
  rail: ["#6e84a0", "#384b63", "#526983", "#273d55"],
  shell: ["#86c2ff", "#589ae9", "#336ec3", "#5198ed"],
  pearl: ["#a1ccfa", "#69a0e5", "#497fbd", "#2b4e84"],
  ocean: ["#529bfb", "#2161ba", "#154486", "#226cc7"],
  lapis: ["#3769aa", "#174789", "#143b72", "#0d2652"],
  marine: ["#436eb1", "#255495", "#123566", "#09274c"],
  sky: ["#c4e4ff", "#7bb8ff", "#3878ce", "#78b0f2"],
  ridge: ["#0b3370", "#2c70bd", "#539af4", "#235ab0", "#123b79"],
  rim: ["#d2e2ed", "#68829d", "#2b425e", "#101a29", "#445574"],
  fin: ["#405570", "#293d54", "#0c182a", "#394f63"],
  enamel: ["#92cbff", "#589ffd", "#246ccd", "#113f7d"],
};
type Tinter = (
  name:
    keyof typeof materials | "specular" | "vents" | "knurl" | "drill" | "punch",
) => string;
const across = new Set([
  "nickel",
  "steel",
  "alloy",
  "ocean",
  "ink",
  "brushed",
  "lapis",
  "ridge",
  "shell",
  "marine",
  "enamel",
]);
type Skin = { id: string; paint: Tinter };
const slots = (n: number, draw: (i: number) => ReactNode) =>
  Array.from({ length: n }, (_, i) => <g key={i}>{draw(i)}</g>);

export const EquipmentSurfaces = memo(function EquipmentSurfaces({
  id,
  kind,
}: {
  id: string;
  kind: PrecisionKind;
}) {
  const paint: Tinter = (name) => "url(#" + id + "-" + name + ")";
  return (
    <>
      {Object.entries(materials).map(([name, stops]) => (
        <linearGradient
          key={name}
          id={id + "-" + name}
          x2={across.has(name) ? "1" : ".06"}
          y2={across.has(name) ? ".16" : "1"}
        >
          {stops.map((stop, i) => (
            <stop key={i} offset={i / (stops.length - 1)} stopColor={stop} />
          ))}
        </linearGradient>
      ))}
      <linearGradient id={id + "-specular"} x1=".04" y1=".2" x2=".95" y2=".6">
        <stop stopColor="#a0c7f6" stopOpacity=".12" />
        <stop offset=".29" stopColor="#f5faff" stopOpacity=".3" />
        <stop offset=".5" stopColor="#f0f6ff" stopOpacity="0" />
        <stop offset="1" stopColor="#c7d6ff" stopOpacity=".13" />
      </linearGradient>
      <pattern
        id={id + "-vents"}
        width="1.38"
        height="1.6"
        patternUnits="userSpaceOnUse"
      >
        <rect width="1.4" height="1.62" fill="#314357" />
        <path
          d="M.69 .02l.51 .29v.58l-.51 .3-.51-.3v-.58ZM0 .81l.51 .29v.58l-.51 .3-.51-.3V1.1ZM1.38 .81l.51 .29v.58l-.51 .3-.51-.3V1.1ZM0 -.79l.51 .29v.58l-.51 .3-.51-.3V-.5ZM1.38 -.79l.51 .29v.58l-.51 .3-.51-.3V-.5Z"
          fill="#07111d"
        />
      </pattern>
      <pattern
        id={id + "-knurl"}
        width=".82"
        height="1"
        patternUnits="userSpaceOnUse"
      >
        <path d="M0 0V1" stroke="#101d2a" strokeWidth=".38" />
      </pattern>
      <pattern
        id={id + "-drill"}
        width="1.28"
        height="1.28"
        patternUnits="userSpaceOnUse"
      >
        <circle
          cx=".64"
          cy=".64"
          r=".42"
          fill="#030914"
          stroke="#5c6b7c"
          strokeWidth=".11"
        />
      </pattern>
      <pattern
        id={id + "-punch"}
        width="1.85"
        height="1.85"
        patternUnits="userSpaceOnUse"
      >
        <rect width="1.89" height="1.9" fill="#122035" />
        <path
          d="M.24 .24H1.52V1.52H.24Z"
          fill="#030911"
          stroke="#41556c"
          strokeWidth=".14"
        />
      </pattern>
      <g id={id + "-screw"}>
        <circle r=".63" fill="#0a1c2b" stroke="#a1b6cd" strokeWidth=".12" />
        <circle r=".49" cy="-.05" fill={paint("zinc")} />
        <path
          d="M-.26 -.08l.52 .16M.08 -.26l-.16 .52"
          stroke="#112440"
          strokeWidth=".17"
        />
      </g>
      {kind === "container" ? (
        <Container id={id} paint={paint} />
      ) : (
        <Machine id={id} paint={paint} />
      )}
    </>
  );
});

function Sheet({
  id,
  name,
  x = 0.82,
  y = 0.39,
  w,
  h,
  children,
}: {
  id: string;
  name: string;
  x?: number;
  y?: number;
  w: number;
  h: number;
  children: ReactNode;
}) {
  return (
    <>
      <g id={id + "-" + name}>{children}</g>
      <rect
        id={id + "-" + name + "-glaze"}
        x={x}
        y={y}
        width={w - 2 * x}
        height={h - 2 * y}
        fill={"url(#" + id + "-specular)"}
      />
    </>
  );
}

function Container({ id, paint }: Skin) {
  const repeat = (part: string, x: number, y: number) => (
    <use href={"#" + id + "-" + part} x={x} y={y} />
  );
  const screw = (x: number, y: number) => repeat("screw", x, y);
  const frame = (width: number) => (
    <>
      <rect
        x=".78"
        y=".39"
        width={width - 1.56}
        height="36.22"
        fill={paint("lapis")}
      />
      <rect
        x="1"
        y=".46"
        width={width - 2}
        height="1.4"
        fill={paint("enamel")}
      />
      <path
        d={"M2 1.97H" + (width - 2) + "M2 34.8H" + (width - 2)}
        stroke="#061d45"
        strokeWidth=".32"
      />
      <rect
        x="1"
        y="34.92"
        width={width - 2}
        height="1.49"
        fill={paint("lapis")}
      />
      <path d={"M1 34.82H" + (width - 1)} stroke="#6ea8f8" strokeWidth=".25" />
      {[0.82, width - 3.26].map((u) => (
        <g key={u}>
          <rect
            x={u}
            y="1.7"
            width="2.44"
            height="33.4"
            fill={paint("ridge")}
          />
          {repeat("casting", u + 0.1, 1.65)}
          {repeat("casting", u + 0.1, 32.95)}
        </g>
      ))}
    </>
  );
  return (
    <>
      <g id={id + "-casting"}>
        <rect
          x="-.1"
          y="-1.04"
          width="2.62"
          height="3.18"
          rx=".25"
          fill={paint("marine")}
          stroke="#80b8fa"
          strokeWidth=".12"
        />
        <rect
          x=".38"
          y="-.23"
          width="1.56"
          height="1.13"
          rx=".54"
          fill="#041531"
          stroke="#6398d5"
          strokeWidth=".19"
        />
        <path d="M.52 .6h1.22" stroke="#426aa3" strokeWidth=".18" />
      </g>
      <g id={id + "-profile"}>
        <path
          d="M0 0H5.14L4.44 2.22V28.7L5.14 30.52H0L.57 28.8V2.12Z"
          fill="#114182"
        />
        <path d="M0 0H5.14L4.37 1.42H.8Z" fill="#2e70c6" />
        <path d="M0 0L1.08 1.48V28.6L0 30.52Z" fill="#6caff9" />
        <path d="M5.14 0L4 1.48V28.6L5.14 30.52Z" fill="#0c3673" />
        <path d="M1.08 1.48H4V28.6H1.08Z" fill={paint("ocean")} />
        <path
          d="M.86 1.46V28.3M4.9 1.1V27.8"
          stroke="#bbdcff"
          strokeWidth=".12"
          opacity=".64"
        />
        <path d="M.08 30.52L1 28.6H4L5.14 30.52Z" fill="#285faa" />
      </g>
      <g id={id + "-wallMesh"}>
        <rect
          x="2.92"
          y="2.4"
          width="64.1"
          height="31.97"
          fill={paint("ocean")}
        />
        {slots(10, (i) => repeat("profile", 4.4 + i * 6.22, 2.86))}
        <path
          d="M3.2 2.18H66.8M3.2 34.4H66.8"
          stroke="#6ea9e7"
          strokeWidth=".2"
          opacity=".66"
        />
        {[16, 45.5].map((q) => (
          <g key={q}>
            <rect
              x={q}
              y="34.79"
              width="8"
              height="2.11"
              fill="#173462"
              stroke="#4376ba"
              strokeWidth=".22"
            />
            <rect
              x={q + 0.43}
              y="35.04"
              width="7.14"
              height="1.45"
              fill="#021432"
            />
            <path
              d={"M" + (q + 0.52) + " 36.5h6.96"}
              stroke="#829fc4"
              strokeWidth=".23"
            />
          </g>
        ))}
      </g>
      <g id={id + "-serial"}>
        <rect
          x="0"
          y=".28"
          width="12"
          height="5.62"
          rx=".3"
          fill="#0b2550"
          opacity=".85"
        />
        <rect
          x="0"
          y="0"
          width="12"
          height="5.45"
          rx=".28"
          fill={paint("zinc")}
          stroke="#123465"
          strokeWidth=".2"
        />
        <rect
          x=".38"
          y=".4"
          width="11.24"
          height="4.65"
          rx=".1"
          fill="#12305d"
        />
        <path
          d="M1 1H2.4V4.34H1ZM2.9 1H4V3.22H2.9ZM4.5 1H5.25V2.26H4.5Z"
          fill="#a7dcff"
        />
        <path
          d="M6.8 1.55h3.89M6.8 2.54h2.8M6.8 3.58h3.2"
          fill="none"
          stroke="#e5eefc"
          strokeWidth=".36"
        />
      </g>
      <g id={id + "-exhaust"}>
        <rect
          width="12"
          height="5.75"
          rx=".3"
          fill={paint("lapis")}
          stroke="#80b4dc"
          strokeWidth=".18"
        />
        <rect x=".68" y=".62" width="10.64" height="4.58" fill="#0b192d" />
        <path
          d="M1 1.08H11M1 2.18H11M1 3.28H11M1 4.38H11"
          stroke="#5085bf"
          strokeWidth=".52"
        />
        <path
          d="M1 1H11M1 2.1H11M1 3.2H11M1 4.3H11"
          stroke="#c4e2ff"
          strokeWidth=".13"
        />
      </g>
      {["wall", "utility"].map((name, i) => (
        <Sheet key={name} id={id} name={name} w={70} h={37}>
          {frame(70)}
          {repeat("wallMesh", 0, 0)}
          {repeat(i ? "exhaust" : "serial", 5.8, 4.9)}
          {repeat("exhaust", 51.4, 5)}
          {i ? repeat("serial", 51.6, 26.35) : null}
        </Sheet>
      ))}

      <g id={id + "-door"}>
        <rect
          x=".03"
          y="0"
          width="14.02"
          height="31.2"
          rx=".4"
          fill="#102341"
          stroke="#6ca5e4"
          strokeWidth=".24"
        />
        <rect
          x=".54"
          y=".52"
          width="12.95"
          height="30.26"
          rx=".3"
          fill={paint("marine")}
          stroke="#4183d2"
          strokeWidth=".28"
        />
        {slots(4, (i) => (
          <g transform={"translate(1.42 " + (1.82 + i * 7.14) + ")"}>
            <path
              d="M.6 0H10.62L11.24 .69V5.07L10.5 5.78H.62L0 5.07V.72Z"
              fill="#072953"
              stroke="#4784c3"
              strokeWidth=".18"
            />
            <path
              d="M.68 .44H10.56L10.79 .75V4.71L10.22 5.27H.96L.44 4.7V.76Z"
              fill={paint("lapis")}
            />
            <path
              d="M.7 5.6H10.5L11.13 5"
              fill="none"
              stroke="#5c9bea"
              strokeWidth=".23"
            />
          </g>
        ))}
      </g>
      <g id={id + "-bar"}>
        <rect
          x="-.62"
          y=".6"
          width="1.64"
          height="29.8"
          rx=".41"
          fill="#061b36"
          opacity=".84"
        />
        <rect
          x="-.45"
          width=".9"
          height="30.87"
          rx=".19"
          fill={paint("nickel")}
        />
        {[1.4, 9.3, 21.6, 29.43].map((y) => (
          <g key={y} transform={"translate(0 " + y + ")"}>
            <rect
              x="-1.14"
              y="-.51"
              width="2.28"
              height="1.18"
              rx=".16"
              fill={paint("rim")}
              stroke="#061831"
              strokeWidth=".16"
            />
            <rect
              x="-.6"
              y="-.61"
              width="1.2"
              height="1.25"
              rx=".12"
              fill={paint("nickel")}
            />
          </g>
        ))}
      </g>
      <g id={id + "-latch"}>
        <rect
          x="-1.24"
          y="-.9"
          width="2.42"
          height="2.45"
          rx=".2"
          fill={paint("zinc")}
          stroke="#102c4b"
          strokeWidth=".2"
        />
        <path d="M0 .2L1.55 -.23H4.74V.52H1.59L.2 1Z" fill="#061529" />
        <path
          d="M0 -.23L1.6 -.69H4.74V0H1.62L.2 .58Z"
          fill={paint("alloy")}
          stroke="#062344"
          strokeWidth=".14"
        />
        <rect
          x="3.82"
          y="-.96"
          width=".8"
          height="1.41"
          rx=".16"
          fill={paint("nickel")}
        />
        <circle r=".43" fill="#314867" />
      </g>
      <g id={id + "-hinge"}>
        <path
          d="M-1 -.65H2L3 -.27V.27L2 .66H-1Z"
          fill={paint("zinc")}
          stroke="#07182b"
          strokeWidth=".14"
        />
        <rect
          x="-.52"
          y="-.95"
          width=".99"
          height="1.88"
          rx=".28"
          fill={paint("nickel")}
          stroke="#364963"
          strokeWidth=".15"
        />
        <circle cx="1.84" r=".24" fill="#173559" />
      </g>
      <Sheet id={id} name="doors" w={36} h={37}>
        {frame(36)}
        {repeat("door", 3.59, 2.57)}
        {repeat("door", 18.31, 2.57)}
        <path d="M17.97 2.36V34.1" stroke="#050c20" strokeWidth=".68" />
        <g transform="translate(22.74 5.95) scale(.431)">
          {repeat("serial", 0, 0)}
        </g>
        <path d="M23.74 24.36h3.49v3.44H23.74Z" fill="#f5b541" />
        <path d="M24.29 26.96l1.2-1.97 1.2 1.97Z" fill="#432d13" />
        {[2.92, 33.08].map((x, i) => (
          <g
            key={i}
            transform={"translate(" + x + " 0) scale(" + (i ? -1 : 1) + " 1)"}
          >
            {[6, 14.06, 22, 30.5].map((y) => (
              <use key={y} href={"#" + id + "-hinge"} y={y} />
            ))}
          </g>
        ))}
        {[6.96, 14.33, 21.67, 29.04].map((x) => (
          <use key={x} href={"#" + id + "-bar"} x={x} y="2.73" />
        ))}
        {repeat("latch", 6.96, 19.24)}
        <g transform="translate(14.33 21.52) scale(-1 1)">
          {repeat("latch", 0, 0)}
        </g>
        {repeat("latch", 21.67, 21.52)}
        <g transform="translate(29.04 19.24) scale(-1 1)">
          {repeat("latch", 0, 0)}
        </g>
      </Sheet>
      <Sheet id={id} name="stern" w={36} h={37}>
        {frame(36)}
        <rect
          x="3.12"
          y="2.34"
          width="29.76"
          height="32.23"
          fill={paint("ocean")}
        />
        {slots(5, (i) => repeat("profile", 3.97 + i * 5.73, 2.86))}
        {repeat("exhaust", 5.3, 4.9)}
        {repeat("exhaust", 18.7, 4.9)}
        <rect
          x="6"
          y="21.8"
          width="23.66"
          height="10.2"
          rx=".36"
          fill={paint("marine")}
          stroke="#6e9fda"
          strokeWidth=".2"
        />
        <rect
          x="7"
          y="23"
          width="21.5"
          height="7.84"
          rx=".4"
          fill={paint("vents")}
        />
        {screw(7.1, 22.68)}
        {screw(28.48, 31)}
      </Sheet>

      <g id={id + "-roofFold"}>
        <path
          d="M.91 0H2.9L3.87 1.28V25.9L2.92 27.2H.95L0 25.9V1.32Z"
          fill="#225aab"
        />
        <path
          d="M1 .12H2.77L3.3 1.01V25.6L2.56 26.64H.9L.24 25.6V1Z"
          fill={paint("shell")}
        />
        <path
          d="M.24 25.45V1L1 .15H2.69"
          fill="none"
          stroke="#d6edff"
          strokeWidth=".25"
        />
      </g>
      <Sheet id={id} name="canopy" w={70} h={36} x={1} y={1}>
        <rect
          x=".7"
          y=".76"
          width="68.6"
          height="34.48"
          rx=".58"
          fill={paint("sky")}
          stroke="#c8e5ff"
          strokeWidth=".21"
        />
        <rect
          x="2.92"
          y="1.67"
          width="64.16"
          height="32.64"
          rx=".3"
          fill={paint("shell")}
          stroke="#3b76bd"
          strokeWidth=".26"
        />
        {slots(11, (i) => repeat("roofFold", 4.79 + 5.56 * i, 4.36))}
        {[1.1, 65.26].map((x) =>
          [0.65, 32.41].map((y) => (
            <g key={x + "-" + y} transform={"translate(" + x + " " + y + ")"}>
              <rect
                width="3.64"
                height="2.94"
                rx=".44"
                fill={paint("pearl")}
                stroke="#8fc3ff"
                strokeWidth=".22"
              />
              <rect
                x=".67"
                y=".72"
                width="2.3"
                height="1.36"
                rx=".67"
                fill="#132f58"
                stroke="#bad8ff"
                strokeWidth=".21"
              />
            </g>
          )),
        )}
        <path
          d="M1.42 4.25V31.68M68.62 4.25V31.68M5.68 1.12H64.32M5.68 34.94H64.32"
          stroke="#badfff"
          strokeWidth=".23"
        />
      </Sheet>
    </>
  );
}

function Machine({ id, paint }: Skin) {
  const repeat = (part: string, x: number, y: number) => (
    <use href={"#" + id + "-" + part} x={x} y={y} />
  );
  const screw = (x: number, y: number) => repeat("screw", x, y);
  return (
    <>
      <g id={id + "-fan"}>
        <circle
          r="11.32"
          fill={paint("rim")}
          stroke="#1b314b"
          strokeWidth=".28"
        />
        <circle r="10.8" fill="#0e1927" stroke="#a2b0bd" strokeWidth=".17" />
        <circle r="9.97" fill="#080e17" stroke="#314051" strokeWidth=".18" />
        {slots(9, (i) => (
          <path
            d="M.1 -2.69C1.04 -5.95 4.76 -8.07 6.58 -7.03Q4.32 -9.55 1.14 -9.55Q-1.93 -8.24 -1.47 -2.42Z"
            fill={paint("fin")}
            stroke="#25394b"
            strokeWidth=".16"
            transform={"rotate(" + i * 40 + ")"}
          />
        ))}
        <circle
          r="3.16"
          fill={paint("graphite")}
          stroke="#556679"
          strokeWidth=".24"
        />
        <circle
          r="2.31"
          fill={paint("ink")}
          stroke="#142339"
          strokeWidth=".18"
        />
        <path
          d="M-7.37 -7.37L7.37 7.37M-7.37 7.37L7.37 -7.37"
          stroke="#0c1722"
          strokeWidth=".84"
        />
        <path
          d="M-7.37 -7.37L7.37 7.37M-7.37 7.37L7.37 -7.37"
          stroke="#8797a9"
          strokeWidth=".24"
        />
        {[3.6, 5.3, 7, 8.67, 10.1].map((r) => (
          <circle
            key={r}
            r={r}
            stroke="#8496a7"
            opacity=".86"
            strokeWidth=".23"
            fill="none"
          />
        ))}
        <circle
          r="1.91"
          fill={paint("zinc")}
          stroke="#1d374c"
          strokeWidth=".19"
        />
        <circle r="1.52" fill={paint("graphite")} />
      </g>
      <g id={id + "-sockets"}>
        <rect
          width="5.15"
          height="4.36"
          rx=".22"
          fill={paint("zinc")}
          stroke="#040e1a"
          strokeWidth=".2"
        />
        <path
          d="M.43 .75H4.72V3.29H3.51V3.91H1.75V3.29H.43Z"
          fill="#010815"
          stroke="#223243"
          strokeWidth=".14"
        />
        <path
          d="M1.05 1.04V1.97M1.64 1.04V1.97M2.23 1.04V1.97M2.82 1.04V1.97M3.41 1.04V1.97M4 1.04V1.97"
          stroke="#d5ae67"
          strokeWidth=".22"
        />
        <path
          d="M.54 .39H1.68M3.52 .39H4.62"
          stroke="#6ad2cb"
          strokeWidth=".28"
        />
      </g>
      <g id={id + "-usb"}>
        <rect
          width="4.62"
          height="1.9"
          rx=".17"
          fill="#04101e"
          stroke="#94abc5"
          strokeWidth=".22"
        />
        <path d="M.58 .58H4.04" stroke="#428ce0" strokeWidth=".39" />
      </g>
      <g id={id + "-handle"}>
        <rect
          width="3.32"
          height="10.31"
          rx=".62"
          fill={paint("edge")}
          stroke="#09111f"
          strokeWidth=".21"
        />
        <path d="M.35 1.33H2.94V8.93H.35Z" fill="#081625" />
        <path d="M.43 1.66H1.38V8.62H.43Z" fill={paint("nickel")} />
        <path
          d="M.43 1.66L2.63 2.07V2.78L.43 2.41ZM.43 8.66L2.63 8.51V7.78L.43 8Z"
          fill={paint("alloy")}
        />
        <path d="M2.08 2.19H2.88V8.28H2.08Z" fill={paint("steel")} />
        <path
          d="M1.24 1H2.28M1.24 9.36H2.28"
          stroke="#9bafc8"
          strokeWidth=".45"
        />
      </g>
      <g id={id + "-sled"}>
        <rect
          width="10.84"
          height="8.76"
          rx=".39"
          fill="#04070e"
          stroke="#485a6d"
          strokeWidth=".2"
        />
        <rect
          x=".38"
          y=".34"
          width="10.08"
          height="7.98"
          rx=".32"
          fill={paint("graphite")}
          stroke="#52677a"
          strokeWidth=".15"
        />
        <rect
          x=".8"
          y=".81"
          width="7.68"
          height="5.81"
          rx=".26"
          fill={paint("vents")}
          stroke="#000912"
          strokeWidth=".19"
        />
        <rect
          x=".76"
          y="6.97"
          width="7.6"
          height=".92"
          rx=".16"
          fill={paint("edge")}
        />
        <rect
          x="8.89"
          y=".81"
          width="1.18"
          height="6.99"
          rx=".19"
          fill={paint("steel")}
        />
        <rect
          x="9.22"
          y="2.56"
          width=".48"
          height="3.46"
          rx=".18"
          fill="#122236"
        />
        <path
          d="M1.02 7.34H3.05"
          stroke="#84f3db"
          strokeWidth=".36"
          strokeLinecap="round"
        />
        <path d="M4.13 7.34H7.92" stroke="#253c50" strokeWidth=".24" />
      </g>
      <g id={id + "-switch"}>
        <circle r="2.87" fill="#071522" stroke="#577088" strokeWidth=".22" />
        <circle
          r="2.33"
          fill={paint("steel")}
          stroke="#0b1119"
          strokeWidth=".18"
        />
        <circle
          r="1.92"
          fill={paint("graphite")}
          stroke="#7ca7c1"
          strokeWidth=".19"
        />
        <path
          d="M-.64 -.83A1.06 1.06 0 1 0 .64 -.83M0 -1.24V-.14"
          fill="none"
          stroke="#9ae4ff"
          strokeWidth=".32"
          strokeLinecap="round"
        />
      </g>
      <g id={id + "-chassis"}>
        <rect x="1" y=".36" width="70" height="11.55" fill={paint("edge")} />
        <rect
          x="1.14"
          y=".76"
          width="69.72"
          height="10.89"
          rx=".24"
          fill={paint("ink")}
        />
        {repeat("handle", 1.28, 1)}
        <g transform="translate(70.72 1) scale(-1 1)">
          {repeat("handle", 0, 0)}
        </g>
        <path d="M4.86 11.57H67.1" stroke="#8da3bc" strokeWidth=".15" />
      </g>
      <Sheet id={id} name="compute" w={72} h={12.25}>
        {repeat("chassis", 0, 0)}
        {slots(5, (i) => repeat("sled", 5.13 + i * 11.17, 1.85))}
        <rect
          x="61.2"
          y="1.94"
          width="5.39"
          height="8.38"
          rx=".34"
          fill={paint("brushed")}
          stroke="#556579"
          strokeWidth=".14"
        />
        <rect
          x="61.84"
          y="2.56"
          width="3.99"
          height="1.48"
          rx=".19"
          fill="#0b1420"
        />
        <path
          d="M62.35 3.28H63.42M64.3 3.28H65.36"
          stroke="#7be2ce"
          strokeWidth=".52"
        />
        <rect
          x="61.88"
          y="4.78"
          width="3.88"
          height="4.87"
          rx=".28"
          fill={paint("drill")}
        />
      </Sheet>
      <Sheet id={id} name="controller" w={72} h={12.25}>
        {repeat("chassis", 0, 0)}
        {slots(3, (i) => repeat("sled", 5.13 + i * 11.17, 1.85))}
        <rect
          x="38.92"
          y="1.54"
          width="27.98"
          height="9.17"
          rx=".56"
          fill={paint("lapis")}
          stroke="#5187be"
          strokeWidth=".25"
        />
        <rect
          x="39.72"
          y="2.33"
          width="8.79"
          height="7.55"
          rx=".37"
          fill={paint("vents")}
          stroke="#0e2a46"
          strokeWidth=".19"
        />
        <rect
          x="51.34"
          y="2.34"
          width="7.42"
          height="7.55"
          rx=".34"
          fill={paint("joint")}
          stroke="#4677ad"
          strokeWidth=".14"
        />
        {repeat("usb", 52.69, 3.98)}
        {repeat("usb", 52.69, 6.48)}
        {repeat("switch", 62.97, 6.18)}
        <path
          d="M39.7 1.62H66.15M39.73 10.6H66.15"
          stroke="#7dbffe"
          strokeWidth=".2"
        />
      </Sheet>
      <g id={id + "-psu"}>
        <rect
          width="17.4"
          height="8.88"
          rx=".25"
          fill={paint("rim")}
          stroke="#6d7c89"
          strokeWidth=".17"
        />
        <rect
          x=".48"
          y=".4"
          width="16.36"
          height="8.03"
          rx=".2"
          fill={paint("graphite")}
        />
        <g transform="translate(4.99 4.43) scale(.33)">{repeat("fan", 0, 0)}</g>
        <path
          d="M9.54 6.98V3.07L10.46 2.02H14.38L15.55 3.07V6.98Z"
          fill="#040c19"
          stroke="#5a6979"
          strokeWidth=".22"
        />
        <path
          d="M10.82 4.4V5.9M12.46 3.34V4.84M14.1 4.4V5.9"
          stroke="#b2bbc6"
          strokeWidth=".37"
        />
        <path d="M16.51 2.58V6.48" stroke="#549eae" strokeWidth=".5" />
      </g>
      <Sheet id={id} name="rear" w={72} h={12.25}>
        {repeat("chassis", 0, 0)}
        {repeat("psu", 5.3, 1.68)}
        {repeat("psu", 23.19, 1.68)}
        <rect
          x="41.39"
          y="1.62"
          width="25"
          height="9.13"
          fill={paint("brushed")}
          stroke="#73859b"
          strokeWidth=".16"
        />
        <rect
          x="42.02"
          y="2.21"
          width="23.76"
          height="2.17"
          fill={paint("drill")}
        />
        {slots(3, (i) => repeat("sockets", 42.6 + 5.67 * i, 5.2))}
        {repeat("usb", 60.33, 5.25)}
        {repeat("usb", 60.33, 7.85)}
      </Sheet>
      {["alloyPanel", "graphitePanel"].map((name, i) => (
        <Sheet key={name} id={id} name={name} x={1} w={46} h={12.25}>
          <rect
            x="1"
            y=".36"
            width="44"
            height="11.54"
            fill={paint(i ? "brushed" : "marine")}
          />
          <rect
            x="1.74"
            y="1.29"
            width="42.26"
            height="9.6"
            rx=".32"
            fill={paint(i ? "graphite" : "lapis")}
            stroke={i ? "#5d7084" : "#5685bc"}
            strokeWidth=".21"
          />
          <rect
            x="2.5"
            y="1.91"
            width="9.78"
            height="8.4"
            rx=".3"
            fill={paint("vents")}
            stroke="#152333"
            strokeWidth=".2"
          />
          <path
            d="M13.34 3.86H41.58L42.35 4.6V7.77L41.58 8.3H13.34Z"
            fill={paint("joint")}
            stroke="#132138"
            strokeWidth=".18"
          />
          <rect
            x="14.2"
            y="4.57"
            width="27.2"
            height="2.84"
            rx=".28"
            fill={paint(i ? "rail" : "zinc")}
          />
          <rect
            x="15.1"
            y="5.43"
            width="19.76"
            height="1.01"
            rx=".5"
            fill="#162339"
            stroke="#95b2cb"
            strokeWidth=".1"
          />
          {screw(36.54, 6)}
          {screw(39.89, 6)}
          <path
            d="M14.68 2.31H32.3M14.68 9.41H32.3"
            stroke={i ? "#5c6e7a" : "#5277a4"}
            strokeWidth=".21"
          />
          {slots(5, (j) => (
            <path
              d={"M" + (34.76 + j * 1.42) + " 2.5v.91m0 5.43v.93"}
              stroke="#0b172b"
              strokeWidth=".69"
              strokeLinecap="round"
            />
          ))}
          <path d="M1.35 11.39H44.68" stroke="#011021" strokeWidth=".41" />
          <path
            d="M1.35 11.68H44.68M1.35 .68H44.68"
            stroke="#819ebd"
            strokeWidth=".16"
          />
        </Sheet>
      ))}
      <Sheet id={id} name="cover" w={72} h={46} x={1} y={1}>
        <rect
          x=".48"
          y=".52"
          width="71.04"
          height="44.96"
          rx=".99"
          stroke="#b0d5fa"
          strokeWidth=".2"
          fill={paint("ocean")}
        />
        <path
          d="M1.53 1.08H70.35L70.98 1.7V41.27H1V1.69Z"
          fill={paint("pearl")}
          stroke="#76adf1"
          strokeWidth=".16"
        />
        <rect
          x="2.62"
          y="2.59"
          width="66.76"
          height="37.12"
          rx="1.18"
          fill={paint("joint")}
          stroke="#6099d7"
          strokeWidth=".27"
        />
        <rect
          x="3.05"
          y="3"
          width="51.32"
          height="36.23"
          rx=".8"
          fill={paint("brushed")}
          stroke="#9cb7d1"
          strokeWidth=".25"
        />
        <path
          d="M4.48 29.44V9.97L9.24 5.13H48.08L52.97 10.04V29.48L49.06 33.28H8.22Z"
          fill={paint("ink")}
          stroke="#10233b"
          strokeWidth=".25"
        />
        <path
          d="M4.73 29.19V10.17L9.36 5.57H47.89L52.53 10.16V29.19L48.93 32.86H8.51Z"
          fill={paint("punch")}
          stroke="#5a7186"
          strokeWidth=".31"
        />
        {repeat("fan", 17.06, 19.18)}
        {repeat("fan", 40.01, 19.18)}
        {[4.77, 52.55].map((x) =>
          [4.75, 37.45].map((y) => (
            <use key={x + "-" + y} href={"#" + id + "-screw"} x={x} y={y} />
          )),
        )}
        <rect
          x="8.19"
          y="34.72"
          width="41.03"
          height="2.3"
          rx=".45"
          fill="#18293d"
          stroke="#445a6f"
          strokeWidth=".21"
        />
        <rect
          x="8.67"
          y="35.1"
          width="40.05"
          height="1.51"
          fill={paint("knurl")}
        />
        <rect
          x="55.02"
          y="2.99"
          width="13.89"
          height="36.18"
          rx=".48"
          fill={paint("marine")}
          stroke="#a8c5eb"
          strokeWidth=".22"
        />
        <rect
          x="56.51"
          y="5.56"
          width="10.86"
          height="19.11"
          rx=".56"
          fill={paint("joint")}
          stroke="#3d6892"
          strokeWidth=".33"
        />
        {slots(7, (i) => (
          <g transform={"translate(57.6 " + (6.97 + 2.37 * i) + ")"}>
            <rect width="8.75" height="1.78" rx=".28" fill="#050c1b" />
            <path d="M.2 .27H8.55" stroke="#56779b" strokeWidth=".49" />
          </g>
        ))}
        <rect
          x="57.14"
          y="28.49"
          width="9.59"
          height="6.03"
          rx=".58"
          fill={paint("ink")}
          stroke="#517ba2"
          strokeWidth=".29"
        />
        <rect
          x="57.77"
          y="29.53"
          width="8.3"
          height="3.21"
          rx=".29"
          fill={paint("rail")}
        />
        <rect
          x="58.67"
          y="30.35"
          width="6.48"
          height="1.72"
          rx=".25"
          fill={paint("knurl")}
        />
        {screw(62, 4.18)}
        {screw(62, 37.5)}
        <path
          d="M1.34 41.12H70.61M3.22 43.85H68.62"
          stroke="#15426e"
          strokeWidth=".31"
        />
        <path
          d="M1.56 41.57H70.61M5.52 44.21H66.6"
          stroke="#90c5fc"
          strokeWidth=".2"
        />
      </Sheet>
    </>
  );
}
