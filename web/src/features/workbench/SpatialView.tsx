import type { Edge } from "@xyflow/react";
import { useReducedMotion } from "@mantine/hooks";
import { RotateCcw, RotateCw } from "lucide-react";
import { useSpatialViewport } from "./useSpatialViewport";
import {
  useEffect,
  useImperativeHandle,
  type Ref,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type SVGProps,
} from "react";
import { stateLabel } from "../../foundation/format";
import { defaultCamera } from "../../foundation/DeviceHousing";
import { AssetModels, modelRef } from "./AssetModels";
import type { TopologyNode } from "./topology";
import type { DiagramLinks } from "./TopologyCanvas";
import { spatialLayout, spatialScene } from "./spatialScene";
import { AssetShowcase } from "./AssetShowcase";
import type { AssetFocus } from "./useAssetFocus";
import styles from "./SpatialView.module.css";

export type SpatialControls = {
  reset(): void;
  zoomBy(factor: number): void;
  frame(ids: string[], auto?: boolean): void;
  stop(): void;
};
export type SpatialActivity = {
  wires: Map<
    string,
    { color: string; reverse: boolean; pulse: boolean; label: string }
  >;
  focus?: Set<string>;
  source?: string;
  target?: string;
  severity?: number;
  paused: boolean;
};
type Props = DiagramLinks &
  (
    | {
        presentation: AssetFocus;
        models: string;
        flat: () => void;
        activity?: never;
      }
    | {
        activity: SpatialActivity;
        presentation?: never;
        models?: never;
        flat?: never;
      }
  ) & {
    nodes: TopologyNode[];
    edges: Edge[];
    selection?: string;
    focusRequest?: { id: string };
    onSelect: (id?: string) => void;
    onContext: (id: string, x: number, y: number) => void;
    ref: Ref<SpatialControls>;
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
  activity,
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
  ref,
  focusRequest,
}: Props) {
  const featured = presentation?.current;
  const reduced = useReducedMotion();
  const id = useId();
  const [camera, setCamera] = useState(defaultCamera);
  const [pointed, setPointed] = useState<string>();
  const previous = useRef<{
    view: Point & { zoom: number };
    camera: typeof camera;
  } | null>(null);
  const moved = useRef(false);
  const drag = useRef<{
    pointer: number;
    start: Point;
    turn: typeof camera;
    origin: Point & { zoom: number };
    dx: number;
    dy: number;
    pan: boolean;
    scale: number;
  } | null>(null);
  const dragFrame = useRef(0);
  const layout = useMemo(() => spatialLayout(nodes), [nodes]);
  const scene = useMemo(
    () => spatialScene(layout, edges, camera),
    [layout, edges, camera],
  );
  const viewport = useSpatialViewport(scene.bounds);
  const { svg, viewBox, compact } = viewport;
  function reset() {
    previous.current = null;
    saved.current = null;
    setCamera(defaultCamera);
    viewport.reset();
  }
  useImperativeHandle(ref, () => ({
    reset,
    zoomBy: viewport.zoomBy,
    stop: () => {
      viewport.interrupt();
      saved.current = null;
    },
    frame,
  }));
  useEffect(() => {
    const current = svg.current;
    if (!activity || !current) return;
    function sync() {
      if (activity?.paused || document.hidden) current?.pauseAnimations();
      else current?.unpauseAnimations();
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [activity?.paused, svg]);
  const saved = useRef<typeof viewport.live.current | null>(null);
  function frame(ids: string[], auto = false) {
    if (!ids.length) {
      if (saved.current) viewport.moveTo(saved.current, auto ? 1.9 : 0.78);
      saved.current = null;
      return;
    }
    const points = scene.devices
      .filter((d) => ids.includes(d.node.id))
      .map((d) => d.point);
    if (!points.length) return;
    saved.current ??= viewport.live.current;
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const x = Math.min(...xs),
      y = Math.min(...ys),
      w = Math.max(...xs) - x,
      h = Math.max(...ys) - y;
    const { fit, size } = viewport;
    const zoom = fit
      ? Math.min(
          size.width / (w + 470),
          size.height / (h + 315),
          Math.max(1.12, fit * 1.35),
        ) / fit
      : 1;
    viewport.moveTo(
      {
        x: x + w / 2 - viewport.center.x,
        y: y + h / 2 - viewport.center.y - 30,
        zoom: clamp(zoom, 1, 24),
      },
      auto ? 2.2 : 1.05,
    );
  }
  useEffect(() => () => cancelAnimationFrame(dragFrame.current), []);
  function locate(id: string) {
    const item = scene.devices.find((n) => n.node.id === id)?.point;
    if (!item) return;
    const view = viewport.live.current;
    const initial = (previous.current ??= { view, camera });
    viewport.moveTo({
      x: item.x - viewport.center.x,
      y: item.y - viewport.center.y,
      zoom: Math.min(24, Math.max(view.zoom, initial.view.zoom * 1.2)),
    });
  }
  function pick(id: string) {
    if (locked) return;
    onSelect(id);
    if (!activity) locate(id);
  }
  useEffect(() => {
    if (focusRequest) locate(focusRequest.id);
  }, [focusRequest]);
  function paintDrag(action: NonNullable<typeof drag.current>) {
    const { dx, dy, origin, turn } = action;
    if (action.pan)
      viewport.preview({
        ...origin,
        x: origin.x - dx * action.scale,
        y: origin.y - dy * action.scale,
      });
    else
      setCamera({
        yaw: (turn.yaw + dx * 0.24) % 360,
        pitch: clamp(turn.pitch + dy * 0.16, 23, 59),
      });
  }
  function endDrag() {
    const action = drag.current;
    if (!action) return;
    drag.current = null;
    if (dragFrame.current) {
      cancelAnimationFrame(dragFrame.current);
      dragFrame.current = 0;
      paintDrag(action);
    }
    if (action.pan && moved.current) viewport.commit();
  }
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
      onMouseEnter: () => !drag.current && setPointed(key),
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
    onMouseEnter: () => !drag.current && setPointed(id),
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
          presentation &&
          (n.data.kind === "container" || n.data.kind === "vm") &&
          target instanceof SVGGraphicsElement
        ) {
          endDrag();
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
      data-observing={!!activity}
    >
      <div inert={!!featured} className={styles.environment}>
        <div
          ref={viewport.port}
          className={styles.viewport}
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
            viewport.moveTo(saved.view);
          }}
          onPointerDown={(e) => {
            if ((e.button !== 0 && e.button !== 1) || !viewport.fit) return;
            if (e.button === 1) e.preventDefault();
            moved.current = false;
            viewport.commit();
            drag.current = {
              pointer: e.pointerId,
              start: { x: e.clientX, y: e.clientY },
              turn: camera,
              origin: viewport.live.current,
              dx: 0,
              dy: 0,
              pan: e.button === 0,
              scale: 1 / (viewport.fit * viewport.live.current.zoom),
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
            action.dx = dx;
            action.dy = dy;
            if (!dragFrame.current)
              dragFrame.current = requestAnimationFrame(() => {
                dragFrame.current = 0;
                paintDrag(action);
              });
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={endDrag}
        >
          <svg
            ref={svg}
            className={styles.scene}
            viewBox={viewBox}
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
                  pitch: clamp(
                    v.pitch + (e.key === "ArrowUp" ? 4 : -4),
                    23,
                    59,
                  ),
                }));
              }
              if (e.key === "Home") {
                reset();
              }
            }}
          >
            <AssetModels id={id} camera={camera} compact={compact} />
            <defs>
              {activity?.severity && (
                <filter
                  id={id + "-target"}
                  x="-25%"
                  y="-35%"
                  width="150%"
                  height="170%"
                  colorInterpolationFilters="sRGB"
                >
                  <feColorMatrix
                    values={
                      activity.severity === 1
                        ? ".52 1.18 .43 0 .13 .10 .27 .19 0 -.048 .09 .26 .18 0 -.002 0 0 0 1 0"
                        : activity.severity === 2
                          ? ".52 1.18 .43 0 .13 .31 .70 .32 0 .02 .09 .23 .16 0 -.01 0 0 0 1 0"
                          : ".23 .32 .16 0 .06 .2 .64 .27 0 .14 .47 .9 .57 0 .18 0 0 0 1 0"
                    }
                  />
                </filter>
              )}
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
                  data-dim={activity?.focus && !activity.focus.has(node.id)}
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
                  <polygon
                    points={coords(top)}
                    fill={"url(#" + id + "-coat)"}
                  />
                  {!compact && lines.length > 0 && (
                    <path
                      className={styles.grid}
                      d={lines.map((line) => "M" + coords(line)).join("")}
                    />
                  )}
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
              const signal = activity?.wires.get(edge.id);
              const pulse = signal?.pulse && !reduced;
              const gradient = id + "-wire-" + edge.id;
              const a = signal?.reverse ? target : source,
                b = signal?.reverse ? source : target;
              const dx = b.x - a.x,
                dy = b.y - a.y;
              return (
                <g
                  key={edge.id}
                  data-wire={edge.id}
                  className={styles.wire}
                  data-selected={selected}
                  style={paint(signal?.color ?? wire)}
                  data-dim={activity?.focus && !signal?.pulse}
                  data-flow={
                    signal?.pulse ? "pulse" : signal ? "active" : undefined
                  }
                  {...(activity || owner
                    ? control(
                        edge.id,
                        activity
                          ? (signal?.label ?? "查看接口流量")
                          : "定位端口 " + (address || edge.id),
                        (el) => onPort(owner ?? edge.source, edge.id, el),
                      )
                    : {})}
                >
                  <polyline points={points} className={styles.socketZone} />
                  {pulse && (
                    <linearGradient
                      id={gradient}
                      gradientUnits="userSpaceOnUse"
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                    >
                      <stop
                        offset="0"
                        stopColor={signal.color}
                        stopOpacity=".57"
                      />
                      <stop offset=".24" stopColor={signal.color} />
                      <stop offset=".32" stopColor="#fffbef" />
                      <stop
                        offset=".335"
                        stopColor={signal.color}
                        stopOpacity=".57"
                      />
                      <animateTransform
                        attributeName="gradientTransform"
                        type="translate"
                        from={-0.32 * dx + " " + -0.32 * dy}
                        to={0.68 * dx + " " + 0.68 * dy}
                        dur="2.4s"
                        repeatCount="indefinite"
                      />
                    </linearGradient>
                  )}
                  <polyline
                    points={points}
                    className={styles.cord}
                    style={
                      pulse ? { stroke: "url(#" + gradient + ")" } : undefined
                    }
                  />
                  {pulse && (
                    <circle
                      r={5.5}
                      className={styles.particle}
                      pointerEvents="none"
                    >
                      <animateMotion
                        path={"M" + coords([a]) + "L" + coords([b])}
                        dur="2.4s"
                        repeatCount="indefinite"
                      />
                      <animate
                        attributeName="opacity"
                        values="0;1;1;0"
                        keyTimes="0;.05;.95;1"
                        dur="2.4s"
                        repeatCount="indefinite"
                      />
                    </circle>
                  )}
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
            <path
              className={styles.leaders}
              d={scene.labels
                .filter(
                  ({ node }) => !activity?.focus || activity.focus.has(node.id),
                )
                .map(({ anchor, box }) => {
                  const x = clamp(anchor.x, box.x + 10, box.x + box.width - 10);
                  const y = clamp(anchor.y, box.y, box.y + box.height);
                  return "M" + coords([anchor, { x, y }]);
                })
                .join("")}
            />
            {scene.devices.map(({ node, point, scale }) => {
              const selected = selection === node.id || pointed === node.id,
                related = focus?.related === node.id;
              const transform = `translate(${point.x},${point.y}) scale(${scale})`;
              if (node.type === "network")
                return (
                  <g
                    key={node.id}
                    data-switch-id={node.id}
                    transform={transform}
                    className={styles.dock}
                    data-dim={activity?.focus && !activity.focus.has(node.id)}
                    {...surface(node.id)}
                  >
                    <use
                      href={modelRef(id, "network", selected)}
                      pointerEvents="none"
                    />
                    <rect
                      x={-44}
                      y={-38}
                      width={88}
                      height={59}
                      fill="transparent"
                    />
                  </g>
                );
              return (
                <g
                  key={node.id}
                  {...deviceControl(node)}
                  data-model-id={node.id}
                  data-active={selected}
                  className={styles.object}
                  data-dim={activity?.focus && !activity.focus.has(node.id)}
                  data-target={activity?.target === node.id}
                  data-source={activity?.source === node.id}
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
                    <use
                      href={modelRef(id, node.data.kind, selected)}
                      filter={
                        activity?.target === node.id && activity.severity
                          ? "url(#" + id + "-target)"
                          : undefined
                      }
                    />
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
                  data-dim={activity?.focus && !activity.focus.has(node.id)}
                  transform={`translate(${x} ${y})`}
                  data-active={active}
                  data-related={related}
                  {...surface(node.id)}
                >
                  <rect width={width} height={height} rx="7" />
                  {status && (
                    <g transform="translate(16 18)" data-state={status}>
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
                    x={status ? 30 : 14}
                    y={23}
                    textLength={
                      node.data.label.length > 19 ? width - 44 : undefined
                    }
                    lengthAdjust="spacingAndGlyphs"
                  >
                    {node.data.label}
                  </text>
                  {tag && (
                    <text className={styles.tag} x={width - 17} y={-6}>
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
                data-dim={activity?.focus && !activity.focus.has(node.id)}
                transform={`translate(${x} ${y})`}
                style={paint(colors.get(node.id))}
                {...surface(node.id)}
              >
                <text
                  textLength={
                    [...node.data.label].length > 17 ? width : undefined
                  }
                  lengthAdjust="spacingAndGlyphs"
                >
                  {node.data.label}
                </text>
                <text
                  y={24}
                  textLength={
                    node.data.secondary.length > 32 ? width : undefined
                  }
                  lengthAdjust="spacingAndGlyphs"
                >
                  {node.data.secondary}
                </text>
              </g>
            ))}
          </svg>
        </div>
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
      {featured && presentation && (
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
