import { useReducedMotion } from "@mantine/hooks";
import type { CanvasMode } from "./useCanvasMode";
import type { Edge } from "@xyflow/react";
import { Minimize, PanelRightOpen, Scan } from "lucide-react";
import {
  memo,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import SpatialView, {
  type SpatialActivity,
  type SpatialControls,
} from "./SpatialView";
import { riskLevel, type TrafficLink } from "./trafficModel";
import type { TopologyNode } from "./topology";
import styles from "./TrafficGraph.module.css";

export type TrafficScene = { nodes: TopologyNode[]; edges: Edge[] };
type Props = {
  canvas: CanvasMode;
  environmentName: string;
  alerts: number;
  graph: TrafficScene;
  colors: Map<string, string>;
  links: TrafficLink[];
  current?: TrafficLink;
  selected?: TrafficLink;
  scope?: string;
  paused: boolean;
  auto: boolean;
  hidden: boolean;
  fullscreen: boolean;
  onAuto: (value: boolean) => void;
  onSelect: (link?: TrafficLink) => void;
  onAsset: (id: string) => void;
  onExpand: () => void;
  onExit: () => void;
};

const tone = (severity?: number) =>
  severity === 1
    ? "var(--danger-pulse)"
    : severity
      ? riskLevel(severity).color
      : "var(--chart-1)";
// Resolve only cables present in the topology. A connection can touch
// two visible interfaces, one, or none when both hosts share a switch.
function cableIndex(edges: Edge[], links: TrafficLink[]) {
  const index = new Map<string, Edge>();
  for (const edge of edges)
    if (!edge.hidden) {
      index.set(edge.source + "/" + edge.target, edge);
      index.set(edge.target + "/" + edge.source, edge);
    }
  const owners = new Map<string, TrafficLink>();
  function mark(
    link: TrafficLink,
    from: boolean,
    output: Map<string, TrafficLink>,
    primary = false,
  ) {
    const id = from ? link.source : link.target,
      net = from ? link.sourceNetworkId : link.targetNetworkId;
    if (!net || net === id) return;
    const edge = index.get(id + "/" + net);
    if (edge && (primary || !output.has(edge.id))) output.set(edge.id, link);
  }
  for (const link of links) {
    mark(link, true, owners);
    mark(link, false, owners);
  }
  return (current?: TrafficLink) => {
    const active = new Map(owners);
    if (current) {
      mark(current, true, active, true);
      mark(current, false, active, true);
    }
    const wires: SpatialActivity["wires"] = new Map();
    for (const edge of edges) {
      const link = active.get(edge.id);
      if (!link) continue;
      const color = tone(link.severity);
      wires.set(edge.id, {
        color,
        pulse: link === current,
        reverse: edge.target === link.source || edge.source === link.target,
        label: link.sourceName + " → " + link.targetName,
      });
    }
    return { wires, owners: active };
  };
}
export const TrafficGraph = memo(function TrafficGraph({
  canvas,
  environmentName,
  alerts,
  graph,
  colors,
  links,
  current,
  selected,
  scope,
  paused,
  auto,
  hidden,
  fullscreen,
  onAuto,
  onSelect,
  onAsset,
  onExpand,
  onExit,
}: Props) {
  const { Room, choose } = canvas;
  const control = useRef<SpatialControls>(null);
  const reduced = useReducedMotion();
  const [tracking, track] = useState<TrafficLink>();
  const subject =
    auto && !selected && !paused && !reduced ? (tracking ?? current) : current;
  const cables = useMemo(
    () => cableIndex(graph.edges, links),
    [graph.edges, links],
  );
  const { wires, owners } = useMemo(() => cables(subject), [cables, subject]);
  const ready = graph.nodes.length > 0;
  const focus = selected
    ? new Set(
        [
          selected.source,
          selected.target,
          selected.sourceNetworkId,
          selected.targetNetworkId,
        ].filter((s): s is string => !!s),
      )
    : undefined;
  const incident = tone(subject?.severity);
  const activity: SpatialActivity = {
    wires,
    focus,
    source: subject?.source,
    target: subject?.target,
    severity: subject?.severity,
    paused,
  };
  const previous = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (selected) control.current?.frame([selected.source, selected.target]);
    else if (scope) control.current?.frame([scope]);
    else if (previous.current) control.current?.frame([]);
    previous.current = !!(scope || selected);
  }, [ready, scope, selected, Room]);
  const nextTarget = useEffectEvent((turn: number) =>
    current?.alert || !links.length ? current : links[turn % links.length],
  );
  useEffect(() => {
    if (!auto || paused || selected || reduced || !ready) return;
    let timer: number,
      turn = 0;
    function cycle(close: boolean) {
      const pair = close ? nextTarget(turn) : undefined;
      if (pair) turn++;
      track(pair);
      control.current?.frame(pair ? [pair.source, pair.target] : [], true);
      timer = window.setTimeout(() => cycle(!pair), pair ? 5300 : 4400);
    }
    function schedule() {
      clearTimeout(timer);
      control.current?.stop();
      track(undefined);
      if (!document.hidden) timer = window.setTimeout(() => cycle(true), 1800);
    }
    track(undefined);
    if (!document.hidden) timer = window.setTimeout(() => cycle(true), 1800);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      clearTimeout(timer);
      control.current?.stop();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [auto, paused, selected, reduced, ready, Room]);
  const takeOver = () => {
    if (auto) {
      track(undefined);
      onAuto(false);
    }
  };
  return (
    <section
      className={styles.graph}
      data-room={!!Room}
      aria-label="资产通信图"
      style={{ "--flow-target": incident } as CSSProperties}
    >
      <div
        className={styles.stage}
        onWheelCapture={takeOver}
        onPointerDownCapture={takeOver}
        onKeyDownCapture={takeOver}
      >
        {ready && Room && (
          <Room
            title={fullscreen ? environmentName : undefined}
            ref={control}
            graph={graph}
            selection={scope}
            traffic={{
              current: subject,
              owners,
              paused,
              onSelect,
              connections: links.length,
              alerts,
            }}
            onSelect={(id) => (id ? onAsset(id) : onSelect())}
          />
        )}
        {ready && !Room && (
          <SpatialView
            ref={control}
            activity={activity}
            nodes={graph.nodes}
            edges={graph.edges}
            colors={colors}
            locked={false}
            onContext={() => {}}
            onSelect={(id) => (id ? onAsset(id) : onSelect())}
            onPort={(owner, id) => {
              const link = owners.get(id);
              if (link) onSelect(link);
              else onAsset(owner);
            }}
          />
        )}
      </div>
      {!links.length && !current && ready && (
        <span className={styles.quiet}>当前范围内无通信</span>
      )}
      {canvas.failed && (
        <span role="alert" className={styles.quiet}>
          无法加载立体视图，请重试。
        </span>
      )}
      <div className={styles.tools}>
        <button
          type="button"
          aria-pressed={!Room}
          onClick={() => choose("space")}
        >
          空间
        </button>
        <button
          type="button"
          aria-pressed={!!Room}
          aria-busy={canvas.loading}
          onClick={() => choose("room")}
        >
          立体
        </button>
        {!reduced && (
          <button
            type="button"
            aria-pressed={auto && !paused}
            disabled={paused}
            onClick={() => {
              track(undefined);
              if (!auto && selected) onSelect();
              onAuto(!auto);
            }}
          >
            自动运镜
            <i />
          </button>
        )}
        <button
          aria-label="恢复全景"
          title="恢复全景"
          onClick={() => {
            takeOver();
            control.current?.reset();
          }}
        >
          <Scan size={17} />
        </button>
        {hidden && !fullscreen && (
          <button aria-label="展开侧栏" title="展开侧栏" onClick={onExpand}>
            <PanelRightOpen size={17} />
          </button>
        )}
        {fullscreen && (
          <button aria-label="退出全屏" title="退出全屏" onClick={onExit}>
            <Minimize size={17} />
          </button>
        )}
      </div>
    </section>
  );
});
