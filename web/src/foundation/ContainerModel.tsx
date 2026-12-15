import { useId } from "react";
import {
  defaultCamera,
  DeviceHousing,
  type Camera,
  type Housing,
} from "./DeviceHousing";

export const containerSize = { w: 50, d: 50, h: 46 };
const shell: Housing = {
  ...containerSize,
  h: containerSize.h - 6,
  z: 6,
  corner: 3,
  lip: 0.85,
  finish: "blue",
  skin: { front: "terminal", back: "layers", side: "whale", top: "lid" },
};
const layers: Housing[] = [
  { w: 46, d: 46, h: 3.5, z: 0, corner: 3, lip: 0.45, finish: "shoe" },
  { w: 49, d: 49, h: 3.5, z: 3, corner: 3, lip: 0.7, finish: "steel" },
  shell,
];

// On a distant LAN, collapse the metal plinth into the shell.
const compactLayers = [{ ...shell, z: 0, h: containerSize.h }];

export function ContainerModel({
  camera = defaultCamera,
  compact,
  selected,
}: {
  camera?: Camera;
  compact?: boolean;
  selected?: boolean;
}) {
  const id = useId();
  const paint = (name: string) => "url(#" + id + "-" + name + ")";
  return (
    <>
      <defs>
        <linearGradient id={id + "-azure"} x2=".21" y2="1">
          <stop stopColor={selected ? "#53d6ff" : "#2faafa"} />
          <stop offset=".5" stopColor={selected ? "#1487f8" : "#0878e7"} />
          <stop offset="1" stopColor="#0454b7" />
        </linearGradient>
        <linearGradient id={id + "-glass"} x2=".28" y2="1">
          <stop stopColor="#204488" />
          <stop offset="1" stopColor="#072354" />
        </linearGradient>
        <linearGradient id={id + "-cap"} x2=".9" y2=".85">
          <stop stopColor="#ccf6ff" />
          <stop offset=".5" stopColor="#76cfff" />
          <stop offset="1" stopColor="#3096f9" />
        </linearGradient>
        <linearGradient id={id + "-sheen"} x1=".14" x2=".76" y2=".54">
          <stop stopColor="#fff" stopOpacity=".48" />
          <stop offset=".6" stopColor="#fff" stopOpacity=".05" />
          <stop offset="1" stopColor="#b2eeff" stopOpacity=".32" />
        </linearGradient>
        {["terminal", "whale", "layers", "lid"].map((name) => (
          <rect
            key={name}
            id={id + "-" + name + "-glaze"}
            x="3"
            y="1"
            width="44"
            height={name === "lid" ? 46 : 39}
            rx="1.5"
            fill={paint("sheen")}
          />
        ))}
        <g id={id + "-shell"}>
          <rect x="3" y=".83" width="44" height="39.17" fill={paint("azure")} />
          <path d="M3 1h44M3 37.7h44" stroke="#b9efff" strokeWidth=".45" />
          <path d="M3 38.2h44" stroke="#083b96" strokeWidth=".65" />
          <path
            d="M3 39.45h44"
            stroke={selected ? "#fff" : "#50d9ff"}
            strokeWidth="1.1"
          />
        </g>
        <g id={id + "-whale"}>
          <use href={"#" + id + "-shell"} />
          <g fill="#fff" transform="translate(6.5 6.5)">
            <path d="M2 13h3.8v3.7H2zm4.9 0h3.8v3.7H6.9zm4.9 0h3.8v3.7h-3.8zm4.9 0h3.8v3.7h-3.8zm4.9 0h3.8v3.7h-3.8zM6.9 8.2h3.8v3.7H6.9zm4.9 0h3.8v3.7h-3.8zm4.9 0h3.8v3.7h-3.8zm0-4.8h3.8v3.7h-3.8z" />
            <path d="M.4 18h23c2.6 0 4.2-.6 5.6-1.5-1.5-1.7-1.8-4.6-.4-7.5 2.4 1.2 3.7 3.3 3.8 5.4 1.7-.5 3.3-.3 5 .6-1.2 2.4-3.3 3.7-6.7 3.5-3.2 7.1-8.8 10-17.3 10C5.6 28.5 1 25.1.4 18Z" />
          </g>
        </g>
        <g id={id + "-inset"}>
          <use href={"#" + id + "-shell"} />
          <rect
            x="6"
            y="5"
            width="38"
            height="29.5"
            rx="3"
            fill={paint("glass")}
            stroke="#69c4ff"
            strokeWidth=".6"
          />
        </g>
        <g id={id + "-terminal"}>
          <use href={"#" + id + "-inset"} />
          {!compact && (
            <>
              <path d="M7 11h36" stroke="#4171ac" strokeWidth=".48" />
              <path
                d="M10 8h.1m2.7 0h.1m2.7 0h.1"
                stroke="#83cbff"
                strokeWidth="1.35"
                strokeLinecap="round"
              />
            </>
          )}
          <path
            d="M14 16l7 6-7 6"
            fill="none"
            stroke="#f1fbff"
            strokeWidth="3.1"
            strokeLinejoin="round"
          />
          <path d="M24 28h11" stroke="#54e9ff" strokeWidth="3.1" />
        </g>
        <g id={id + "-layers"}>
          <use href={"#" + id + "-inset"} />
          {[8, 16.5, 25].map((y) => (
            <g transform={"translate(9 " + y + ")"} key={y}>
              <rect width="32" height="6.4" rx="1.4" fill={paint("azure")} />
              <path d="M3 3.2h12" stroke="#baddff" strokeWidth="1.3" />
              <path d="M24 3.2h4" stroke="#62e4ff" strokeWidth="1.6" />
            </g>
          ))}
        </g>
        <g id={id + "-lid"}>
          <path
            d="M3.4 1H46.6L49 3.4V46.6L46.6 49H3.4L1 46.6V3.4Z"
            fill={paint("cap")}
            stroke="#c9f7ff"
            strokeWidth=".48"
          />
          {!compact && (
            <>
              <rect
                x="4"
                y="4"
                width="42"
                height="42"
                rx="3.8"
                fill="none"
                stroke="#1b76d5"
                strokeWidth=".46"
              />
              <rect
                x="4.6"
                y="4.6"
                width="40.8"
                height="40.8"
                rx="3.4"
                fill="none"
                stroke="#c4efff"
                strokeWidth=".56"
              />
            </>
          )}
          <path
            d="M12 26l13 6 13-6M12 32l13 6 13-6"
            stroke="#1261b6"
            strokeWidth="2.45"
            fill="none"
            strokeLinejoin="round"
          />
          <path
            d="M10.5 20L25 12.8 39.5 20 25 27.2Z"
            strokeLinejoin="round"
            stroke="#f1fcff"
            strokeWidth="1.2"
            fill="#f1fcff"
          />
        </g>
      </defs>
      <DeviceHousing
        id={id}
        camera={camera}
        parts={compact ? compactLayers : layers}
      />
    </>
  );
}
