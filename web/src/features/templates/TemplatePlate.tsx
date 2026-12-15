import { useId } from "react";
import type { Template } from "../../api/client";
import styles from "./Templates.module.css";

// A static product illustration of the template kind, not a running node.
// No indicators tied to guessed state, no imported workbench or model code.
export function TemplatePlate({ kind }: { kind: Template["kind"] }) {
  const id = useId();
  const ref = (part: string) => "url(#" + id + part + ")";
  return (
    <svg
      className={styles.plate}
      viewBox="0 0 224 176"
      aria-hidden="true"
      data-template-kind={kind}
    >
      <defs>
        <linearGradient id={id + "metal"} x2=".78" y2=".92">
          <stop stopColor="#d1e2f7" />
          <stop offset=".47" stopColor="#f2f8ff" />
          <stop offset="1" stopColor="#a8bfdb" />
        </linearGradient>
        <linearGradient id={id + "front"} x2=".2" y2="1">
          <stop stopColor="#7898ba" />
          <stop offset=".08" stopColor="#446382" />
          <stop offset=".63" stopColor="#203958" />
          <stop offset="1" stopColor="#132946" />
        </linearGradient>
        <linearGradient id={id + "side"} x2=".86" y2=".2">
          <stop stopColor="#6e8db1" />
          <stop offset="1" stopColor="#1f395b" />
        </linearGradient>
        <pattern
          id={id + "air"}
          width="3.3"
          height="3.3"
          patternUnits="userSpaceOnUse"
        >
          <rect width="3.5" height="3.5" fill="#122541" />
          <circle cx="1.5" cy="1.5" r=".95" fill="#537495" />
        </pattern>
        <radialGradient id={id + "shade"}>
          <stop stopColor="#102e53" stopOpacity=".22" />
          <stop offset="1" stopColor="#102e53" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="109" cy="136" rx="112" ry="35" fill={ref("shade")} />
      {kind === "vm" ? (
        <g strokeLinejoin="round">
          {[54, 27, 0].map((pos, i) => (
            <g key={pos} transform={"translate(0 " + pos + ")"}>
              <path
                d="M20 46 88 15 204 40 135 72Z"
                fill={ref("metal")}
                stroke="#7490b0"
              />
              <path
                d="M135 72 204 40V64L135 96Z"
                fill={ref("side")}
                stroke="#345476"
              />
              <path
                d="M20 46 135 72V96L20 70Z"
                fill={ref("front")}
                stroke="#19334f"
              />
              <g transform="matrix(1 .226 0 1 21 47)">
                <rect width="112" height="1" fill="#e1edf8" />
                <rect
                  x="2"
                  y="4"
                  width="107"
                  height="16.4"
                  rx="2"
                  fill="#132945"
                  stroke="#95b1d0"
                  strokeWidth=".85"
                />
                {[5, 24, 43, 62].map((x) => (
                  <g key={x}>
                    <rect
                      x={x}
                      y="6"
                      width="17"
                      height="12"
                      rx="1.25"
                      fill={ref("air")}
                      stroke="#7995b3"
                      strokeWidth=".65"
                    />
                    <rect
                      x={x + 1.5}
                      y="15.3"
                      width="9.8"
                      height="1"
                      fill="#c0d5eb"
                    />
                    <rect
                      x={x + 13.5}
                      y="7.2"
                      width="2.2"
                      height="2.2"
                      fill="#889bb5"
                    />
                  </g>
                ))}
                <rect x="83" y="6" width="14" height="12" fill={ref("air")} />
                <circle cx="103" cy="12" r="3.7" fill="none" stroke="#c3d9ef" />
                <path d="M0 23H113" stroke="#90a9c9" />
              </g>
              <g transform="matrix(1 -.464 0 1 136 72)">
                <path d="M2 2H67" stroke="#b6cce7" />
                <rect
                  x="9"
                  y="6"
                  width="43"
                  height="12"
                  rx="1.4"
                  fill={ref("air")}
                />
                <circle cx="61" cy="6" r="1.1" fill="#aac2df" />
                <circle cx="61" cy="18" r="1.1" fill="#aac2df" />
              </g>
              {i === 2 && (
                <g transform="matrix(1 .226 -1 .46 22 45)">
                  <path
                    d="M2 1H111V-64H2Z"
                    fill="none"
                    stroke="#e6f1ff"
                    strokeWidth="1.5"
                  />
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((y) => (
                    <path
                      key={y}
                      d={"M16 " + (-14 - y * 2.6) + "h38"}
                      stroke="#819cbb"
                      strokeWidth="1.2"
                    />
                  ))}
                  <path d="M79 -47H99V-37H79Z" fill="#91afd2" />
                  <path
                    d="M82 -44H91M82 -40H96"
                    stroke="#eff7ff"
                    strokeWidth="1.4"
                  />
                </g>
              )}
            </g>
          ))}
        </g>
      ) : (
        <use href="#nl-container" x="25" y="2" width="174" height="174" />
      )}
    </svg>
  );
}
