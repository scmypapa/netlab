import type { Edge } from "@xyflow/react";
import { useReducedMotion } from "@mantine/hooks";
import { RotateCcw, RotateCw } from "lucide-react";
import { animate } from "motion/react";
import {
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type SVGProps,
} from "react";
import { stateLabel } from "../../foundation/format";
import { workspaceMotionDuration } from "../../foundation/AnimatedPanel";
import { defaultCamera } from "../../foundation/DeviceHousing";
import { AssetModels, modelRef } from "./AssetModels";
import type { TopologyNode } from "./topology";
import type { DiagramLinks } from "./TopologyCanvas";
import { spatialScene } from "./spatialScene";
import { AssetShowcase } from "./AssetShowcase";
import type { AssetFocus } from "./useAssetFocus";
import styles from "./SpatialView.module.css";

type Props = DiagramLinks & {
  presentation: AssetFocus;
  models: string;
  flat: () => void;
  nodes: TopologyNode[];
  edges: Edge[];
  selection?: string;
  focusRequest?: { id: string };
  onSelect: (id?: string) => void;
  onContext: (id: string, x: number, y: number) => void;
  zoom: number;
  onZoom: (z: number) => void;
  home: number;
};
type Point = { x: number; y: number };
const coords = (list: Point[]) =>
  list.map((p) => p.x.toFixed(2) + "," + p.y.toFixed(2)).join(" ");
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(v, hi));
const paint = (wire?: string) =>
  ({ "--wire": wire ?? "var(--route-line)" }) as CSSProperties;

