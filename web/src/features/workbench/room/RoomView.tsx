import { useReducedMotion } from "@mantine/hooks";
import {
  Activity,
  ArrowRight,
  Bell,
  Cable,
  Network,
  Router,
  Server,
  Footprints,
  ListTree,
  Play,
  Scan,
  Square,
  X,
} from "lucide-react";
import {
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import { signalColor } from "./flow";
import { reading, byteUnit, clockTime, stateLabel } from "../../../foundation/format";
import type { SpatialControls } from "../SpatialView";
import type { TrafficLink } from "../trafficModel";
import type { TrafficScene } from "../TrafficGraph";
import type { DiagramLinks } from "../TopologyCanvas";
import { arrange, structure, type Cabinet, type Channel, type Device } from "./model";
import { createViewport, type Hit, type Mode } from "./viewport";
import styles from "./RoomView.module.css";

type Props = {
  ref: Ref<SpatialControls>;
  title?: string;
  graph: TrafficScene;
  selection?: string;
  focusRequest?: { id: string; keyboard?: boolean };
  locked?: boolean;
  onSelect: (id?: string) => void;
  onPort?: DiagramLinks["onPort"];
  onContext?: (id: string, x: number, y: number) => void;
  traffic?: {
    connections: number;
    alerts: number;
    current?: TrafficLink;
    owners: Map<string, TrafficLink>;
    paused: boolean;
    onSelect: (link: TrafficLink) => void;
  };
};
type Menu = Channel | Cabinet | "devices";
export default function RoomView({
  ref,
  title,
  graph,
  selection,
  focusRequest,
  locked,
  onSelect,
  onPort,
  onContext,
  traffic,
}: Props) {
  const key = useMemo(() => structure(graph), [graph.nodes, graph.edges]);
  const layout = useMemo(() => arrange(graph), [key]);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ReturnType<typeof createViewport>>(undefined);
  const [mode, setMode] = useState<Mode>("overview");
  const [unavailable, setUnavailable] = useState(false);
  const [menu, setMenu] = useState<Menu>();
  const reduced = useReducedMotion();
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n.data])), [graph.nodes]);
  const selected = layout.devices.get(selection ?? "");
  const link = traffic?.current;
  function describe(hit: Hit): string {
    if (hit === "signal") return link ? link.sourceName + " → " + link.targetName : "";
    if ("ports" in hit) return hit.from.name + " ↔ " + hit.to.name;
    if ("devices" in hit) return hit.devices.map((d) => d.name).join(" · ");
    const node = byId.get(hit.id);
    return [
      hit.name,
      node?.secondary,
      node?.kind !== "network" &&
        node?.kind !== "router" &&
        node?.kind !== "external" &&
        node?.state &&
        stateLabel(node.state),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function select(item?: Device, context?: MouseEvent) {
    setMenu(undefined);
    if (locked) return;
    if (item && context && onContext) {
      onContext(item.id, context.clientX, context.clientY);
      return;
    }
    if (!traffic) view.current?.frame(item ? [item.id] : []);
    onSelect(item?.id);
  }
  function pick(hit: Hit | undefined, context?: MouseEvent) {
    if (locked) return;
    if (hit === "signal") {
      if (link) traffic?.onSelect(link);
      return;
    }
    if (hit && "ports" in hit) {
      for (const port of hit.ports) {
        const owner = traffic?.owners.get(port.id);
        if (owner) {
          traffic?.onSelect(owner);
          return;
        }
      }
      if (hit.ports.length === 1) {
        portClick(hit.ports[0]);
        return;
      }
      setMenu(hit);
      return;
    }
    if (hit && "devices" in hit) {
      setMenu(hit);
      return;
    }
    select(hit, context);
  }
  function portClick(port: Channel["ports"][number]) {
    if (locked) return;
    const d = port.device;
    if (!onPort || d.type === "router" || d.type === "external") {
      select(d);
      return;
    }
    setMenu(undefined);
    view.current?.frame([d.id]);
    onPort(d.id, port.id, host.current);
  }
  const actions = useRef({ pick, describe });
  useLayoutEffect(() => {
    actions.current = { pick, describe };
  });
  useLayoutEffect(() => {
    if (!layout.zones.length) return;
    const engine = createViewport(host.current!, layout, {
      mode: setMode,
      click: (...args) => actions.current.pick(...args),
      describe: (hit) => actions.current.describe(hit),
    });
    setUnavailable(!engine);
    view.current = engine;
    setMenu(undefined);
    return () => {
      view.current = undefined;
      engine?.dispose();
    };
  }, [layout]);
  useImperativeHandle(
    ref,
    () => ({
      frame: (ids, auto) => view.current?.frame(ids, auto),
      zoomBy: (value) => view.current?.zoomBy(value),
      reset: () => view.current?.reset(),
      stop: () => view.current?.stop(),
    }),
    [],
  );
  useLayoutEffect(() => {
    if (focusRequest) {
      view.current?.frame([focusRequest.id]);
      if (focusRequest.keyboard) host.current?.querySelector("canvas")?.focus({ preventScroll: true });
    }
  }, [focusRequest, layout]);
  useLayoutEffect(() => view.current?.highlight(selection), [layout, selection]);
  useLayoutEffect(() => view.current?.traffic(link, !!traffic?.paused), [layout, link, traffic?.paused]);
  if (!layout.zones.length) return <div className={styles.message}>暂无拓扑对象</div>;
  return (
    <div
      className={styles.room}
      data-screen={!!title}
      data-dense={layout.zones.length > 5}
      role="group"
      aria-label="立体拓扑"
      onKeyDown={(e) => {
        if (e.key === "Escape" && menu) {
          e.stopPropagation();
          setMenu(undefined);
        }
      }}
    >
      <div className={styles.stage} ref={host} onPointerDown={() => setMenu(undefined)}>
        {layout.zones.map((z) => (
          <button
            type="button"
            key={z.id}
            data-room-zone=""
            title={z.cidr ? z.name + " · " + z.cidr : z.name}
            className={styles.tag}
            style={{ "--tone": z.color } as CSSProperties}
            aria-pressed={selected?.zone === z}
            disabled={!z.id || locked}
            onClick={() => select(layout.devices.get(z.id))}
            onContextMenu={(e) => {
              e.preventDefault();
              select(layout.devices.get(z.id), e.nativeEvent);
            }}
            hidden
          >
            <strong>{z.name}</strong>
            {z.cidr && <span>{z.cidr}</span>}
          </button>
        ))}
        {layout.zones.flatMap((z) =>
          z.cabinets.map((cab) => {
            const d = cab.devices[0],
              multi = cab.devices.length > 1;
            return (
              <button
                type="button"
                key={"cab-" + d.id}
                className={styles.cabinet}
                data-room-cabinet=""
                aria-pressed={!!selected && cab.devices.includes(selected)}
                disabled={locked}
                onClick={() => pick(multi ? cab : d)}
                hidden
              >
                {multi ? cab.devices.length + " 台设备" : d.name}
              </button>
            );
          }),
        )}
        <output hidden className={styles.tip} />
      </div>
      {unavailable ? (
        <div className={styles.message} role="alert">
          当前浏览器无法使用 WebGL 2，请切换到空间视图。
        </div>
      ) : (
        <>
          {title && <Display graph={graph} traffic={traffic} title={title} />}
          <div data-room-controls="" className={styles.modes}>
            {!traffic && (
              <>
                <button
                  type="button"
                  aria-pressed={mode === "overview"}
                  onClick={() => view.current?.change("overview")}
                >
                  <Scan size={15} />
                  全景
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "walk"}
                  onClick={() => view.current?.change("walk")}
                >
                  <Footprints size={15} />
                  漫游
                </button>
                {!reduced && (
                  <button
                    type="button"
                    aria-pressed={mode === "tour"}
                    onClick={() => (mode === "tour" ? view.current?.stop() : view.current?.change("tour"))}
                  >
                    {mode === "tour" ? (
                      <>
                        <Square size={13} />
                        结束巡游
                      </>
                    ) : (
                      <>
                        <Play size={14} />
                        自动巡游
                      </>
                    )}
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              title="设备列表"
              aria-label="设备列表"
              aria-expanded={!!menu}
              onClick={() => setMenu(menu ? undefined : "devices")}
            >
              <ListTree size={17} />
            </button>
          </div>
          {menu && (
            <div className={styles.menu} role="group" aria-label="选择设备">
              <div>
                <strong>{menu === "devices" ? "设备" : "ports" in menu ? "连接接口" : menu.zone.name}</strong>
                <button type="button" aria-label="关闭列表" onClick={() => setMenu(undefined)}>
                  <X size={16} />
                </button>
              </div>
              {menu !== "devices" && "ports" in menu
                ? menu.ports.map((p) => (
                    <button type="button" key={p.id} onClick={() => portClick(p)}>
                      {p.device.name}
                      <span>{p.network.name}</span>
                    </button>
                  ))
                : (menu === "devices" ? Array.from(layout.devices.values()) : menu.devices).map((d) => (
                    <button
                      type="button"
                      key={d.id}
                      aria-pressed={d === selected}
                      disabled={locked}
                      onClick={() => select(d)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        select(d, e.nativeEvent);
                      }}
                    >
                      {d.name}
                      <span>{byId.get(d.id)?.secondary || d.zone.name}</span>
                    </button>
                  ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Display({ title, graph, traffic }: Pick<Props, "title" | "graph" | "traffic">) {
  const assets = graph.nodes.filter((n) => n.data.kind === "vm" || n.data.kind === "container");
  const nets = graph.nodes.filter((n) => n.type === "network").length;
  const link = traffic?.current;
  const volume = link && byteUnit(link.value);
  return (
    <>
      <header className={styles.banner}>
        <div className={styles.stats}>
          <span>
            <Server size={21} />
            资产<b>{assets.length}</b>
          </span>
          {traffic ? (
            <span>
              <Network size={21} />
              网段<b>{nets}</b>
            </span>
          ) : (
            <span>
              <Activity size={21} />
              运行中<b>{assets.filter((n) => n.data.state === "running").length}</b>
            </span>
          )}
        </div>
        <div className={styles.title}>
          <strong title={title}>{title}</strong>
          <span>{traffic ? (traffic.paused ? "流量分析" : "流量态势") : "网络拓扑"}</span>
        </div>
        <div className={styles.stats}>
          {traffic ? (
            <>
              <span>
                <Cable size={21} />
                连接<b>{traffic.connections}</b>
              </span>
              <span data-alarm={traffic.alerts > 0}>
                <Bell size={21} />
                告警<b>{traffic.alerts}</b>
              </span>
            </>
          ) : (
            <>
              <span>
                <Network size={21} />
                网段<b>{nets}</b>
              </span>
              <span>
                <Router size={21} />
                路由器<b>{graph.nodes.filter((n) => n.type === "router").length}</b>
              </span>
            </>
          )}
        </div>
      </header>
      {link && volume && (
        <div className={styles.route} style={{ "--tone": signalColor(link.severity) } as CSSProperties}>
          <div>
            <strong>{link.sourceName}</strong>
            <ArrowRight size={25} />
            <strong>{link.targetName}</strong>
          </div>
          <span>
            {clockTime(link.lastSeen)}　
            {link.alert?.signature ??
              [link.protocol, reading(link.value, volume.scale) + " " + volume.unit].filter(Boolean).join("　")}
          </span>
        </div>
      )}
    </>
  );
}
