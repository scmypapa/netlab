import { memo, useId } from "react";
import type { Band } from "./nodePressure";
import styles from "./NodeInventory.module.css";

// An inline, front-facing register. A warm vent is a load cue; the measured
// cause and headroom sit next to it. Never substitute temperature readings.
export const RackSignal = memo(function RackSignal({ band }: { band: Band }) {
  const id = useId();
  const hot = band === "constrained" || band === "elevated";
  const paint = (part: string) => "url(#" + id + part + ")";
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 104 84"
      width="102"
      height="82"
      data-rack={band}
      className={styles.rack}
    >
      <defs>
        <linearGradient id={id + "lid"} x2="0.74" y2="1">
          <stop stopColor="#a7bfdc" />
          <stop offset="0.54" stopColor="#e1ecf6" />
          <stop offset="1" stopColor="#7290b1" />
        </linearGradient>
        <linearGradient id={id + "edge"} x2="0" y2="1">
          <stop stopColor="#bcd0ea" />
          <stop offset=".23" stopColor="#738ead" />
          <stop offset="1" stopColor="#334e71" />
        </linearGradient>
        <radialGradient id={id + "halo"}>
          <stop stopColor="currentColor" stopOpacity=".45" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <pattern
          id={id + "vents"}
          width="3.5"
          height="3.5"
          patternUnits="userSpaceOnUse"
        >
          <path fill="#0b172c" d="M0 0H3.6V3.6H0Z" />
          <rect
            x=".4"
            y=".35"
            width="2"
            height="2"
            rx=".45"
            fill="currentColor"
            opacity={hot ? ".85" : ".4"}
          />
        </pattern>
      </defs>
      <ellipse cx="52" cy="69" rx="45" ry="6" fill="#1d304b" opacity=".1" />
      {hot && (
        <g className={styles.plume}>
          <ellipse cx="63" cy="19" rx="39" ry="18" fill={paint("halo")} />
          <path
            d="M53 16q3-3 0-6t0-6M64 14q3-3 0-6t0-6M75 16q3-3 0-6t0-6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
        </g>
      )}
      {[51, 34, 17].map((y) => (
        <g key={y} transform={"translate(0 " + y + ")"}>
          <path
            d="M10 8 20 0H84L94 8V19L10 19Z"
            fill={paint("lid")}
            stroke="#486686"
            strokeWidth=".65"
          />
          <path
            d="M33 5H69M35 3H67"
            stroke="#486686"
            strokeWidth=".75"
            opacity=".64"
          />
          <rect
            x="9"
            y="8"
            width="86"
            height="13"
            rx="2.1"
            fill={paint("edge")}
          />
          <rect
            x="11"
            y="9.3"
            width="82"
            height="10.5"
            rx="1.2"
            fill="#142943"
            stroke="#213c57"
          />
          {[14, 29, 44, 59].map((x) => (
            <g key={x}>
              <rect
                x={x}
                y="10.4"
                width="13.4"
                height="8"
                rx="1"
                fill={paint("vents")}
                stroke="#7693af"
                strokeWidth=".55"
              />
              <path
                d={"M" + (x + 0.8) + " 17.2h8"}
                stroke="#c5d6e9"
                strokeWidth=".66"
              />
            </g>
          ))}
          <path d="M76 11v7M79 11v7" stroke="#526880" strokeWidth="1.25" />
          <rect
            x="83"
            y="12"
            width="7"
            height="4"
            rx="1.4"
            fill="currentColor"
          />
          {hot && (
            <ellipse cx="83" cy="14" rx="20" ry="7" fill={paint("halo")} />
          )}
        </g>
      ))}
    </svg>
  );
});
