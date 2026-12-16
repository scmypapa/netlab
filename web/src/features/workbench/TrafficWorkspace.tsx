import {
  ActionIcon,
  Button,
  Menu,
  Modal,
  Select,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Download,
  Ellipsis,
  Filter,
  Maximize,
  ChevronRight,
  Table2,
  ShieldCheck,
  Pause,
  Play,
  X,
} from "lucide-react";
import {
  useEffect,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { api, type Environment, type Schema } from "../../api/client";
import {
  byteUnit,
  clockTime,
  dateTime,
  reading,
} from "../../foundation/format";
import { useSearchParams } from "react-router-dom";
import { PacketInspector } from "./PacketInspector";
import { PacketList } from "./PacketWorkspace";
import type { CanvasMode } from "./useCanvasMode";
import { TrafficGraph, type TrafficScene } from "./TrafficGraph";
import { TrafficRecords, Endpoints } from "./TrafficRecords";
import { TrafficTimeline } from "./TrafficTimeline";
import styles from "./TrafficWorkspace.module.css";
import {
  buildTrafficLinks,
  alertFilter,
  selectionNetwork,
  selectionAsset,
  selectionFilter,
  trafficEndpoints,
  trafficLink,
  riskLevel,
  riskLevels,
  type TrafficLink,
  type TrafficSelection,
} from "./trafficModel";
import { useTrafficObservation } from "./useTrafficObservation";

const volume = (bytes: number) => {
  const unit = byteUnit(bytes);
  return `${reading(bytes, unit.scale)} ${unit.unit}`;
};
const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export default function TrafficWorkspace({
  canvas,
  environment,
  graph,
  colors,
  onView,
}: {
  environment: Environment;
  graph: TrafficScene;
  canvas: CanvasMode;
  colors: Map<string, string>;
  onView?: (view: Schema<"CanvasView">) => Promise<unknown>;
}) {
  const host = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState<string>();
  useEffect(() => {
    const changed = () => {
      const expanded = document.fullscreenElement === host.current;
      setFullscreen(expanded);
      setAuto(expanded);
    };
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  const [range, setRange] = useState("900"),
    [paused, setPaused] = useState(false),
    [input, setInput] = useState(""),
    [filter] = useDebouncedValue(input, 300);
  const [level, setLevel] = useState<string>(),
    [protocol, setProtocol] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState<{ start: string; end: string }>();
  const [selectedId, setSelectedId] = useState<string>();
  const [searchParams, setSearchParams] = useSearchParams();
  const packets = searchParams.get("traffic") === "packets";
  const [chosenTab, tab] = useState<boolean | undefined>(
    searchParams.has("traffic") && !packets
      ? searchParams.get("traffic") === "connections"
      : undefined,
  );
  const [chosen, choose] = useState<TrafficLink>();
  const [preview, peek] = useState<TrafficLink>();
  const [scope, setScope] = useState<string>();
  const [auto, setAuto] = useState(false),
    [collapsed, collapse] = useState(false),
    [folded, fold] = useState(false);
  const chosenAlert = chosen?.alert;
  const inspecting = !!chosen;
  const selection = useMemo<TrafficSelection | undefined>(
    () =>
      chosen && !chosenAlert
        ? { source: chosen.source, destination: chosen.target }
        : scope
          ? { asset: scope }
          : undefined,
    [chosen, chosenAlert, scope],
  );
  const graphVisible = !packets;
  const readingHistory = !!(timeRange || filter);
  const frozen = paused || inspecting || readingHistory;
  const [filesOpen, setFilesOpen] = useState(false),
    [rolesOpen, setRolesOpen] = useState(false),
    [roles, setRoles] = useState<Record<string, string>>({});
  const spec = environment.appliedSpec ?? environment.spec;
  const client = useQueryClient();
  const names = useMemo(
    () => new Map(spec.assets.map((asset) => [asset.id, asset.name])),
    [spec.assets],
  );
  const interfaceNames = useMemo(
    () =>
      new Map(
        spec.assets.flatMap((asset) =>
          asset.interfaces.map((iface, index) => [
            iface.id,
            `${asset.name} / 网卡 ${index + 1}`,
          ]),
        ),
      ),
    [spec.assets],
  );
  const securityKey = [
    "security",
    environment.id,
    Number(range),
    level,
    protocol ?? undefined,
  ];
  const security = useInfiniteQuery({
    queryKey: securityKey,
    initialPageParam: undefined as number | undefined,
    queryFn: ({ signal, pageParam }) =>
      api.security(
        environment.id,
        {
          range: Number(range),
          level,
          protocol: protocol ?? undefined,
          before: pageParam,
        },
        signal,
      ),
    refetchInterval: frozen || packets ? false : 5000,
    getNextPageParam: (page) => page.nextCursor,
  });
  const alerts = useMemo(
    () => [
      ...new Map(
        security.data?.pages.flatMap((p) => p.alerts).map((a) => [a.id, a]) ??
          [],
      ).values(),
    ],
    [security.data],
  );
  const resolve = useMemo(() => trafficEndpoints(spec), [spec]);
  const incidents = useMemo(
    () =>
      alerts.flatMap((alert) => {
        if (
          timeRange &&
          (Date.parse(alert.lastSeen) < Date.parse(timeRange.start) ||
            Date.parse(alert.firstSeen) > Date.parse(timeRange.end))
        )
          return [];
        const row = trafficLink(resolve, alert, alert.lastSeen, alert);
        return row ? [row] : [];
      }),
    [resolve, alerts, timeRange],
  );
  const transport =
    protocol ??
    (!chosenAlert &&
    chosen &&
    ["TCP", "UDP", "ICMP", "ARP"].includes(chosen.protocol ?? "")
      ? chosen.protocol
      : null);
  const displayFilter = useMemo(
    () =>
      [
        chosenAlert ? "" : selectionFilter(spec, selection),
        transport
          ? transport === "ICMP"
            ? "(icmp || icmpv6)"
            : transport.toLowerCase()
          : "",
        chosenAlert ? alertFilter(chosenAlert) : "",
        filter ? `(${filter})` : "",
      ]
        .filter(Boolean)
        .join(" && "),
    [chosenAlert, selection, spec, transport, filter],
  );
  const filters = useMemo(
    () => ({
      ...(chosenAlert
        ? {
            start: chosenAlert.firstSeen,
            end: new Date(
              Date.parse(chosenAlert.lastSeen) + 1000,
            ).toISOString(),
          }
        : timeRange),
      ...(displayFilter ? { filter: displayFilter } : {}),
      assetId: chosenAlert ? undefined : selectionAsset(spec, selection),
      interfaceId: chosenAlert?.interfaceId,
      networkId: chosen?.networkId ?? selectionNetwork(spec, selection),
      limit: 100,
    }),
    [timeRange, displayFilter, chosenAlert, chosen, selection, spec],
  );
  const data = useTrafficObservation(environment, {
    range: Number(range),
    paused: frozen,
    filters,
    packets: packets || inspecting || readingHistory,
    history: graphVisible && !folded && !fullscreen,
    graph: graphVisible,
  });
  const selected = packets ? selectedId : undefined;
  const packet = useQuery({
    queryKey: ["environment-packet", environment.id, selected],
    queryFn: ({ signal }) =>
      api.environmentPacket(environment.id, selected!, signal),
    enabled: !!selected,
    staleTime: Infinity,
  });
  const exportPackets = useMutation({
    mutationFn: () => api.exportEnvironmentPackets(environment.id, filters),
    onSuccess: (blob) => saveBlob(blob, `${environment.name}-traffic.pcapng`),
  });
  const saveRoles = useMutation({
    mutationFn: () =>
      onView!({
        ...environment.view,
        roles: Object.fromEntries(
          Object.entries(roles)
            .map(([id, role]) => [id, role.trim()])
            .filter(([, role]) => role),
        ),
      }),
    onSuccess: () => setRolesOpen(false),
  });
  const files = useQuery({
    queryKey: ["captures", environment.id],
    queryFn: ({ signal }) => api.captures(environment.id, signal),
    enabled: filesOpen,
  });
  const errors = [
    ...(fullscreenError ? [fullscreenError] : []),
    ...data.errors,
    ...[
      security.error,
      exportPackets.error,
      saveRoles.error,
      filesOpen ? files.error : null,
    ].flatMap((error) => (error ? [error.message] : [])),
    ...(data.retention?.error ? [data.retention.error] : []),
    ...(security.data?.pages[0]?.sensors
      .filter((sensor) => sensor.error)
      .map((sensor) => `${sensor.nodeName ?? "运行节点"}：${sensor.error}`) ??
      []),
  ];
  const historyPackets = readingHistory ? data.packets : undefined;
  const riskPairs = useMemo(
    () =>
      level
        ? new Set(
            incidents.flatMap((r) => [
              r.source + "/" + r.target,
              r.target + "/" + r.source,
            ]),
          )
        : undefined,
    [level, incidents],
  );
  const links = useMemo(() => {
    const flows = (data.traffic.data?.flows ?? []).filter(
      (f) =>
        !protocol ||
        (protocol === "ICMP"
          ? f.protocol.startsWith("ICMP")
          : protocol === f.protocol),
    );
    const all = buildTrafficLinks(resolve, flows, historyPackets);
    return riskPairs
      ? all.filter((link) => riskPairs.has(link.source + "/" + link.target))
      : all;
  }, [resolve, protocol, riskPairs, data.traffic.data?.flows, historyPackets]);
  const [visible, records] = useMemo(() => {
    const matches = (l: TrafficLink) =>
      !scope ||
      l.source === scope ||
      l.target === scope ||
      l.sourceNetworkId === scope ||
      l.targetNetworkId === scope;
    return scope
      ? [links.filter(matches), incidents.filter(matches)]
      : [links, incidents];
  }, [links, incidents, scope]);
  const connections =
    chosenTab ?? (!security.isPending && !records.length && visible.length > 0);
  const observed =
    data.traffic.data?.observedAt ?? security.data?.pages[0]?.end;
  const cutoff =
    Date.parse(observed ?? "") -
    (data.traffic.data?.windowSeconds ?? 60) * 1000;
  const recent = records.find(
    (r) => timeRange || Date.parse(r.lastSeen) >= cutoff,
  );
  const active = chosen ?? (auto ? undefined : preview) ?? recent ?? visible[0];
  const sensors = security.data?.pages[0]?.sensors;
  const retention = data.retention;
  const scopeName = scope
    ? graph.nodes.find((node) => node.id === scope)?.data.label
    : undefined;
  const setPackets = (open: boolean) =>
    setSearchParams(
      (params) => {
        if (open) params.set("traffic", "packets");
        else params.delete("traffic");
        return params;
      },
      { replace: true },
    );
  const closeDetail = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (packets) return;
    if (inspecting) closeDetail.current?.focus({ preventScroll: true });
    else if (returnFocus.current) {
      const trigger = returnFocus.current;
      returnFocus.current = null;
      if (trigger instanceof HTMLElement || trigger instanceof SVGElement)
        trigger.focus({ preventScroll: true });
    }
  }, [packets, inspecting]);
  const select = useCallback((item?: TrafficLink) => {
    if (item) returnFocus.current = document.activeElement;
    peek(undefined);
    choose(item);
    setSelectedId(undefined);
    setAuto(false);
    if (item) {
      collapse(false);
      if (document.fullscreenElement === host.current)
        void document.exitFullscreen();
    }
  }, []);
  const clearSelection = useCallback(
    (item?: TrafficLink) => {
      if (!item && !chosen) setScope(undefined);
      select(item);
    },
    [select, chosen],
  );
  const inspectAsset = useCallback(
    (id: string) => {
      select();
      setScope((current) => (current === id ? undefined : id));
      tab(true);
      collapse(false);
      if (document.fullscreenElement === host.current)
        void document.exitFullscreen();
    },
    [select],
  );
  const exit = useCallback(() => {
    void document.exitFullscreen();
  }, []);
  const expand = useCallback(() => collapse(false), []);
  const openPacket = (id?: string) => {
    setSelectedId(id);
    if (!packets) {
      peek(undefined);
      if (!chosen) returnFocus.current = document.activeElement;
      setPackets(true);
    }
  };
  function resume() {
    if (!frozen) {
      setAuto(false);
      setPaused(true);
      return;
    }
    data.resetPaging();
    if (security.data && security.data.pages.length > 1)
      client.setQueryData(securityKey, {
        pages: security.data.pages.slice(0, 1),
        pageParams: [undefined],
      });
    select();
    setPaused(false);
    setTimeRange(undefined);
    setInput("");
  }
  const back = () => {
    if (packets) {
      setPackets(false);
      if (!chosen) setSelectedId(undefined);
    } else if (chosen) select();
    else if (scope) setScope(undefined);
    else setTimeRange(undefined);
  };
  const packetList = (
    <PacketList
      connection={packets ? undefined : chosen}
      packets={data.packets}
      selectedId={selectedId}
      onSelect={(id) => {
        setSelectedId(id);
        if (packets && !chosen) setPaused(true);
      }}
      onOpen={packets ? undefined : openPacket}
      alerts={alerts}
      loading={data.loading}
      fetching={data.fetching}
      live={!frozen}
      onOlder={
        data.loadOlder
          ? () => {
              if (!chosen) setPaused(true);
              data.loadOlder!();
            }
          : undefined
      }
    />
  );
  return (
    <section
      ref={host}
      className={styles.workspace}
      aria-label="流量分析"
      data-traffic-workspace
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !e.defaultPrevented &&
          !(e.target as Element).closest(
            '[role="menu"],[aria-haspopup][aria-expanded="true"]',
          ) &&
          !fullscreen &&
          !filesOpen &&
          !rolesOpen &&
          !(e.target instanceof HTMLInputElement)
        ) {
          e.stopPropagation();
          back();
        }
      }}
    >
      <header className={styles.toolbar} hidden={fullscreen}>
        {packets ? (
          <Button
            autoFocus
            leftSection={<ArrowLeft size={16} />}
            variant="subtle"
            size="compact-sm"
            onClick={back}
          >
            返回流量概览
          </Button>
        ) : (
          <strong>流量分析</strong>
        )}
        {packets && chosen && (
          <span className={styles.subject}>
            {chosen.sourceName} → {chosen.targetName}
          </span>
        )}
        <div className={styles.spacer} />
        <button
          aria-label={frozen ? "继续实时" : "暂停"}
          className={styles.live}
          onClick={resume}
          aria-pressed={!frozen}
        >
          <i />
          {frozen ? (chosen || timeRange ? "回到实时" : "继续实时") : "实时"}
          {(chosen?.lastSeen ?? observed) && (
            <time>{clockTime((chosen?.lastSeen ?? observed)!)}</time>
          )}
          {frozen ? <Play size={14} /> : <Pause size={14} />}
        </button>
        {!packets && (
          <>
            <button aria-label="查看报文" onClick={() => openPacket()}>
              <Table2 size={16} />
              报文分析
            </button>
            <button
              aria-label="全屏分析"
              onClick={() => {
                peek(undefined);
                setFullscreenError(undefined);
                void host
                  .current!.requestFullscreen()
                  .catch((e: Error) => setFullscreenError(e.message));
              }}
            >
              <Maximize size={16} />
              大屏
            </button>
          </>
        )}
        <Menu position="bottom-end" withinPortal={false}>
          <Menu.Target>
            <ActionIcon variant="subtle" aria-label="分析选项">
              <Ellipsis size={17} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item onClick={() => setFilesOpen(true)}>已保存抓包</Menu.Item>
            {onView && (
              <Menu.Item
                onClick={() => {
                  setRoles({ ...environment.view.roles });
                  setRolesOpen(true);
                }}
              >
                资产角色
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      </header>
      {packets && (
        <div className={styles.toolbar}>
          {" "}
          <TextInput
            className={styles.filter}
            aria-label="报文过滤器"
            placeholder="显示过滤器 · tcp.port == 443"
            leftSection={<Filter size={14} />}
            value={input}
            onChange={(event) => {
              setInput(event.currentTarget.value);
              setSelectedId(undefined);
            }}
            size="xs"
            rightSection={
              input ? (
                <ActionIcon
                  size="xs"
                  variant="subtle"
                  aria-label="清空过滤器"
                  onClick={() => {
                    setInput("");
                    setSelectedId(undefined);
                  }}
                >
                  <X size={12} />
                </ActionIcon>
              ) : undefined
            }
          />
          <Select
            comboboxProps={{ withinPortal: false }}
            aria-label="协议筛选"
            placeholder="全部协议"
            clearable
            data={["TCP", "UDP", "ICMP", "ARP"]}
            value={protocol}
            onChange={(value) => {
              setProtocol(value);
              if (chosen && value !== chosen.protocol) select();

              setSelectedId(undefined);
            }}
            size="xs"
            className={styles.protocolSelect}
          />
          <Tooltip label="导出筛选后的报文">
            <ActionIcon
              variant="subtle"
              aria-label="导出报文"
              loading={exportPackets.isPending}
              onClick={() => exportPackets.mutate()}
            >
              <Download size={15} />
            </ActionIcon>
          </Tooltip>
        </div>
      )}
      {(timeRange ||
        (!packets && filter) ||
        protocol ||
        level ||
        (scopeName && packets)) &&
        !fullscreen && (
          <div className={styles.filterbar}>
            {scopeName && packets && (
              <button
                onClick={() => {
                  setScope(undefined);
                  setSelectedId(undefined);
                }}
              >
                {scopeName}
                <X size={13} />
              </button>
            )}
            {timeRange && (
              <button
                onClick={() => {
                  setTimeRange(undefined);
                  setSelectedId(undefined);
                }}
              >
                {dateTime(timeRange.start)} – {dateTime(timeRange.end)}
                <X size={13} />
              </button>
            )}
            {!packets && filter && (
              <button onClick={() => setInput("")}>
                {filter}
                <X size={13} />
              </button>
            )}
            {protocol && (
              <button
                onClick={() => {
                  setProtocol(null);
                  setSelectedId(undefined);
                }}
              >
                {protocol}
                <X size={13} />
              </button>
            )}
            {level && (
              <button onClick={() => setLevel(undefined)}>
                {riskLevels.find((r) => r.value === level)?.label}
                <X size={13} />
              </button>
            )}
          </div>
        )}
      {errors.length > 0 && (
        <div className={styles.errors} role="alert">
          {[...new Set(errors)].map((error) => (
            <div key={error}>{error}</div>
          ))}
        </div>
      )}
      {fullscreen && !canvas.Room && (
        <div className={styles.screenTitle}>
          <strong>{environment.name}</strong>
          <span>流量</span>
        </div>
      )}
      <div className={styles.content}>
        <div
          className={styles.overview}
          data-folded={folded}
          data-wide={fullscreen || (collapsed && !inspecting)}
          data-screen={fullscreen}
          aria-hidden={packets}
          inert={packets}
        >
          <TrafficGraph
            environmentName={environment.name}
            alerts={records.length}
            canvas={canvas}
            graph={graph}
            colors={colors}
            links={visible}
            scope={scope}
            selected={chosen}
            current={active}
            paused={paused || packets || readingHistory}
            auto={auto && !chosen}
            onAuto={setAuto}
            onSelect={clearSelection}
            onAsset={inspectAsset}
            hidden={collapsed}
            onExpand={expand}
            fullscreen={fullscreen}
            onExit={exit}
          />
          <aside
            hidden={fullscreen || (collapsed && !inspecting)}
            className={styles.rail}
          >
            <div hidden={inspecting} className={styles.records}>
              <TrafficRecords
                alerts={records}
                links={visible}
                current={recent}
                preview={preview}
                roles={environment.view.roles}
                connections={connections}
                onTab={(v) => {
                  tab(v);
                  peek(undefined);
                }}
                scope={scopeName}
                onClear={() => setScope(undefined)}
                onSelect={select}
                onPreview={peek}
                onHide={() => {
                  peek(undefined);
                  collapse(true);
                }}
                level={level}
                onLevel={(v) => {
                  setLevel(v);
                  peek(undefined);
                }}
                more={
                  security.hasNextPage
                    ? () => {
                        setPaused(true);
                        void security.fetchNextPage();
                      }
                    : undefined
                }
                fetching={security.isFetching}
              />
            </div>
            {chosen && (
              <section className={styles.detail} aria-label="所选对象报文">
                <button
                  ref={closeDetail}
                  className={styles.back}
                  onClick={() => select()}
                  aria-label="关闭报文"
                >
                  <ArrowLeft size={16} />
                  {connections ? "全部连接" : "告警记录"}
                </button>
                <div
                  className={styles.incident}
                  style={
                    {
                      "--tone": chosenAlert
                        ? riskLevel(chosenAlert.severity).color
                        : "var(--accent)",
                    } as CSSProperties
                  }
                >
                  <strong>{chosenAlert?.signature ?? "连接详情"}</strong>
                  <div>
                    {dateTime(chosen.lastSeen)} · {chosen.protocol}
                    {chosenAlert
                      ? " · " + chosenAlert.count + " 次"
                      : " · " + volume(chosen.value)}
                  </div>
                  <Endpoints row={chosen} />
                  {chosenAlert && (
                    <details>
                      <summary>{chosenAlert.category || "规则详情"}</summary>
                      <div>
                        规则 {chosenAlert.generatorId}:{chosenAlert.signatureId}
                        :{chosenAlert.revision}
                      </div>
                      <div>
                        {dateTime(chosenAlert.firstSeen)} –{" "}
                        {dateTime(chosenAlert.lastSeen)}
                      </div>
                    </details>
                  )}
                </div>
                <header className={styles.paneHeading}>
                  <strong>关联报文</strong>
                  <span>
                    {data.packets.length}
                    {data.loadOlder ? "+" : ""}
                  </span>
                  <div className={styles.spacer} />
                  <button onClick={() => openPacket()}>
                    展开分析 <ChevronRight size={15} />
                  </button>
                </header>
                {!packets && (
                  <div className={styles.paneBody}>{packetList}</div>
                )}
              </section>
            )}
          </aside>
          {!fullscreen && (
            <TrafficTimeline
              names={names}
              history={data.history.data}
              alerts={records}
              highlighted={chosen ?? preview}
              range={range}
              onRange={(v) => {
                setRange(v);
                setTimeRange(undefined);
                select();
              }}
              timeWindow={timeRange}
              onWindow={(value) => {
                setTimeRange(value);
                select();
              }}
              onSelect={select}
              onPreview={peek}
              folded={folded}
              onFold={() => fold(!folded)}
            />
          )}
        </div>
        {packets && (
          <section className={styles.packets} aria-label="所选对象报文">
            <div className={styles.paneBody}>{packetList}</div>
            {selected && (
              <PacketInspector
                key={selected}
                detail={packet.data}
                error={packet.error}
                loading={packet.isFetching}
                alerts={alerts}
                alert={chosenAlert}
                interfaceName={
                  packet.data?.packet.interfaceId
                    ? interfaceNames.get(packet.data.packet.interfaceId)
                    : undefined
                }
              />
            )}
          </section>
        )}
      </div>
      <footer hidden={fullscreen} className={styles.statusbar}>
        <span>
          <i data-recording={retention?.status === "recording"} />
          {retention?.status === "recording"
            ? "持续记录"
            : retention?.status === "idle"
              ? "无运行接口"
              : retention?.status === "unavailable"
                ? "采集不可用"
                : "连接采集器…"}
        </span>
        <span>
          {retention
            ? `${volume(retention.usedBytes)} / ${volume(retention.limitBytes)}`
            : ""}
        </span>
        {sensors && sensors.length > 0 && (
          <span
            className={styles.sensorStatus}
            title={sensors
              .map(
                (sensor) =>
                  `${sensor.nodeName ?? "节点"} · ${sensor.status}${sensor.error ? ` · ${sensor.error}` : ""}`,
              )
              .join("\n")}
          >
            <ShieldCheck size={13} />
            Suricata{" "}
            {sensors.filter((sensor) => sensor.status === "ready").length}/
            {sensors.length}
          </span>
        )}
        <div className={styles.spacer} />
        <span className={styles.coverage}>
          {retention?.oldestAt
            ? `${clockTime(retention.oldestAt)} – ${clockTime(retention.newestAt!)}`
            : ""}
        </span>
        {paused && <span>视图已暂停</span>}
      </footer>
      <Modal
        portalProps={{
          target:
            document.fullscreenElement instanceof HTMLElement
              ? document.fullscreenElement
              : undefined,
        }}
        opened={filesOpen}
        onClose={() => setFilesOpen(false)}
        title="已保存抓包"
        size="lg"
      >
        <div className={styles.files}>
          {files.data?.segments.map((segment) => (
            <div key={`${segment.id}:${segment.nodeId}`}>
              <span>{dateTime(segment.startedAt)}</span>
              <span>{segment.nodeName}</span>
              <span>{volume(segment.bytes)}</span>
              <a
                href={api.captureDownload(
                  environment.id,
                  segment.nodeId,
                  segment.id,
                )}
                download
                aria-label="下载抓包"
              >
                <Download size={15} />
              </a>
            </div>
          ))}
          {!files.isPending && !files.data?.segments.length && (
            <p>没有已保存抓包</p>
          )}
        </div>
      </Modal>
      <Modal
        portalProps={{
          target:
            document.fullscreenElement instanceof HTMLElement
              ? document.fullscreenElement
              : undefined,
        }}
        opened={rolesOpen}
        onClose={() => setRolesOpen(false)}
        title="资产角色"
        size="sm"
      >
        <div className={styles.roles}>
          {spec.assets.map((asset) => (
            <TextInput
              key={asset.id}
              label={asset.name}
              value={roles[asset.id] ?? ""}
              placeholder={
                spec.networks.find(
                  (n) => n.id === asset.interfaces[0]?.networkId,
                )?.name
              }
              onChange={(event) => {
                const value = event.currentTarget.value;
                setRoles((current) => ({ ...current, [asset.id]: value }));
              }}
              size="xs"
            />
          ))}
          <Button
            size="xs"
            leftSection={<Check size={13} />}
            loading={saveRoles.isPending}
            onClick={() => saveRoles.mutate()}
          >
            保存
          </Button>
        </div>
      </Modal>
    </section>
  );
}
