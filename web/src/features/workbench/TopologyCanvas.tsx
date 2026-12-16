import { useComputedColorScheme } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  EdgeLabelRenderer,
  ConnectionMode,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  useStore,
  useReactFlow,
  useStoreApi,
  type Edge,
  type EdgeProps,
  type XYPosition,
  type NodeProps,
  type OnConnect,
} from "@xyflow/react";
import {
  CircleCheck,
  CircleAlert,
  PauseCircle,
  Power,
  CircleHelp,
  LoaderCircle,
  Layers,
  Grid2X2,
  Server,
  Box,
  Maximize,
  Minimize,
  Minus,
  Plus,
  Scan,
} from "lucide-react";
import { animate } from "motion/react";
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { AssetModels, modelRef } from "./AssetModels";
import type { AddressFocus } from "./useAddressEdit";
import type { CanvasMode } from "./useCanvasMode";
import type { SpatialControls } from "./SpatialView";
import type { AssetFocus } from "./useAssetFocus";
import { workspaceMotionDuration } from "../../foundation/AnimatedPanel";
import { stateLabel } from "../../foundation/format";
import styles from "./TopologyCanvas.module.css";
import type { TopologyNode } from "./topology";
import { absolutePositions, topologyNodeSize } from "./topologyLayout";

// Keep the flat canvas interactive while the orbit module is on the wire.
// Intent only: mounting a workspace does not evaluate or download the viewer.
type OrbitModule = typeof import("./SpatialView");
let orbit: Promise<OrbitModule> | undefined;
function loadOrbit() {
  return (orbit ??= import("./SpatialView").catch((error: unknown) => {
    orbit = undefined;
    throw error;
  }));
}
function warmOrbit() {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean };
    }
  ).connection;
  if (!orbit && !connection?.saveData) void loadOrbit().catch(() => {});
}

const fitOptions = {
  padding: {
    top: "7%" as const,
    right: "6%" as const,
    bottom: "16%" as const,
    left: "6%" as const,
  },
  maxZoom: 1,
  minZoom: 0.05,
};
const nodeTypes = { asset: AssetNode, network: NetworkNode, router: AssetNode };
const edgeTypes = { topology: TopologyEdge };
export type DiagramLinks = {
  focus?: AddressFocus;
  onPort: (
    assetId: string,
    nicId: string,
    trigger: HTMLElement | SVGElement | null,
  ) => void;
  colors: Map<string, string>;
  locked: boolean;
};
const Links = createContext<
  (DiagramLinks & { models: string; signal: number }) | null
>(null);
type Props = DiagramLinks & {
  canvas: CanvasMode;
  environmentName: string;
  presentation: AssetFocus;
  nodes: TopologyNode[];
  edges: Edge[];
  selection?: string;
  focusRequest?: { id: string; keyboard?: boolean };
  onSelect: (id?: string) => void;
  editing: boolean;
  onConnect: OnConnect;
  onContext: (id: string, x: number, y: number) => void;
};

