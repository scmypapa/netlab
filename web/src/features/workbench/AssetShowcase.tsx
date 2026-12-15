import { useSpatialFrame } from "./useSpatialViewport";
import { useReducedMotion } from "@mantine/hooks";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Grid2X2,
  PanelRightOpen,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { modelRef } from "./AssetModels";
import { projection, type Camera } from "../../foundation/DeviceHousing";
import { StudioModel } from "./StudioModel";
import type { TopologyNode } from "./topology";
import { anchorOf, returnTime, type AssetFocus } from "./useAssetFocus";
import type { AddressFocus } from "./useAddressEdit";
import styles from "./AssetShowcase.module.css";

type Session = NonNullable<AssetFocus["current"]>;
type Props = {
  session: Session;
  presentation: AssetFocus;
  models: string;
  camera: Camera;
  nodes: TopologyNode[];
  locked: boolean;
  focus?: AddressFocus;
  flat: () => void;
};
const limit = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const pose = (camera: Camera, dx: number, dy: number) => ({
  yaw: (camera.yaw + dx) % 360,
  pitch: limit(camera.pitch + dy, 15, 59),
});

// The scene stays mounted. Only this single detailed housing changes projection
// while dragging; no world layout, connection routing or server view is updated.
export function AssetShowcase({
  session,
  presentation,
  models,
  nodes,
  camera,
  locked,
  focus,
  flat,
}: Props) {
  const devices = useMemo(() => {
    // Graph order follows depth and layout. The gallery follows the spec so a
    // camera turn or layout update cannot silently reorder the next device.
    const byId = new Map(nodes.map((n) => [n.id, n]));
    return presentation.assets.flatMap((a) => byId.get(a.id) ?? []);
  }, [nodes, presentation.assets]);
  const index = devices.findIndex((n) => n.id === session.id),
    node = devices[index];
  const [lens, setLens] = useState(camera);
  const id = useId(),
    stage = useRef<HTMLDivElement>(null),
    mount = useRef<HTMLDivElement>(null);
  const currentChoice = useRef<HTMLButtonElement>(null),
    expand = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion(false, { getInitialValueInEffect: false });
  const { port } = useSpatialFrame(reduced, { folded: session.folded });
  const drag = useRef<{
    pointer: number;
    x: number;
    y: number;
    camera: Camera;
    moved: boolean;
    pending?: number;
    dx: number;
    dy: number;
  } | null>(null);
  const frame = useRef(0);
  const endDrag = useCallback(() => {
    const op = drag.current;
    if (op?.pending !== undefined) cancelAnimationFrame(op.pending);
    drag.current = null;
  }, []);
  const previous = useRef(session.id);
  const interrupted = useRef<{ transform: string; opacity: string } | null>(
    null,
  );
  const { closing, folded } = session;
  const { close, choose } = presentation;
  const rotate = (deg: number, tilt = 0) => {
    endDrag();
    cancelAnimationFrame(frame.current);
    setLens((c) => pose(c, deg, tilt));
  };
  // Only the explicit view shortcut moves the lens automatically. It takes the
  // shortest arc; grabbing the turntable or changing the asset interrupts it.
  const turnTo = (to: Camera) => {
    endDrag();
    cancelAnimationFrame(frame.current);
    if (reduced) return setLens(to);
    const delta = ((to.yaw - lens.yaw + 900) % 360) - 180;
    const duration = 320 + Math.abs(delta) * 1.8;
    const start = performance.now();
    const tick = (now: number) => {
      const t = limit((now - start) / duration, 0, 1);
      if (t === 1) return setLens(to);
      const weight = t * t * (3 - 2 * t);
      setLens(pose(lens, delta * weight, (to.pitch - lens.pitch) * weight));
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };
  const page = (amount: number) => {
    if (locked || closing || devices.length <= 1) return;
    choose(devices[(index + amount + devices.length) % devices.length].id);
  };
  useLayoutEffect(() => {
    return () => {
      cancelAnimationFrame(frame.current);
      endDrag();
    };
  }, [session.id, closing, reduced, endDrag]);
  useLayoutEffect(() => {
    (folded ? expand.current : stage.current)?.focus({ preventScroll: true });
  }, [folded]);
  useLayoutEffect(() => {
    const el = currentChoice.current;
    const rail = el?.parentElement;
    if (!el || !rail) return;
    // Scroll only the strip. scrollIntoView could also move the page or camera.
    const item =
      rail.querySelector<HTMLButtonElement>('[data-related="true"]') ?? el;
    const left = item.offsetLeft - (rail.clientWidth - item.offsetWidth) / 2;
    rail.scrollTo({
      left,
      behavior:
        reduced || previous.current === session.id ? "instant" : "smooth",
    });
  }, [session.id, reduced, focus?.related]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        locked ||
        focus ||
        closing ||
        document.querySelector(
          '[role="dialog"]:not([aria-hidden="true"]),[role="menu"],[role="listbox"]',
        )
      )
        return;
      e.preventDefault();
      close();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [close, locked, focus, closing]);

  // FLIP against the original SVG housing, not the transparent target or label.
  // A fast switch interrupts the previous arrival instead of remounting the
  // stage. Focus and hit-testing remain on a stationary button throughout.
  useLayoutEffect(() => {
    const el = mount.current;
    const switched = previous.current !== session.id;
    previous.current = session.id;
    if (!el || reduced || !el.animate) return;
    // After browsing several devices, return the visible one to its own
    // socket. Keyboard focus still belongs to the original entry point.
    const target =
      closing && session.trigger.dataset.modelId !== session.id
        ? session.trigger.ownerSVGElement?.querySelector<SVGGElement>(
            '[data-model-id="' + CSS.escape(session.id) + '"]',
          )
        : session.trigger;
    const anchor = closing && target ? anchorOf(target) : session.origin;
    const cut = interrupted.current;
    interrupted.current = null;
    const rect = el.parentElement!.getBoundingClientRect();
    if (!rect.width) return;
    const x = rect.left + rect.width / 2,
      y = rect.top + rect.height / 2;
    const home = anchor
      ? `translate3d(${anchor.x - x}px,${anchor.y - y}px,0) scale(${(anchor.scale * 112) / rect.width})`
      : "scale(.76)";
    const rest = "translate3d(0px,0px,0px) scale(1)";
    const frames = closing
      ? [
          cut ?? { transform: rest, opacity: 1 },
          { transform: home, opacity: 0 },
        ]
      : switched
        ? [
            cut ?? {
              transform: "translate3d(0,8px,0) scale(.96)",
              opacity: 0.78,
            },
            { transform: rest, opacity: 1 },
          ]
        : [
            { transform: home, opacity: 0.92 },
            {
              transform: "translate3d(0px,-4px,0px) scale(1.012)",
              opacity: 1,
              offset: 0.79,
            },
            { transform: rest, opacity: 1 },
          ];
    const animation = el.animate(frames, {
      duration: closing ? returnTime : switched ? 300 : 620,
      easing: closing
        ? "cubic-bezier(.38,0,.26,1)"
        : "cubic-bezier(.22,.78,.24,1)",
      fill: "both",
    });
    return () => {
      if (animation.playState === "running") {
        const { transform, opacity } = getComputedStyle(el);
        interrupted.current = { transform, opacity };
      }
      animation.cancel();
    };
  }, [session.id, closing, session.trigger, session.origin, reduced]);

  function move(event: PointerEvent<HTMLDivElement>, last: boolean) {
    const op = drag.current;
    if (!op || op.pointer !== event.pointerId) return;
    const dx = event.clientX - op.x,
      dy = event.clientY - op.y;
    if (Math.hypot(dx, dy) > 5) op.moved = true;
    if (last) {
      // Pointer-up is authoritative even if the last move did not paint yet.
      endDrag();
      if (op.moved) setLens(pose(op.camera, dx * 0.44, dy * 0.2));
      else if (!locked) close();
      return;
    }
    if (!op.moved) return;
    // Coalesce high-rate pen/mouse samples without cancelling the same frame
    // repeatedly. Only the final position in a frame needs a camera transform.
    op.dx = dx;
    op.dy = dy;
    if (op.pending === undefined) {
      op.pending = requestAnimationFrame(() => {
        op.pending = undefined;
        if (drag.current === op)
          setLens(pose(op.camera, op.dx * 0.44, op.dy * 0.2));
      });
    }
  }
  // Dragging the active device shouldn't rebuild one thumbnail per asset.
  const thumbnails = useMemo(
    () =>
      devices.map((item) => {
        const active = item.id === session.id;
        const related = focus?.dependents.includes(item.id);
        return (
          <button
            key={item.id}
            ref={active ? currentChoice : undefined}
            title={item.data.label}
            aria-label={"展示 " + item.data.label}
            aria-pressed={active}
            data-focus-choice={item.id}
            data-affected={!!related}
            data-related={item.id === focus?.related}
            disabled={locked}
            onClick={() => choose(item.id)}
          >
            <svg viewBox="-49 -70 98 100" aria-hidden="true">
              <use
                href={modelRef(
                  models,
                  item.data.kind === "vm" ? "vm" : "container",
                  active,
                )}
              />
            </svg>
            <span>{item.data.label}</span>
            {related && <b>DNS</b>}
          </button>
        );
      }),
    [devices, session.id, focus, locked, models, choose],
  );
  if (!node) return null;
  const kind = node.data.kind === "vm" ? "vm" : "container";
  const target = rear(kind);
  const back = lens.yaw === target.yaw && lens.pitch === target.pitch;
  const action = back ? "恢复视角" : "查看背面";
  return (
    <section
      className={styles.stage}
      data-focus-id={node.id}
      data-exit={closing}
      data-folded={folded}
      aria-label={"聚焦 " + node.data.label}
      inert={closing}
    >
      <div
        className={styles.backdrop}
        data-focus-backdrop=""
        ref={stage}
        role="group"
        aria-label="旋转模型"
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End PageUp PageDown"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight")
            rotate(e.key === "ArrowLeft" ? -12 : 12);
          else if (e.key === "ArrowUp" || e.key === "ArrowDown")
            rotate(0, e.key === "ArrowUp" ? 4 : -4);
          else if (e.key === "Home" || e.key === "End") {
            endDrag();
            cancelAnimationFrame(frame.current);
            setLens(e.key === "Home" ? camera : target);
          } else if (!locked && (e.key === "PageDown" || e.key === "PageUp"))
            page(e.key === "PageDown" ? 1 : -1);
          else return;
          e.preventDefault();
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || closing) return;
          cancelAnimationFrame(frame.current);
          endDrag();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            pointer: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            camera: lens,
            moved: false,
            dx: 0,
            dy: 0,
          };
        }}
        onPointerMove={(e) => move(e, false)}
        onPointerUp={(e) => move(e, true)}
        onLostPointerCapture={(e) => {
          if (drag.current?.pointer === e.pointerId) endDrag();
        }}
      >
        <div ref={port} className={styles.exhibit}>
          <div
            className={styles.modelPosition}
            data-focus-model=""
            data-yaw={lens.yaw}
            data-pitch={lens.pitch}
            style={{
              transform:
                "translateY(" + (-ground(lens).lift * 100) / 112 + "%)",
            }}
          >
            <Turntable camera={lens} kind={kind} />
            <div className={styles.body} ref={mount}>
              <svg viewBox="-56 -76 112 112" aria-hidden="true">
                <StudioModel id={id} camera={lens} kind={kind} />
              </svg>
            </div>
            <button
              className={styles.hit}
              aria-label={"收起 " + node.data.label}
              aria-disabled={locked}
              onClick={(e) => {
                if (e.detail === 0 && !locked) close();
              }}
            />
          </div>
        </div>
      </div>
      <div className={styles.head}>
        <div className={styles.back}>
          <button
            disabled={locked}
            aria-label="退出聚焦"
            title="退出聚焦"
            onClick={close}
          >
            <ArrowLeft size={18} />
            <span>返回拓扑</span>
          </button>
          <button
            disabled={locked}
            aria-label="平面"
            title="在平面中查看"
            onClick={flat}
          >
            <Grid2X2 size={16} />
          </button>
        </div>
        <div className={styles.turn}>
          <button
            title="向左旋转"
            aria-label="向左旋转"
            onClick={() => rotate(-15)}
          >
            <RotateCcw size={17} />
          </button>
          <button
            title={action + (back ? " (Home)" : " (End)")}
            aria-label={action}
            data-camera-view=""
            onClick={() => turnTo(back ? camera : target)}
          >
            <Orientation camera={lens} kind={kind} />
          </button>
          <button
            title="向右旋转"
            aria-label="向右旋转"
            onClick={() => rotate(15)}
          >
            <RotateCw size={17} />
          </button>
          {folded && (
            <button
              ref={expand}
              className={styles.expand}
              title="展开操作栏"
              aria-label="展开操作栏"
              onClick={presentation.fold}
            >
              <PanelRightOpen size={19} />
            </button>
          )}
        </div>
      </div>
      {devices.length > 1 ? (
        <nav className={styles.deck} aria-label="切换资产">
          <button
            aria-label="上一台"
            title="上一台"
            disabled={locked}
            onClick={() => page(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <div className={styles.rail}>{thumbnails}</div>
          <button
            aria-label="下一台"
            title="下一台"
            disabled={locked}
            onClick={() => page(1)}
          >
            <ChevronRight size={20} />
          </button>
        </nav>
      ) : (
        <div className={styles.single}>{node.data.label}</div>
      )}
    </section>
  );
}

