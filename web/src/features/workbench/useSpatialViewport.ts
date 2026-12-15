import { useReducedMotion } from "@mantine/hooks";
import { animate } from "motion/react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

type Point = { x: number; y: number };
type View = Point & { zoom: number };
type Bounds = Point & { width: number; height: number };
const home = { x: 0, y: 0, zoom: 1 };
const limit = (z: number) => Math.min(24, Math.max(0.4, z));

// Pan, zoom and focus move a single composited layer. Only commit the SVG
// viewBox at rest, so the next gesture starts from sharp vector geometry.
export function useSpatialViewport(bounds: Bounds) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState(home);
  const live = useRef(view);
  const reduced = useReducedMotion(false, { getInitialValueInEffect: false });
  const motion = useRef<{ stop(): void } | null>(null);
  const wheelEnd = useRef<number>(undefined);
  const { port, size } = useSpatialFrame(reduced, { svg });
  const [compact, setCompact] = useState(false);
  const fit = Math.min(size.width / bounds.width, size.height / bounds.height);
  // The inspector can open while the focus move is already in flight.
  const fitRef = useRef(fit);
  useLayoutEffect(() => {
    fitRef.current = fit;
  }, [fit]);
  const center = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
  const width = bounds.width / view.zoom,
    height = bounds.height / view.zoom;
  const viewBox = [
    center.x + view.x - width / 2,
    center.y + view.y - height / 2,
    width,
    height,
  ].join(" ");

  function stop() {
    motion.current?.stop();
    motion.current = null;
    clearTimeout(wheelEnd.current);
  }
  function commit(next = live.current) {
    stop();
    live.current = next;
    if (next === view) svg.current!.style.transform = "";
    else setView(next);
  }
  function preview(next: View) {
    live.current = next;
    const scale = next.zoom * fitRef.current;
    const dx = (view.x - next.x) * scale,
      dy = (view.y - next.y) * scale;
    svg.current!.style.transform = `translate3d(${dx}px,${dy}px,0) scale(${next.zoom / view.zoom})`;
  }
  function moveTo(next: View, duration = 0.46) {
    stop();
    if (reduced) return commit(next);
    const start = live.current;
    motion.current = animate(0, 1, {
      duration,
      ease: duration > 0.5 ? [0.42, 0, 0.2, 1] : [0.22, 0.7, 0.23, 1],
      onUpdate: (t) =>
        preview({
          x: start.x + (next.x - start.x) * t,
          y: start.y + (next.y - start.y) * t,
          zoom: start.zoom + (next.zoom - start.zoom) * t,
        }),
      onComplete: () => commit(next),
    });
  }
  useLayoutEffect(() => stop, []);
  useLayoutEffect(() => {
    svg.current!.style.transform = "";
  }, [view]);
  // Hysteresis keeps a turn near the detail threshold from swapping models repeatedly.
  const pixels = 86 * view.zoom * fit;
  useLayoutEffect(() => {
    if (pixels > 0) setCompact((old) => pixels < (old ? 50 : 40));
  }, [pixels]);
  useLayoutEffect(() => {
    const target = port.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!fit) return;
      stop();
      const from = live.current;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      const zoom = limit(from.zoom * Math.exp(-delta / 440));
      const rect = target.getBoundingClientRect();
      const factor =
        (((1 / from.zoom - 1 / zoom) / fit) * size.width) / rect.width;
      preview({
        x: from.x + (event.clientX - rect.left - rect.width / 2) * factor,
        y: from.y + (event.clientY - rect.top - rect.height / 2) * factor,
        zoom,
      });
      wheelEnd.current = window.setTimeout(() => commit(), 100);
    };
    target.addEventListener("wheel", wheel, { passive: false });
    return () => target.removeEventListener("wheel", wheel);
  }, [view, fit, size.width]);

  return {
    port,
    size,
    svg,
    viewBox,
    compact,
    live,
    fit,
    center,
    preview,
    commit,
    moveTo,
    interrupt: () => {
      if (motion.current) commit();
    },
    reset: () => commit(home),
    zoomBy: (factor: number) =>
      commit({ ...live.current, zoom: limit(live.current.zoom * factor) }),
  };
}

// Measure the new panel layout once. Interpolate its visual center and the
// SVG's aspect-preserving scale without resizing the diagram on every frame.
export function useSpatialFrame(
  reduced: boolean,
  { svg, folded }: { svg?: RefObject<SVGSVGElement | null>; folded?: boolean },
) {
  const port = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const last = useRef<DOMRect>(undefined);
  useLayoutEffect(() => {
    const layer = port.current!;
    let animation: Animation | undefined;
    function measure() {
      const before = last.current;
      if (
        before &&
        Math.round(before.width) === layer.offsetWidth &&
        Math.round(before.height) === layer.offsetHeight
      )
        return;
      animation?.cancel();
      const after = (last.current = layer.getBoundingClientRect());
      if (svg)
        setSize({ width: layer.clientWidth, height: layer.clientHeight });
      if (
        reduced ||
        !before?.width ||
        !before.height ||
        !after.width ||
        !after.height
      )
        return;
      const dx = before.x - after.x + (before.width - after.width) / 2;
      const dy = before.y - after.y + (before.height - after.height) / 2;
      const box = svg?.current?.viewBox.baseVal;
      const fit = (r: DOMRect) =>
        box ? Math.min(r.width / box.width, r.height / box.height) : 1;
      const from = `translate3d(${dx}px,${dy}px,0) scale(${fit(before) / fit(after)})`;
      animation = layer.animate([{ transform: from }, { transform: "none" }], {
        duration: 460,
        easing: "cubic-bezier(.22,.7,.23,1)",
      });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(layer);
    return () => {
      observer.disconnect();
      animation?.cancel();
    };
  }, [reduced, svg, folded]);
  return { port, size };
}