export function TopologyCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({
  canvas,
  environmentName,
  presentation,
  nodes: initialNodes,
  edges: initialEdges,
  selection,
  focusRequest,
  onSelect,
  editing,
  onConnect,
  onContext,
  focus,
  onPort,
  colors,
  locked,
}: Props) {
  const models = useId();
  const [pulse, setPulse] = useState(0);
  const { mode, Room, choose } = canvas;
  const [overview, setOverview] = useState(false);
  const orbitControls = useRef<SpatialControls>(null);
  const [viewer, setViewer] = useState<OrbitModule>();
  const SpatialView = viewer?.default;
  const pending = mode === "space" && !editing && !SpatialView;
  const space = !editing && ((mode === "space" && !!SpatialView) || !!Room);
  const controls = useMemo(
    () => ({
      models,
      signal: pulse,
      focus,
      onPort,
      colors,
      locked: locked || editing,
    }),
    [models, pulse, focus, onPort, colors, locked, editing],
  );
  const nodes = useMemo(
    () =>
      initialNodes.map((node) => ({
        ...node,
        selected: node.id === selection,
      })),
    [initialNodes, selection],
  );
  const selectionParent = initialNodes.find(
    (node) => node.id === selection,
  )?.parentId;
  const edges = useMemo(
    () =>
      initialEdges.map((edge) => {
        const connected =
          edge.target === selection ||
          edge.source === selection ||
          edge.target === selectionParent ||
          edge.source === selectionParent;
        const focused =
          focus?.assetId === edge.target && focus.interfaceId === edge.id;
        const active = Boolean(focused || (!focus && connected));
        return {
          ...edge,
          selected: active,
          data: { ...edge.data, active },
          style: {
            ...edge.style,
            stroke: edge.data?.networkId
              ? colors.get(String(edge.data.networkId))
              : "var(--route-line, var(--muted))",
            opacity: selection && !active ? 0.62 : 1,
            strokeWidth: focused ? 3.4 : active ? 2.55 : 1.8,
          },
          label: edge.label,
        };
      }),
    [initialEdges, selection, selectionParent, focus, colors],
  );
  const scheme = useComputedColorScheme("light");
  const reducedMotion = useReducedMotion();
  const container = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!pending) return;
    let live = true;
    loadOrbit().then(
      (module) => {
        if (live) setViewer(module);
      },
      () => {
        if (!live) return;
        choose("flat");
        setError("未能加载空间视图，请刷新后重试。");
      },
    );
    return () => {
      live = false;
    };
  }, [pending]);
  const {
    fitView,
    getNodes,
    getNode,
    getViewport,
    setViewport,
    zoomIn,
    zoomOut,
  } = useReactFlow<TopologyNode>();
  const store = useStoreApi();
  const autoFit = useRef(true);
  // A catalog jump can arrive before ELK finishes and before the first node mounts.
  // Subscribe to that target only; waiting on unrelated handles can stall the jump.
  const measured = useStore((state) => {
    if (!focusRequest || !state.panZoom) return false;
    const target = state.nodeLookup.get(focusRequest.id);
    return Boolean(
      target?.internals.handleBounds &&
      target.measured.width &&
      target.measured.height,
    );
  });
  useEffect(() => {
    // Resize the untouched view on window changes only. Inspector transitions
    // must never pan a graph the operator is examining.
    let frame = 0;
    const resized = () => {
      if (!autoFit.current || space) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (autoFit.current) void fitView(fitOptions);
        });
      });
    };
    window.addEventListener("resize", resized);
    return () => {
      window.removeEventListener("resize", resized);
      cancelAnimationFrame(frame);
    };
  }, [fitView, space]);
  const dependencyLines = useMemo(
    () => dnsPaths(initialNodes, initialEdges, focus),
    [initialNodes, initialEdges, focus],
  );
  useEffect(() => {
    if (!focusRequest || space || !measured) return;
    autoFit.current = false;
    const node = getNode(focusRequest.id);
    const point = absolutePositions(getNodes())[focusRequest.id];
    if (!node || !point) return;
    const frame = focusRequest.keyboard
      ? requestAnimationFrame(() => {
          const target = container.current?.querySelector<HTMLElement>(
            '.react-flow__node[data-id="' + CSS.escape(focusRequest.id) + '"]',
          );
          target?.focus({ preventScroll: true });
          if (window.innerWidth < 885)
            container.current?.scrollIntoView({ block: "nearest" });
        })
      : undefined;
    const viewport = getViewport();
    const size = node.measured ?? topologyNodeSize[node.type!];
    const nodeWidth = size.width ?? 184,
      nodeHeight = size.height ?? 64;
    // Read the changing canvas size on the same Motion clock as the inspector.
    // This keeps the target visible without a second pan after the panel opens.
    const animation = animate(0, 1, {
      duration: reducedMotion ? 0 : workspaceMotionDuration / 1000,
      ease: "easeOut",
      onUpdate: (progress) => {
        const { width, height } = store.getState();
        const targetZoom =
          node.type === "network"
            ? Math.min(
                viewport.zoom,
                Math.max(1, width - 48) / nodeWidth,
                Math.max(1, height - 48) / nodeHeight,
              )
            : viewport.zoom;
        const zoom = viewport.zoom + (targetZoom - viewport.zoom) * progress;
        const x = width / 2 - (point.x + nodeWidth / 2) * zoom;
        const y = height / 2 - (point.y + nodeHeight / 2) * zoom;
        void setViewport({
          x: viewport.x + (x - viewport.x) * progress,
          y: viewport.y + (y - viewport.y) * progress,
          zoom,
        });
      },
    });
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      animation.stop();
    };
  }, [
    focusRequest,
    space,
    measured,
    getNode,
    getNodes,
    getViewport,
    setViewport,
    store,
    reducedMotion,
  ]);
  useEffect(() => {
    const changed = () =>
      setFullscreen(document.fullscreenElement === container.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  return (
    <div
      ref={container}
      className={styles.frame}
      data-room={!!Room && space}
      aria-label="拓扑画布"
      data-space={space}
      data-focused={!!presentation.current}
      onKeyDown={(event) => {
        if (
          space ||
          !(event.target instanceof HTMLElement) ||
          !event.target.classList.contains("react-flow__node")
        )
          return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(event.target.dataset.id);
          setPulse((n) => n + 1);
        }
      }}
    >
      <Links.Provider value={controls}>
        <svg
          width="0"
          height="0"
          style={{ position: "absolute" }}
          aria-hidden="true"
        >
          <AssetModels id={models} />
        </svg>
        <div className={styles.flat} inert={space} aria-hidden={space}>
          <ReactFlow<TopologyNode>
            className={styles.canvas}
            fitView
            fitViewOptions={fitOptions}
            onMove={(event) => {
              if (
                event?.isTrusted &&
                ["mousemove", "touchmove", "pointermove", "wheel"].includes(
                  event.type,
                )
              )
                autoFit.current = false;
            }}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onConnect={onConnect}
            connectionMode={ConnectionMode.Loose}
            isValidConnection={(connection) => {
              const source = getNode(connection.source),
                target = getNode(connection.target);
              return Boolean(
                source &&
                target &&
                (source.type === "network") !== (target.type === "network") &&
                source.data.kind !== "external" &&
                target.data.kind !== "external",
              );
            }}
            nodesConnectable={editing}
            nodesDraggable={false}
            preventScrolling={false}
            zoomOnScroll={false}
            zoomActivationKeyCode="Control"
            edgesReconnectable={false}
            deleteKeyCode={null}
            minZoom={0.05}
            maxZoom={2}
            colorMode={scheme}
            autoPanOnNodeFocus={false}
            onNodeClick={(_, node) => {
              onSelect(node.id);
              setPulse((n) => n + 1);
            }}
            onPaneClick={() => onSelect(undefined)}
            onNodeContextMenu={(event, node) => {
              event.preventDefault();
              onContext(node.id, event.clientX, event.clientY);
            }}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1}
              color="var(--strong-line)"
            />
            {dependencyLines.length > 0 && (
              <ViewportPortal>
                <svg
                  width="1"
                  height="1"
                  className={styles.dependencies}
                  aria-hidden="true"
                >
                  {dependencyLines.map(({ id, d, end }) => (
                    <g key={id} data-dns-path={id}>
                      <path d={d} pathLength={1} />
                      <circle cx={end.x} cy={end.y} r={3.2} />
                    </g>
                  ))}
                </svg>
              </ViewportPortal>
            )}
            {overview && (
              <MiniMap
                pannable
                zoomable
                position="bottom-right"
                nodeColor={(node) => (node.data as TopologyNode["data"]).color}
                nodeStrokeWidth={1}
                nodeBorderRadius={5}
              />
            )}
          </ReactFlow>
        </div>
        {space && Room && (
          <Room
            title={fullscreen ? environmentName : undefined}
            graph={{ nodes: initialNodes, edges: initialEdges }}
            ref={orbitControls}
            selection={selection}
            focusRequest={focusRequest}
            locked={locked}
            onSelect={onSelect}
            onContext={onContext}
            onPort={onPort}
          />
        )}
        {space && !Room && SpatialView && (
          <SpatialView
            presentation={presentation}
            models={models}
            flat={() => {
              if (!locked) {
                presentation.leave();
                choose("flat");
              }
            }}
            nodes={nodes}
            edges={edges}
            focus={focus}
            onPort={onPort}
            colors={colors}
            locked={locked}
            onSelect={onSelect}
            onContext={onContext}
            selection={selection}
            focusRequest={focusRequest}
            ref={orbitControls}
          />
        )}
        <div
          aria-label="画布工具"
          role="group"
          className={styles.tools}
          inert={!!presentation.current}
          aria-hidden={!!presentation.current}
        >
          {!editing && (
            <>
              <button
                aria-label="平面"
                aria-pressed={!space}
                onClick={() => choose("flat")}
              >
                <Grid2X2 size={15} />
                <span>平面</span>
              </button>
              <button
                aria-label="空间"
                aria-pressed={space && !Room}
                aria-busy={pending}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") warmOrbit();
                }}
                onFocus={warmOrbit}
                onClick={() => {
                  setError(undefined);
                  choose("space");
                }}
              >
                {pending ? (
                  <LoaderCircle size={15} className={styles.pending} />
                ) : (
                  <Box size={15} />
                )}
                <span>空间</span>
              </button>
              <button
                type="button"
                aria-label="立体"
                aria-pressed={!!Room}
                aria-busy={canvas.loading}
                onClick={() => {
                  setError(undefined);
                  choose("room");
                }}
              >
                {canvas.loading ? (
                  <LoaderCircle size={15} className={styles.pending} />
                ) : (
                  <Server size={15} />
                )}
                <span>立体</span>
              </button>
              <i />
            </>
          )}
          <button
            title="缩小画布"
            aria-label="缩小画布"
            onClick={() => {
              if (space) orbitControls.current?.zoomBy(1 / 1.2);
              else {
                autoFit.current = false;
                void zoomOut();
              }
            }}
          >
            <Minus size={16} />
          </button>
          <button
            title="适应画布"
            aria-label="适应画布"
            onClick={() => {
              if (space) {
                orbitControls.current?.reset();
              } else {
                autoFit.current = true;
                void fitView(fitOptions);
              }
            }}
          >
            <Scan size={16} />
          </button>
          <button
            title="放大画布"
            aria-label="放大画布"
            onClick={() => {
              if (space) orbitControls.current?.zoomBy(1.2);
              else {
                autoFit.current = false;
                void zoomIn();
              }
            }}
          >
            <Plus size={16} />
          </button>
          <i />
          {!space && (
            <button
              title="小地图"
              aria-label="小地图"
              aria-pressed={overview}
              onClick={() => setOverview((v) => !v)}
            >
              <Layers size={15} />
            </button>
          )}
          <button
            title={fullscreen ? "退出全屏拓扑" : "全屏拓扑"}
            aria-label={fullscreen ? "退出全屏拓扑" : "全屏拓扑"}
            onClick={() => {
              setError(undefined);
              void (
                fullscreen
                  ? document.exitFullscreen()
                  : container.current!.requestFullscreen()
              ).catch((reason: Error) => setError(reason.message));
            }}
          >
            {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        </div>
        {(error || canvas.failed) && (
          <div className={styles.error} role="alert">
            {error || "无法加载立体视图，请重试。"}
          </div>
        )}
      </Links.Provider>
    </div>
  );
}