// The housing and the platter share model units, camera and ground (z=0).
// A fixed CSS ellipse lifts the feet at low angles and clips them at high ones.
const radius = 52;
const depth = 2.4;
function ground(camera: Camera) {
  const project = projection({ yaw: 0, pitch: camera.pitch });
  const elevation = project([0, 1, 0]).y;
  const bevel = project([0, 0, -depth]).y;
  return {
    elevation,
    bevel,
    lift: Math.max(0, radius * elevation + bevel - 33),
  };
}
type Kind = "container" | "vm";

// +Y is the rack front. The container emblem faces +X.
// Slightly off-axis rear views make both the back and the enclosure depth visible.
const rear = (kind: Kind): Camera => ({
  yaw: kind === "vm" ? 165 : 255,
  pitch: 17,
});

const Turntable = memo(function Turntable({
  camera,
  kind,
}: {
  camera: Camera;
  kind: Kind;
}) {
  const id = useId();
  const { elevation, bevel } = ground(camera);
  const ry = radius * elevation;
  const yaw = camera.yaw - (kind === "vm" ? 0 : 90);
  const side = `M -${radius} 0 a ${radius} ${ry} 0 0 0 ${radius * 2} 0 v ${bevel} a ${radius} ${ry} 0 0 1 -${radius * 2} 0 Z`;
  return (
    <svg
      className={styles.orbit}
      viewBox="-56 -76 112 112"
      aria-hidden="true"
      data-turntable=""
    >
      <defs>
        <radialGradient id={id + "-foot"}>
          <stop stopColor="var(--foot)" stopOpacity=".44" />
          <stop offset=".78" stopColor="var(--foot)" stopOpacity=".28" />
          <stop offset=".93" stopColor="var(--foot)" stopOpacity=".09" />
          <stop offset="1" stopColor="var(--foot)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + "-edge"} x2="1" y2="0">
          <stop stopColor="var(--edge-dark)" />
          <stop offset=".08" stopColor="var(--edge-mid)" />
          <stop offset=".23" stopColor="var(--edge-light)" />
          <stop offset=".48" stopColor="var(--edge-mid)" />
          <stop offset=".78" stopColor="var(--edge-dark)" />
          <stop offset=".94" stopColor="var(--edge-mid)" />
          <stop offset="1" stopColor="var(--edge-dark)" />
        </linearGradient>
        <linearGradient id={id + "-face"} x2=".72" y2="1">
          <stop stopColor="var(--plate-light)" />
          <stop offset=".52" stopColor="var(--plate-mid)" />
          <stop offset="1" stopColor="var(--plate-shadow)" />
        </linearGradient>
        <linearGradient id={id + "-rim"} x2=".76" y2=".4">
          <stop stopColor="var(--edge-mid)" />
          <stop offset=".25" stopColor="var(--edge-light)" />
          <stop offset=".68" stopColor="var(--edge-light)" />
          <stop offset="1" stopColor="var(--edge-mid)" />
        </linearGradient>
      </defs>
      <ellipse
        cx="1.4"
        cy={bevel + 1.6}
        rx={radius + 7}
        ry={ry + 3.65}
        fill={"url(#" + id + "-foot)"}
      />
      <ellipse
        cy={bevel + 0.22}
        rx={radius - 0.45}
        ry={ry + 0.26}
        fill="var(--edge-dark)"
        opacity=".55"
      />
      <path d={side} fill={"url(#" + id + "-edge)"} />
      <ellipse
        data-ground=""
        rx={radius}
        ry={ry}
        fill={"url(#" + id + "-face)"}
        stroke={"url(#" + id + "-rim)"}
        strokeWidth=".42"
      />
      <g transform={"scale(1 " + elevation + ")"}>
        <circle r={radius - 1.3} className={styles.rim} />
        <circle r={radius - 1.7} className={styles.highlight} />
        <g transform={"rotate(" + yaw + ")"} data-dial="">
          <circle
            r={radius - 3.2}
            pathLength="72"
            strokeDasharray=".068 .932"
            className={styles.ticks}
          />
          <circle
            r={radius - 3.5}
            pathLength="12"
            strokeDasharray=".016 .984"
            className={styles.major}
          />
          <path
            d="M-8.5 48.76 A49.5 49.5 0 0 0 8.5 48.76"
            className={styles.index}
          />
          <path
            d="M-1.52 47.6 L0 45.52 L1.52 47.6 Z"
            className={styles.marker}
          />
        </g>
      </g>
    </svg>
  );
});

function Orientation({ camera, kind }: { camera: Camera; kind: Kind }) {
  const project = projection(camera);
  const x = project([1, 0, 0]).depth >= 0 ? 8 : -8;
  const y = project([0, 1, 0]).depth >= 0 ? 8 : -8;
  const face = (...coords: [number, number, number][]) =>
    coords
      .map((v) => {
        const p = project(v);
        return p.x + "," + p.y;
      })
      .join(" ");
  return (
    <svg className={styles.cube} viewBox="-15 -15 30 30" aria-hidden="true">
      <polygon
        points={face([-8, y, 8], [8, y, 8], [8, y, -8], [-8, y, -8])}
        data-main={kind === "vm"}
      />
      <polygon
        points={face([x, -8, 8], [x, 8, 8], [x, 8, -8], [x, -8, -8])}
        data-main={kind === "container"}
      />
      <polygon points={face([-8, -8, 8], [8, -8, 8], [8, 8, 8], [-8, 8, 8])} />
    </svg>
  );
}