export default function SpatialView({
  presentation,
  models,
  flat,
  nodes,
  edges,
  focus,
  colors,
  locked,
  selection,
  onPort,
  onSelect,
  onContext,
  zoom,
  onZoom,
  home,
  focusRequest,
}: Props) {
  const featured = presentation.current;
  const id = useId(),
    svg = useRef<SVGSVGElement>(null);
  const [camera, setCamera] = useState(defaultCamera),
    [offset, setOffset] = useState({ x: 0, y: 0 });
  const [pointed, setPointed] = useState<string>();
  const reduced = useReducedMotion();
  const previous = useRef<{
    offset: Point;
    zoom: number;
    camera: typeof camera;
  } | null>(null);
  const motion = useRef<{ stop(): void } | null>(null);
  const moved = useRef(false);
  const drag = useRef<{
    pointer: number;
    start: Point;
    turn: typeof camera;
    origin: Point;
    pan: boolean;
    scale: number;
  } | null>(null);
  const frame = useRef(0);
  const scene = useMemo(
    () => spatialScene(nodes, edges, camera),
    [nodes, edges, camera],
  );
  const { bounds } = scene;
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const node = svg.current!;
    const measure = () =>
      setViewport({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // Use projected pixels, not object count. The gap between thresholds avoids
  // repeated detail swaps when rotating near the boundary. Every ID, label,
  // cable, hit surface and keyboard target remains mounted in either mode.
  const devicePixels =
    86 *
    zoom *
    Math.min(viewport.width / bounds.width, viewport.height / bounds.height);
  useLayoutEffect(() => {
    if (devicePixels > 0) setCompact((old) => devicePixels < (old ? 50 : 40));
  }, [devicePixels]);
  const center = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
  const view = [
    center.x - bounds.width / (2 * zoom) + offset.x,
    center.y - bounds.height / (2 * zoom) + offset.y,
    bounds.width / zoom,
    bounds.height / zoom,
  ].join(" ");
  function reset() {
    previous.current = null;
    motion.current?.stop();
    setCamera(defaultCamera);
    setOffset({ x: 0, y: 0 });
  }
  useEffect(reset, [home]);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      motion.current?.stop();
    },
    [],
  );
  function moveTo(point: Point, scale: number) {
    motion.current?.stop();
    motion.current = animate(0, 1, {
      duration: reduced ? 0 : workspaceMotionDuration / 1000,
      ease: "easeOut",
      onUpdate: (t) => {
        setOffset(
          t === 1
            ? point
            : {
                x: offset.x + (point.x - offset.x) * t,
                y: offset.y + (point.y - offset.y) * t,
              },
        );
        onZoom(t === 1 ? scale : zoom + (scale - zoom) * t);
      },
    });
  }
  function locate(id: string) {
    const item = scene.devices.find((n) => n.node.id === id)?.point;
    if (!item) return;
    const initial = (previous.current ??= { offset, zoom, camera });
    moveTo(
      { x: item.x - center.x, y: item.y - center.y },
      Math.min(24, Math.max(zoom, initial.zoom * 1.2)),
    );
  }
  function pick(id: string) {
    if (locked) return;
    onSelect(id);
    locate(id);
  }
  useEffect(() => {
    if (focusRequest) locate(focusRequest.id);
  }, [focusRequest]);
  useEffect(() => {
    const node = svg.current;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      motion.current?.stop();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      const next = clamp(zoom * Math.exp(-delta / 440), 0.4, 24);
      const matrix = node?.getScreenCTM();
      if (matrix) {
        const rect = node!.getBoundingClientRect();
        const factor = (1 - zoom / next) / matrix.a;
        setOffset((p) => ({
          x: p.x + (event.clientX - rect.left - rect.width / 2) * factor,
          y: p.y + (event.clientY - rect.top - rect.height / 2) * factor,
        }));
      }
      onZoom(next);
    };
    node?.addEventListener("wheel", wheel, { passive: false });
    return () => node?.removeEventListener("wheel", wheel);
  }, [zoom, onZoom]);
  const turn = (step: number) =>
    setCamera((old) => ({ ...old, yaw: (old.yaw + step) % 360 }));
  function control(
    key: string,
    label: string,
    activate: (target: SVGElement) => void,
    onMenu?: string,
  ): SVGProps<SVGGElement> {
    return {
      role: "button",
      tabIndex: locked ? -1 : 0,
      "aria-label": label,
      "aria-disabled": locked,
      onClick: (e) => {
        if (!locked) {
          e.stopPropagation();
          activate(e.currentTarget);
        }
      },
      onKeyDown: (e) => {
        if (!locked && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          e.stopPropagation();
          activate(e.currentTarget);
        }
      },
      onContextMenu: (e) => {
        if (onMenu && !locked) {
          e.preventDefault();
          onContext(onMenu, e.clientX, e.clientY);
        }
      },
      onMouseEnter: () => setPointed(key),
      onMouseLeave: () => setPointed(undefined),
      onFocus: () => setPointed(key),
      onBlur: () => setPointed(undefined),
    };
  }
  // Secondary hit areas reuse the primary object's selection and focus target.
  const surface = (id: string) => ({
    onClick(e: MouseEvent) {
      e.stopPropagation();
      pick(id);
    },
    onMouseEnter: () => setPointed(id),
    onMouseLeave: () => setPointed(undefined),
  });
  const deviceControl = (n: TopologyNode) =>
    control(
      n.id,
      "选择 " +
        n.data.label +
        (n.data.state && n.type !== "router"
          ? " · " + stateLabel(n.data.state)
          : ""),
      (target) => {
        if (
          (n.data.kind === "container" || n.data.kind === "vm") &&
          target instanceof SVGGraphicsElement
        ) {
          cancelAnimationFrame(frame.current);
          drag.current = null;
          presentation.open(n.id, target);
        } else pick(n.id);
      },
      n.id,
    );
  return (
    <div
      className={styles.world}
      data-present={!!featured}
      data-return={!!featured?.closing}
    >
      <div inert={!!featured} className={styles.environment}>
        <svg
          ref={svg}
          className={styles.scene}
          viewBox={view}
          data-detail={compact ? "compact" : "full"}
          aria-label="空间拓扑"
          role="group"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              turn(e.key === "ArrowLeft" ? -10 : 10);
            }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              setCamera((v) => ({
                ...v,
                pitch: clamp(v.pitch + (e.key === "ArrowUp" ? 4 : -4), 23, 59),
              }));
            }
            if (e.key === "Home") {
              reset();
              onZoom(1);
            }
          }}
          onClickCapture={(e) => {
            if (moved.current && e.detail) e.stopPropagation();
          }}
          onClick={() => {
            if (locked) return;
            onSelect(undefined);
            const saved = previous.current;
            if (!saved) return;
            previous.current = null;
            setCamera(saved.camera);
            moveTo(saved.offset, saved.zoom);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.button !== 1) return;
            if (e.button === 1) e.preventDefault();
            moved.current = false;
            motion.current?.stop();
            drag.current = {
              pointer: e.pointerId,
              start: { x: e.clientX, y: e.clientY },
              turn: camera,
              origin: offset,
              pan: e.button === 0,
              scale: 1 / (e.currentTarget.getScreenCTM()?.a || 1),
            };
          }}
          onPointerMove={(e) => {
            const action = drag.current;
            if (!action || action.pointer !== e.pointerId) return;
            const dx = e.clientX - action.start.x,
              dy = e.clientY - action.start.y;
            if (!moved.current) {
              if (Math.hypot(dx, dy) < 4) return;
              moved.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
            }
            cancelAnimationFrame(frame.current);
            frame.current = requestAnimationFrame(() => {
              if (action.pan)
                setOffset({
                  x: action.origin.x - dx * action.scale,
                  y: action.origin.y - dy * action.scale,
                });
              else
                setCamera({
                  yaw: (action.turn.yaw + dx * 0.24) % 360,
                  pitch: clamp(action.turn.pitch + dy * 0.16, 23, 59),
                });
            });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onPointerLeave={() => {
            drag.current = null;
          }}
        >
          <AssetModels id={id} camera={camera} compact={compact} />
          <defs>
            <linearGradient id={id + "-coat"} x2=".7" y2="1">
              <stop stopColor="#fff" stopOpacity=".22" />
              <stop offset="1" stopColor="#2f4869" stopOpacity=".05" />
            </linearGradient>
          </defs>
          {scene.tiles.map((tile) => {
            const { node, top, base, vertical, lines } = tile;
            const selectable = node.type === "network";
            return (
              <g
                key={node.id}
                className={styles.tile}
                data-selected={node.id === selection || node.id === pointed}
                style={paint(
                  colors.get(node.id) ??
                    (node.id === selection ? "var(--accent)" : undefined),
                )}
                {...(selectable
                  ? control(
                      node.id,
                      "选择网段 " + node.data.label,
                      () => pick(node.id),
                      node.id,
                    )
                  : {})}
              >
                <polygon points={coords(base)} className={styles.shadow} />
                {vertical.map((face, i) => (
                  <polygon
                    key={i}
                    className={styles.wall}
                    points={coords(face)}
                  />
                ))}
                <polygon points={coords(top)} className={styles.floor} />
                <polygon points={coords(top)} fill={"url(#" + id + "-coat)"} />
                {!compact &&
                  lines.map((l, i) => (
                    <polyline
                      key={i}
                      points={coords(l)}
                      className={styles.grid}
                    />
                  ))}
                {!compact &&
                  top.map((p, i) => (
                    <circle
                      key={i}
                      cx={p.x * 0.92 + tile.center.x * 0.08}
                      cy={p.y * 0.92 + tile.center.y * 0.08}
                      r={1.45}
                      className={styles.rivet}
                    />
                  ))}
              </g>
            );
          })}
          {scene.wires.map(({ edge, source, target }) => {
            const owner = edge.data?.assetId as string | undefined,
              active = focus?.interfaceId === edge.id,
              selected = Boolean(edge.data?.active) || edge.id === pointed;
            const address = edge.data?.address as string | undefined,
              wire = colors.get(edge.source) ?? "var(--route-line)";
            const points = coords([source, target]);
            return (
              <g
                key={edge.id}
                data-wire={edge.id}
                className={styles.wire}
                data-selected={selected}
                style={paint(wire)}
                {...(owner
                  ? control(edge.id, "定位端口 " + (address || edge.id), (el) =>
                      onPort(owner, edge.id, el),
                    )
                  : {})}
              >
                <polyline points={points} className={styles.socketZone} />
                <polyline points={points} className={styles.cord} />
                {[source, target].map(({ x, y }, i) => (
                  <g
                    key={i + ":" + String(active)}
                    transform={`translate(${x} ${y})`}
                  >
                    <ellipse rx={5} ry={3.5} />
                    <circle r={1.8} />
                  </g>
                ))}
                {active && (
                  <text
                    x={(source.x + target.x) / 2}
                    y={(source.y + target.y) / 2 - 11}
                  >
                    eth{edge.data?.index as number}
                  </text>
                )}
              </g>
            );
          })}
          <g className={styles.leaders}>
            {scene.labels.map(({ node, anchor, box }) => (
              <line
                key={node.id}
                x1={anchor.x}
                y1={anchor.y}
                x2={clamp(anchor.x, box.x + 10, box.x + box.width - 10)}
                y2={clamp(anchor.y, box.y, box.y + box.height)}
              />
            ))}
          </g>
          {scene.devices.map(({ node, point, scale }) => {
            const selected = selection === node.id || pointed === node.id,
              related = focus?.related === node.id;
            const transform = `translate(${point.x},${point.y}) scale(${scale})`;
            if (node.type === "network")
              return (
                <use
                  key={node.id}
                  data-switch-id={node.id}
                  transform={transform}
                  href={modelRef(id, "network", selected)}
                  className={styles.dock}
                  {...surface(node.id)}
                />
              );
            return (
              <g
                key={node.id}
                {...deviceControl(node)}
                data-model-id={node.id}
                data-active={selected}
                className={styles.object}
              >
                <title>{node.data.label + " " + node.data.secondary}</title>
                <g data-housing="" transform={transform}>
                  {(pointed === node.id || related) && (
                    <ellipse
                      rx={47}
                      ry={23}
                      fill="none"
                      stroke={related ? "var(--warning)" : "var(--accent)"}
                      strokeWidth={2}
                    />
                  )}
                  <use href={modelRef(id, node.data.kind, selected)} />
                  {/* Keep a stable hit surface while the selected model changes materials. */}
                  <rect
                    x={-36}
                    y={node.type === "router" ? -32 : -51}
                    width={72}
                    height={node.type === "router" ? 47 : 66}
                    fill="transparent"
                  />
                </g>
              </g>
            );
          })}
          {scene.labels.map(({ node, box }) => {
            const active = selection === node.id || pointed === node.id,
              related = focus?.dependents.includes(node.id);
            const { x, y, width, height } = box,
              tag = related ? "DNS" : "";
            const status =
              node.type !== "router" && node.data.kind !== "external"
                ? node.data.state
                : "";
            return (
              <g
                key={node.id}
                aria-hidden="true"
                className={styles.name}
                data-active={active}
                data-related={related}
                {...surface(node.id)}
              >
                <rect x={x} y={y} width={width} height={height} rx="7" />
                {status && (
                  <g
                    transform={`translate(${x + 16} ${y + 18})`}
                    data-state={status}
                  >
                    <circle r={6.8} />
                    <path
                      d={
                        status === "running"
                          ? "M-3 0L-1 2L3 -2"
                          : status === "failed"
                            ? "M-2 -2L2 2M2 -2L-2 2"
                            : "M-2 0H2"
                      }
                    />
                  </g>
                )}
                <text
                  x={x + (status ? 30 : 14)}
                  y={y + 23}
                  textLength={
                    node.data.label.length > 19 ? width - 44 : undefined
                  }
                  lengthAdjust="spacingAndGlyphs"
                >
                  {node.data.label}
                </text>
                {tag && (
                  <text className={styles.tag} x={x + width - 17} y={y - 6}>
                    {tag}
                  </text>
                )}
              </g>
            );
          })}
          {scene.networkLabels.map(({ node, x, y, width }) => (
            <g
              key={node.id}
              className={styles.caption}
              style={paint(colors.get(node.id))}
              {...surface(node.id)}
            >
              <text
                x={x}
                y={y}
                textLength={
                  [...node.data.label].length > 17 ? width : undefined
                }
                lengthAdjust="spacingAndGlyphs"
              >
                {node.data.label}
              </text>
              <text
                x={x}
                y={y + 24}
                textLength={node.data.secondary.length > 32 ? width : undefined}
                lengthAdjust="spacingAndGlyphs"
              >
                {node.data.secondary}
              </text>
            </g>
          ))}
        </svg>
        <div className={styles.turn}>
          <button
            title="向左旋转"
            aria-label="向左旋转"
            onClick={() => turn(-15)}
          >
            <RotateCcw size={16} />
          </button>
          <button
            title="向右旋转"
            aria-label="向右旋转"
            onClick={() => turn(15)}
          >
            <RotateCw size={16} />
          </button>
        </div>
      </div>
      {featured && (
        <AssetShowcase
          camera={camera}
          nodes={nodes}
          models={models}
          presentation={presentation}
          session={featured}
          locked={locked}
          focus={focus}
          flat={flat}
        />
      )}
    </div>
  );
}