function Ports({ connectable = true }: { connectable?: boolean }) {
  return Object.entries({
    top: Position.Top,
    right: Position.Right,
    bottom: Position.Bottom,
    left: Position.Left,
  }).map(([id, position]) => (
    <Fragment key={id}>
      <Handle
        id={id}
        type="source"
        position={position}
        isConnectable={connectable}
        data-editable={connectable}
      />
    </Fragment>
  ));
}

function TopologyEdge({
  id,
  data,
  style,
  label,
  labelStyle,
  labelBgStyle,
}: EdgeProps) {
  const points = data!.points as XYPosition[];
  const { focus, onPort, locked, signal } = useContext(Links)!;
  let longest = 0,
    middle = points[0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (length > longest) {
      longest = length;
      middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  const ends = [points[0], points.at(-1)!];
  const owner = data?.assetId as string | undefined;
  const selected = !!data?.active;
  const focused = !!owner && focus?.interfaceId === id;
  const address = data?.address as string | undefined;
  const lineColor = style?.stroke ?? "var(--route-line)";
  return (
    <>
      <BaseEdge
        id={id}
        path={roundWire(points)}
        style={{ ...style, strokeLinecap: "round", strokeLinejoin: "round" }}
        label={label}
        labelX={middle.x}
        labelY={middle.y}
        labelStyle={labelStyle}
        labelBgStyle={labelBgStyle}
        interactionWidth={20}
      />
      <ViewportPortal>
        <svg width="1" height="1" aria-hidden="true" className={styles.ports}>
          <g
            key={String(selected) + String(focused) + signal}
            data-link={id}
            data-lit={selected}
            className={styles.ends}
            aria-hidden="true"
            style={{ "--wire": lineColor } as CSSProperties}
          >
            {ends.map((point, i) => (
              <g key={i} transform={`translate(${point.x} ${point.y})`}>
                {focused && <circle r={11} fill={lineColor} opacity=".12" />}
                <circle
                  className={styles.socket}
                  r={5.8}
                  fill="var(--surface)"
                  stroke={lineColor}
                  strokeWidth="2"
                />
                <circle r={2.2} fill={lineColor} />
              </g>
            ))}
          </g>
        </svg>
      </ViewportPortal>
      {owner && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={`${styles.port} nodrag nopan`}
            data-port-id={id}
            disabled={locked}
            aria-pressed={focused}
            aria-label={"定位端口 " + (address || id)}
            title={address}
            style={
              {
                width: Math.max(34, Math.min(64, longest + 8)),
                transform: `translate(-50%,-50%) translate(${middle.x}px,${middle.y}px)`,
                "--wire": lineColor,
              } as CSSProperties
            }
            onClick={(event) => {
              event.stopPropagation();
              onPort(owner, id, event.currentTarget);
            }}
          >
            {focused && <span>eth{data?.index as number}</span>}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

// Draw a dependency in the free gutter of paired LANs, only where the
// confirmed preview names both this DNS endpoint and its consumer. It never
// replaces a configured link or invents a connection between arbitrary nodes.
function dnsPaths(nodes: TopologyNode[], edges: Edge[], focus?: AddressFocus) {
  if (!focus?.dependents.length) return [];
  const hub = nodes.find((n) => n.id === focus.assetId && n.data.bridge);
  const wire = edges.find(
    (e) => e.id === focus.interfaceId && e.target === hub?.id,
  );
  const start = (wire?.data?.points as XYPosition[] | undefined)?.[0];
  if (!start || !wire || !hub) return [];
  const positions = absolutePositions(nodes);
  const right = start.x > hub.position.x;
  return nodes.flatMap((n) => {
    if (n.parentId !== wire.source || !focus.dependents.includes(n.id))
      return [];
    const end = {
      x: positions[n.id].x + (right ? 0 : Number(n.style?.width ?? 0)),
      y: positions[n.id].y + Number(n.style?.height ?? 0) / 2,
    };
    const middle = (start.x + end.x) / 2;
    return [
      {
        id: n.id,
        end,
        d: roundWire([
          start,
          { x: middle, y: start.y },
          { x: middle, y: end.y },
          end,
        ]),
      },
    ];
  });
}
function roundWire(points: XYPosition[]) {
  let d = "M" + points[0].x + " " + points[0].y;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    const r = Math.min(
      17,
      Math.hypot(b.x - a.x, b.y - a.y) / 2,
      Math.hypot(c.x - b.x, c.y - b.y) / 2,
    );
    d += ` L${b.x + Math.sign(a.x - b.x) * r} ${b.y + Math.sign(a.y - b.y) * r} Q${b.x} ${b.y} ${b.x + Math.sign(c.x - b.x) * r} ${b.y + Math.sign(c.y - b.y) * r}`;
  }
  const end = points.at(-1)!;
  return d + ` L${end.x} ${end.y}`;
}

export function DeviceState({ state }: { state: string }) {
  const Icon =
    state === "running"
      ? CircleCheck
      : state === "failed"
        ? CircleAlert
        : state === "suspended"
          ? PauseCircle
          : state === "stopping"
            ? LoaderCircle
            : ["stopped", "prepared", "created"].includes(state)
              ? Power
              : CircleHelp;
  return (
    <span
      className={styles.state}
      data-state={state}
      title={stateLabel(state)}
      aria-label={stateLabel(state)}
      role="img"
    >
      <Icon size={16} strokeWidth={2} />
    </span>
  );
}

function AssetNode({
  id,
  data,
  selected,
  isConnectable,
}: NodeProps<TopologyNode>) {
  const { models, onPort, focus, colors, locked } = useContext(Links)!;
  const kind = data.kind;
  const affected = !!focus?.dependents.includes(id);
  const bridge = data.bridge;
  const linked = focus?.assetId === id ? focus : undefined;
  return (
    <div
      className={styles.asset}
      data-selected={selected}
      data-kind={data.kind}
      data-affected={affected}
      data-located={focus?.related === id}
      data-bridge={!!bridge}
      style={{ "--network-color": data.color } as CSSProperties}
    >
      <Ports connectable={isConnectable && data.kind !== "external"} />
      <svg
        aria-hidden="true"
        className={styles.glyph}
        viewBox={kind === "router" ? "-43 -46 86 76" : "-45 -66 90 96"}
      >
        <use href={modelRef(models, kind, selected)} />
      </svg>
      <div className={styles.assetIdentity}>
        <strong>{data.label}</strong>
        {!bridge &&
          kind !== "router" &&
          (data.secondary || linked?.address !== undefined) && (
            <span className={styles.address}>
              {linked?.address !== undefined
                ? linked.address || "自动分配"
                : data.secondary}
            </span>
          )}
      </div>
      {kind !== "router" && kind !== "external" && (
        <DeviceState state={data.state} />
      )}
      {affected && <span className={styles.dns}>DNS</span>}
      {bridge && (
        <div className={styles.bridgePorts}>
          {data.interfaces?.map((nic, i) => {
            const active = linked?.interfaceId === nic.id;
            return (
              <button
                type="button"
                key={nic.id}
                className="nodrag nopan"
                data-address-id={nic.id}
                disabled={locked}
                aria-label={"定位 eth" + i + " " + nic.address}
                aria-pressed={active}
                style={{ "--wire": colors.get(nic.networkId) } as CSSProperties}
                onClick={(event) => {
                  event.stopPropagation();
                  onPort(id, nic.id, event.currentTarget);
                }}
              >
                <span />
                eth{i}
                <code>
                  {active && linked.address !== undefined
                    ? linked.address || "自动分配"
                    : nic.address || "自动分配"}
                </code>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NetworkNode({
  data,
  selected,
  isConnectable,
}: NodeProps<TopologyNode>) {
  const { models } = useContext(Links)!;
  return (
    <div
      className={styles.network}
      data-selected={selected}
      style={{ "--network-color": data.color } as React.CSSProperties}
    >
      <Ports connectable={isConnectable} />
      <div className={styles.networkHeading}>
        <svg
          className={styles.networkGlyph}
          viewBox="-46 -42 92 68"
          aria-hidden="true"
        >
          <use href={modelRef(models, "network", selected)} />
        </svg>
        <div>
          <strong>{data.label}</strong>
          <span className={styles.cidr}>{data.secondary}</span>
        </div>
      </div>
    </div>
  );
}
