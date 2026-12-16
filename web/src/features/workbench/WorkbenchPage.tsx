import { useMediaQuery } from "@mantine/hooks";
import { LocateInDiagram } from "./LocateInDiagram";
import {
  ActionIcon,
  Button,
  Menu,
  Modal,
  SegmentedControl,
  Select,
} from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Box,
  ChevronDown,
  GitBranch,
  ListChecks,
  MoreHorizontal,
  Network,
  Pencil,
  Play,
  Plus,
  Save,
  Trash2,
  KeyRound,
  Router,
  UsersRound,
} from "lucide-react";
import { AnimatePresence } from "motion/react";
import { lazy, Suspense, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  type Asset,
  type Network as NetworkModel,
  type Schema,
} from "../../api/client";
import { CatalogMark } from "../../foundation/CatalogMark";
import { CatalogSearch } from "../../foundation/CatalogSearch";
import { Empty, ErrorMessage, Loading } from "../../foundation/Feedback";
import motionStyles from "../../foundation/Motion.module.css";
import { Status } from "../../foundation/Status";
import { randomUUID } from "../../foundation/id";
import { allows, allowsProject } from "../access/permissions";
import { CaptureTemplateDialog } from "../templates/CaptureTemplateDialog";
import { SharingDrawer } from "../access/SharingDrawer";
import { SaveBlueprintDialog } from "../templates/SaveBlueprintDialog";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ConnectionDialog } from "./ConnectionDialog";
import { ExternalDeviceEditor } from "./ExternalDeviceEditor";
import { FileWorkspace } from "./FileWorkspace";
import { LogDrawer } from "./LogDrawer";
import { MigrationDialog } from "./MigrationDialog";
import { NetworkList } from "./NetworkList";
import { AssetEditor, NetworkEditor } from "./ObjectEditors";
import { ObjectInspector } from "./ObjectInspector";
import { ObjectLocator } from "./ObjectLocator";
import { RecoveryDrawer } from "./RecoveryDrawer";
import { RouterEditor } from "./RouterEditor";
import { ServiceDrawer } from "./ServiceDrawer";
import { StorageUsage } from "./StorageUsage";
import { TaskTray } from "./TaskTray";
import { readStopEvidence, stopLabel } from "./stopProgress";
import { useCanvasMode } from "./useCanvasMode";
import { TopologyCanvas } from "./TopologyCanvas";
import { VPNDrawer } from "./VPNDrawer";
import { ListPagination } from "../../foundation/ListPagination";
import { useLocalPage } from "../../foundation/useLocalPage";
import styles from "./WorkbenchPage.module.css";
import { consoleHref } from "./consoles";
import { routerGateways } from "./networking";
import { connectAsset, connectRouter } from "./topology";
import { useTopology } from "./useTopology";
import { useVPNAccess } from "./useVPNAccess";
import { useWorkbench } from "./useWorkbench";
import { useAddressEdit } from "./useAddressEdit";
import { useAssetFocus } from "./useAssetFocus";
import { portalColor } from "./addresses";

const ObservationWorkspace = lazy(() => import("./ObservationWorkspace"));
const TrafficWorkspace = lazy(() => import("./TrafficWorkspace"));
const PerformanceWorkspace = lazy(() => import("./PerformanceWorkspace"));
type WorkbenchView = "topology" | "assets" | "traffic" | "performance";

export function WorkbenchPage() {
  const { id = "" } = useParams();
  return <Workbench key={id} id={id} />;
}

function Workbench({ id }: { id: string }) {
  const workbench = useWorkbench(id);
  const canvas = useCanvasMode();
  const handset = useMediaQuery("(max-width:760px)", false, {
    getInitialValueInEffect: false,
  });
  const queryClient = useQueryClient();
  const identity = useQuery({ queryKey: ["identity"], queryFn: api.identity });
  const [capturing, setCapturing] = useState<Asset>();
  const [sharing, setSharing] = useState(false);
  const [picked, setSelection] = useState<string | null>();
  const [focusRequest, setFocusRequest] = useState<{
    id: string;
    keyboard?: boolean;
  }>();
  const selectObject = (id?: string) => {
    if (address.applying) return;
    feature.leave();
    address.clear();
    setSelection(id ?? null);
    setFocusRequest(undefined);
  };
  const [tasksOpened, setTasksOpened] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get("view");
  const view: WorkbenchView =
    requestedView === "assets" ||
    requestedView === "traffic" ||
    requestedView === "performance"
      ? requestedView
      : "topology";
  const setView = (value: WorkbenchView) =>
    setSearchParams(
      (params) => {
        if (value === "topology") params.delete("view");
        else params.set("view", value);
        return params;
      },
      { replace: true },
    );
  const list = view === "assets",
    traffic = view === "traffic",
    performance = view === "performance";
  const [query, setQuery] = useState("");
  const [assetFilter, setAssetFilter] = useState("all");
  const rowTrigger = useRef<HTMLButtonElement | null>(null);
  const inspectRow = (id: string, trigger: HTMLButtonElement | null) => {
    if (address.applying) return;
    rowTrigger.current = trigger;
    selectObject(id);
    // On a narrow display the detail pane precedes the table. Avoid making
    // the user scroll past their whole inventory to reach a selected row.
    if (window.matchMedia("(max-width: 884px)").matches) {
      const panel = trigger?.closest("[data-catalog]");
      requestAnimationFrame(() => {
        const close = panel?.querySelector<HTMLButtonElement>(
          "aside:not([inert]) [data-dismiss-object]",
        );
        close?.focus({ preventScroll: true });
        close?.closest("aside")?.scrollIntoView({ block: "start" });
      });
    }
  };
  const closeInspector = () => {
    if (address.applying) return;
    selectObject(undefined);
    if (list && rowTrigger.current?.isConnected) {
      rowTrigger.current.focus({ preventScroll: true });
      const trigger = rowTrigger.current;
      requestAnimationFrame(() => trigger.scrollIntoView({ block: "nearest" }));
    }
  };
  const clearFilters = () => {
    setQuery("");
    setAssetFilter("all");
  };
  const [listKind, setListKind] = useState("assets");
  const [editor, setEditor] = useState<
    "asset" | "network" | "router" | "external" | "external-network"
  >();
  const [editingObject, setEditingObject] = useState(false);
  const [destroying, setDestroying] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [forcedStop, setForcedStop] = useState<{
    asset: Asset;
    revision: number;
    instanceId: string;
  }>();
  const [recoveryOpened, setRecoveryOpened] = useState(false);
  const [rebuilding, setRebuilding] = useState<Asset>();
  const [migrating, setMigrating] = useState<Asset>();
  const [savingBlueprint, setSavingBlueprint] = useState(false);
  const [logging, setLogging] = useState<Asset>();
  const [observationOpened, setObservationOpened] = useState(false);
  const [serving, setServing] = useState<string>();
  const [vpnOpened, setVPNOpened] = useState(false);
  const [filesOpened, setFilesOpened] = useState(false);
  const [connectionSettings, setConnectionSettings] = useState<{
    asset: Asset;
    kind: "ssh" | "rdp";
  }>();
  const [context, setContext] = useState<{
    x: number;
    y: number;
    id: string;
  }>();
  const environment = workbench.environment.data;
  const vpn = useVPNAccess(
    id,
    vpnOpened,
    environment,
    workbench.operations.data ?? [],
    workbench.state.data?.operation,
    workbench.refresh,
  );
  const canCompose = allows(environment, "compose");
  const canOperate = allows(environment, "operate");
  const canManage = allows(environment, "manage");
  const canRead = allows(environment, "read");
  const templates = workbench.templates.data ?? [];
  const spec = workbench.editing
    ? workbench.spec
    : (environment?.appliedSpec ??
      environment?.spec ?? { assets: [], networks: [] });
  const feature = useAssetFocus(
    picked,
    setSelection,
    spec.assets,
    view === "topology" &&
      !workbench.editing &&
      !filesOpened &&
      !observationOpened,
  );
  const featured = feature.current;
  const selection = useMemo(() => {
    if (picked !== undefined) return picked ?? undefined;
    if (view !== "topology" || workbench.editing || spec.networks.length !== 2)
      return;
    const bridges = spec.assets.filter(
      (a) => new Set(a.interfaces.map((n) => n.networkId)).size > 1,
    );
    return bridges.length === 1 ? bridges[0].id : undefined;
  }, [picked, spec, view, workbench.editing]);
  const colors = useMemo(
    () =>
      new Map(
        spec.networks.map((n) => [n.id, portalColor(spec.networks, n.id)]),
      ),
    [spec.networks],
  );
  const templatesById = useMemo(
    () => new Map(templates.map((template) => [template.id, template])),
    [templates],
  );
  const assetStates = useMemo(
    () =>
      new Map(
        (workbench.state.data?.assets ?? []).map((asset) => [
          asset.assetId,
          asset.state,
        ]),
      ),
    [workbench.state.data?.assets],
  );
  const networkNames = useMemo(
    () => new Map(spec.networks.map((n) => [n.id, n.name])),
    [spec.networks],
  );
  const layout = useTopology(spec, templates, view === "topology" || traffic);
  const graph = useMemo(
    () => ({
      edges: layout.data?.edges ?? [],
      nodes: (layout.data?.nodes ?? []).map((node) => ({
        ...node,
        data: {
          ...node.data,
          color:
            colors.get(node.id) ??
            colors.get(node.parentId ?? "") ??
            node.data.color,
          state: assetStates.get(node.id) ?? "draft",
        },
      })),
    }),
    [layout.data, assetStates, colors],
  );
  const asset = spec.assets.find((item) => item.id === selection);
  const router = spec.routers?.find((item) => item.id === selection);
  const externalDevices = useMemo(
    () =>
      spec.networks.flatMap((network) =>
        (network.devices ?? []).map((device) => ({ device, network })),
      ),
    [spec.networks],
  );
  const externalDevice = externalDevices.find(
    (item) => item.device.id === selection,
  );
  const inventoryOpen = list && listKind === "assets";
  const needle = query.trim().toLocaleLowerCase();
  const searching = inventoryOpen && needle.length > 0;
  // Build the search text on demand. Selecting another result, paging or
  // refining a query must not re-normalize every interface in the inventory.
  const terms = useMemo(() => {
    if (!searching) return;
    const hosts = new Map(
      workbench.state.data?.assets?.map((a) => [a.assetId, a.nodeId]),
    );
    const index = new Map<string, string>();
    for (const item of spec.assets) {
      const kind = templatesById.get(item.templateId)?.kind;
      index.set(
        item.id,
        [
          item.name,
          hosts.get(item.id),
          kind === "vm"
            ? "虚拟机 vm"
            : kind === "container"
              ? "容器 container"
              : "",
          ...item.interfaces.flatMap((iface) => [
            iface.address,
            networkNames.get(iface.networkId),
          ]),
        ]
          .join(" ")
          .toLocaleLowerCase(),
      );
    }
    for (const { device, network } of externalDevices) {
      index.set(
        device.id,
        `${device.name} ${device.address} ${device.mac} ${network.name} 外部设备`.toLocaleLowerCase(),
      );
    }
    return index;
  }, [
    searching,
    spec.assets,
    templatesById,
    workbench.state.data?.assets,
    networkNames,
    externalDevices,
  ]);
  const results = useMemo(() => {
    if (!inventoryOpen) return [];
    const matches = (id: string) => !terms || terms.get(id)?.includes(needle);
    const assets =
      !terms && assetFilter === "all"
        ? spec.assets
        : spec.assets.filter(
            (item) =>
              (assetFilter === "all" ||
                assetStates.get(item.id) === assetFilter) &&
              matches(item.id),
          );
    if (assetFilter !== "all" || !externalDevices.length) return assets;
    return [
      ...assets,
      ...externalDevices.filter(({ device }) => matches(device.id)),
    ];
  }, [
    inventoryOpen,
    terms,
    needle,
    assetStates,
    assetFilter,
    spec.assets,
    externalDevices,
  ]);
  const assetPage = useLocalPage(results, `${id}/${query}/${assetFilter}`);
  // Slice first. At most one page of rows is split by type per render.
  const listedAssets = assetPage.data.filter((item) => "templateId" in item);
  const listedExternalDevices = assetPage.data.filter(
    (item) => "device" in item,
  );
  const fileAsset =
    filesOpened &&
    !workbench.editing &&
    asset &&
    allows(environment, "file", asset.id)
      ? asset
      : undefined;
  const servedAsset = spec.assets.find((item) => item.id === serving);
  const observedAsset =
    !workbench.editing &&
    observationOpened &&
    asset &&
    allows(environment, "observe", asset.id)
      ? asset
      : undefined;
  const connect = (kind: Schema<"ConsoleKind">) => {
    if (asset)
      window.open(
        consoleHref(id, asset.id, kind),
        "_blank",
        "noopener,noreferrer",
      );
  };
  const network = spec.networks.find((item) => item.id === selection);
  const status =
    workbench.state.data?.status ?? environment?.status ?? "unknown";
  const operation = workbench.state.data?.operation;
  const stop = useMemo(
    () => readStopEvidence(workbench.state.data),
    [workbench.state.data],
  );
  const reviewStop = Boolean(stop?.pending.length);
  const uncertainStop =
    reviewStop || Boolean(workbench.state.data?.stopProgress && !stop);
  const busy =
    ["deploying", "changing", "destroying"].includes(status) ||
    operation?.state === "queued" ||
    operation?.state === "running" ||
    workbench.retry.isPending;
  const forceTarget = workbench.state.data?.assets.find(
    (item) => item.assetId === forcedStop?.asset.id,
  );
  const forceValid = Boolean(
    forcedStop &&
    !busy &&
    !workbench.state.isError &&
    forcedStop.revision === environment?.revision &&
    forceTarget?.instanceId === forcedStop.instanceId &&
    allows(environment, "operate", forcedStop.asset.id),
  );
  const address = useAddressEdit({
    environment,
    asset,
    revision: workbench.state.data?.revision,
    active:
      !workbench.editing &&
      !fileAsset &&
      !observedAsset &&
      !traffic &&
      !performance,
    enabled:
      canCompose &&
      !busy &&
      !uncertainStop &&
      !workbench.state.isError &&
      !workbench.action.isPending &&
      ["running", "stopped", "suspended"].includes(status),
    refresh: workbench.refresh,
  });
  const presentation = {
    ...feature,
    open: (key: string, trigger: SVGGraphicsElement) => {
      if (address.editing) return;
      address.clear();
      setFocusRequest(undefined);
      feature.open(key, trigger);
    },
    choose: (key: string) => {
      if (address.editing || featured?.id === key) return;
      address.clear();
      feature.choose(key);
    },
    close: () => {
      if (address.editing) return;
      address.clear();
      feature.close();
    },
  };
  const activeAction = ["running", "suspended"].includes(status)
    ? status === "suspended"
      ? "resume"
      : "stop"
    : "start";
  const hasObjects = Boolean(
    spec.assets.length || spec.networks.length || spec.routers?.length,
  );
  const latestOperation = operation ?? workbench.operations.data?.[0];
  const stopResolved =
    stop &&
    !reviewStop &&
    operation?.state === "failed" &&
    (operation.phase === "control" || operation.phase === "settle");
  const taskState = stopResolved ? undefined : latestOperation?.state;
  const switchView = (value: typeof view) => {
    if (address.applying) return;
    feature.leave();
    address.clear();
    setFocusRequest(undefined);
    setView(value);
    setFilesOpened(false);
    setObservationOpened(false);
  };
  const locateRow = (objectId: string) => {
    if (address.applying) return;
    rowTrigger.current = null;
    switchView("topology");
    setSelection(objectId);
    setFocusRequest({ id: objectId, keyboard: true });
  };
  const blockEdit =
    busy ||
    uncertainStop ||
    workbench.state.isError ||
    status === "destroyed" ||
    workbench.action.isPending ||
    address.applying ||
    !canCompose;
  const beginEdit = () => {
    if (blockEdit) return;
    address.clear();
    setView(list ? "assets" : "topology");
    setObservationOpened(false);
    setFilesOpened(false);
    workbench.beginEdit();
  };
  const adding = (
    kind: "asset" | "network" | "router" | "external" | "external-network",
  ) => {
    if (!workbench.editing && blockEdit) return;
    if (!workbench.editing) beginEdit();
    setEditingObject(false);
    setEditor(kind);
  };
  const editObject = () => {
    setEditingObject(true);
    setEditor(
      externalDevice
        ? "external"
        : router
          ? "router"
          : asset
            ? "asset"
            : "network",
    );
  };
  const updateAsset = (value: Asset) => {
    workbench.setSpec((current) => ({
      ...current,
      assets: current.assets.some((item) => item.id === value.id)
        ? current.assets.map((item) => (item.id === value.id ? value : item))
        : [...current.assets, value],
    }));
    selectObject(value.id);
    setEditor(undefined);
  };
  const updateNetwork = (value: NetworkModel, routerIds?: string[]) => {
    workbench.setSpec((current) => {
      const routers = current.routers?.map((item) => {
        if (!routerIds) return item;
        const existing = item.interfaces.find(
          (iface) => iface.networkId === value.id,
        );
        if (existing && routerIds.includes(item.id)) return item;
        return {
          ...item,
          interfaces: [
            ...item.interfaces.filter((iface) => iface.networkId !== value.id),
            ...(routerIds.includes(item.id)
              ? [
                  {
                    id: randomUUID(),
                    networkId: value.id,
                    address: "",
                  },
                ]
              : []),
          ],
        };
      });
      const networks = current.networks.some((item) => item.id === value.id)
        ? current.networks.map((item) => (item.id === value.id ? value : item))
        : [...current.networks, value];
      return {
        ...current,
        networks: routerGateways(
          networks,
          current.routers ?? [],
          routers ?? [],
        ),
        routers,
        routes: current.routes?.filter(
          (route) =>
            !routerIds ||
            route.networkId !== value.id ||
            (route.routerId !== undefined &&
              routerIds.includes(route.routerId)),
        ),
      };
    });
    selectObject(value.id);
    setEditor(editor === "external-network" ? "external" : undefined);
  };
  const updateRouter = (
    value: Schema<"LogicalRouter">,
    routes: Schema<"Route">[],
  ) => {
    workbench.setSpec((current) => {
      const routers = current.routers?.some((item) => item.id === value.id)
        ? current.routers.map((item) => (item.id === value.id ? value : item))
        : [...(current.routers ?? []), value];
      return {
        ...current,
        routers,
        networks: routerGateways(
          current.networks,
          current.routers ?? [],
          routers,
        ),
        routes: [
          ...(current.routes ?? []).filter(
            (route) => route.routerId !== value.id,
          ),
          ...routes,
        ],
      };
    });
    selectObject(value.id);
    setEditor(undefined);
  };
  const remove = () => {
    workbench.setSpec((current) => {
      const routers = current.routers
        ?.filter((item) => item.id !== selection)
        .map((item) => ({
          ...item,
          interfaces: item.interfaces.filter(
            (iface) => iface.networkId !== selection,
          ),
        }));
      return {
        ...current,
        assets: current.assets
          .filter((item) => item.id !== selection)
          .map((item) => ({
            ...item,
            interfaces: item.interfaces.filter(
              (iface) => iface.networkId !== selection,
            ),
          })),
        networks: routerGateways(
          current.networks
            .filter((item) => item.id !== selection)
            .map((item) => ({
              ...item,
              devices: item.devices?.filter(
                (device) => device.id !== selection,
              ),
            })),
          current.routers ?? [],
          routers ?? [],
        ),
        routers,
        routes: current.routes?.filter(
          (item) => item.networkId !== selection && item.routerId !== selection,
        ),
        policies: current.policies?.filter(
          (item) => item.networkId !== selection,
        ),
        services: current.services?.filter((service) =>
          current.assets.some(
            (item) =>
              item.id === service.assetId &&
              item.id !== selection &&
              item.interfaces.some(
                (iface) =>
                  iface.id === service.interfaceId &&
                  iface.networkId !== selection,
              ),
          ),
        ),
      };
    });
    selectObject(undefined);
  };
  const duplicate = () => {
    if (asset)
      updateAsset({
        ...structuredClone(asset),
        id: randomUUID(),
        name: `${asset.name}-副本`,
        interfaces: asset.interfaces.map((item) => ({
          ...item,
          id: randomUUID(),
          address: "",
          mac: "",
        })),
        volumes: asset.volumes?.map((volume) => ({
          ...volume,
          id: randomUUID(),
        })),
      });
  };
  const errors = [
    workbench.environment.error,
    workbench.templates.error,
    workbench.state.error,
    workbench.action.error,
    workbench.retry.error,
    workbench.saveDraft.error,
    workbench.discard.error,
    workbench.saveView.error,
    layout.error,
  ];
  if (workbench.environment.isPending) return <Loading />;
  if (!environment)
    return (
      <main className="collection-page">
        <ErrorMessage error={workbench.environment.error} />
      </main>
    );
  const paired =
    handset &&
    !workbench.editing &&
    !reviewStop &&
    !observedAsset &&
    !featured &&
    status === "running";
  const utilities = (
    <>
      {environment.permissions?.includes("access") && (
        <Button
          variant="default"
          aria-label="VPN"
          title="VPN"
          className={styles.utility}
          leftSection={<KeyRound size={15} />}
          onClick={() => setVPNOpened(true)}
        >
          VPN
        </Button>
      )}
      {environment.permissions?.includes("manage") && (
        <Button
          variant="default"
          aria-label="共享环境"
          title="共享环境"
          className={styles.utility}
          leftSection={<UsersRound size={15} />}
          onClick={() => setSharing(true)}
        >
          共享
        </Button>
      )}
    </>
  );
  const stops =
    workbench.preview.data?.changes.filter(
      (item) => item.kind === "asset" && item.requiresStop,
    ).length ?? 0;
  return (
    <main
      className={styles.workbench}
      data-studio={!!featured}
      data-workspace={
        fileAsset ? "files" : observedAsset ? "observation" : view
      }
      data-editing={workbench.editing}
      data-scene={view === "topology" && !fileAsset && !observedAsset}
      data-catalog={list && !fileAsset && !observedAsset}
      data-inset={Boolean(fileAsset || observedAsset || performance || traffic)}
    >
      <div className={styles.chrome} data-paired={paired}>
        <header className={styles.header}>
          <div className={styles.identity}>
            <ActionIcon
              component={Link}
              to="/environments"
              variant="subtle"
              color="gray"
              aria-label="返回环境列表"
            >
              <ArrowLeft size={18} />
            </ActionIcon>
            <div className={styles.title}>
              <h1 title={environment.name}>{environment.name}</h1>
              {stop && reviewStop ? (
                <button
                  className={styles.taskButton}
                  onClick={() => setTasksOpened(true)}
                  aria-live="polite"
                >
                  {stopLabel(stop)}
                </button>
              ) : (
                <Status value={status} />
              )}
              {canRead && (
                <StorageUsage id={id} revision={environment.revision} />
              )}
            </div>
            {workbench.editing && (
              <span className={styles.editing}>调整中</span>
            )}
          </div>
          <div className={styles.actions}>
            {!paired && utilities}
            {workbench.editing ? (
              <>
                <Button
                  variant="default"
                  onClick={() => workbench.saveDraft.mutate()}
                  loading={workbench.saveDraft.isPending}
                >
                  保存草稿
                </Button>
                <Button
                  leftSection={<GitBranch size={15} />}
                  onClick={() => {
                    workbench.apply.reset();
                    workbench.preview.mutate();
                  }}
                  loading={workbench.preview.isPending}
                  disabled={blockEdit}
                >
                  预览变更
                </Button>
                <Menu>
                  <Menu.Target>
                    <ActionIcon variant="default" aria-label="草稿操作">
                      <MoreHorizontal size={18} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<Save size={15} />}
                      onClick={() => setSavingBlueprint(true)}
                    >
                      保存为环境模板
                    </Menu.Item>
                    <Menu.Item onClick={() => workbench.saveDraft.mutate()}>
                      返回现场
                    </Menu.Item>
                    <Menu.Item
                      color="red"
                      leftSection={<Trash2 size={15} />}
                      onClick={() => workbench.discard.mutate()}
                    >
                      放弃草稿
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </>
            ) : (
              <>
                {canCompose && (
                  <Button
                    variant="default"
                    className={styles.adjust}
                    leftSection={<Pencil size={15} />}
                    onClick={beginEdit}
                    disabled={blockEdit}
                  >
                    {environment.draft ? "继续调整" : "调整环境"}
                  </Button>
                )}
                {canOperate && reviewStop ? (
                  <Button
                    variant="default"
                    onClick={() => setTasksOpened(true)}
                  >
                    查看剩余 {stop!.pending.length} 台
                  </Button>
                ) : (
                  canOperate && (
                    <Button
                      variant={activeAction === "stop" ? "outline" : "filled"}
                      color={activeAction === "stop" ? "red" : undefined}
                      leftSection={
                        activeAction === "start" ? (
                          <Play size={15} />
                        ) : undefined
                      }
                      loading={workbench.action.isPending}
                      disabled={
                        busy ||
                        status === "destroyed" ||
                        status === "unknown" ||
                        uncertainStop ||
                        address.applying
                      }
                      onClick={() =>
                        workbench.action.mutate({ action: activeAction })
                      }
                    >
                      {activeAction === "start"
                        ? "运行"
                        : activeAction === "resume"
                          ? "继续运行"
                          : "停止"}
                    </Button>
                  )
                )}
                {(canRead || canCompose || canOperate || canManage) && (
                  <Menu position="bottom-end">
                    <Menu.Target>
                      <ActionIcon
                        variant="default"
                        data-environment-menu
                        aria-label="环境操作"
                      >
                        <MoreHorizontal size={18} />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      {canRead && (
                        <Menu.Item onClick={() => setRecoveryOpened(true)}>
                          恢复点
                        </Menu.Item>
                      )}
                      {canCompose && (
                        <Menu.Item
                          color="red"
                          disabled={busy || status === "destroyed"}
                          onClick={() => setResetting(true)}
                        >
                          全面重建环境
                        </Menu.Item>
                      )}
                      {canCompose && (
                        <Menu.Item
                          leftSection={<Save size={15} />}
                          onClick={() => setSavingBlueprint(true)}
                        >
                          保存为环境模板
                        </Menu.Item>
                      )}
                      {canOperate && (
                        <>
                          <Menu.Divider />
                          {status === "suspended" && (
                            <Menu.Item
                              color="red"
                              onClick={() =>
                                workbench.action.mutate({ action: "stop" })
                              }
                            >
                              停止环境
                            </Menu.Item>
                          )}
                          <Menu.Item
                            disabled={busy || status !== "running"}
                            onClick={() =>
                              workbench.action.mutate({ action: "suspend" })
                            }
                          >
                            暂停环境
                          </Menu.Item>
                          <Menu.Item
                            disabled={busy || status !== "running"}
                            onClick={() =>
                              workbench.action.mutate({ action: "reboot" })
                            }
                          >
                            重启环境
                          </Menu.Item>
                        </>
                      )}
                      {canManage && (
                        <>
                          <Menu.Divider />
                          <Menu.Item
                            color="red"
                            disabled={busy || status === "destroyed"}
                            leftSection={<Trash2 size={15} />}
                            onClick={() => setDestroying(true)}
                          >
                            销毁环境
                          </Menu.Item>
                        </>
                      )}
                    </Menu.Dropdown>
                  </Menu>
                )}
              </>
            )}
          </div>
        </header>
        {!observedAsset && (
          <div className={styles.toolbar}>
            <div className={styles.viewControls}>
              <SegmentedControl
                className={styles.views}
                classNames={{ innerLabel: styles.viewLabel }}
                transitionDuration={150}
                aria-label="工作区视图"
                value={view}
                onChange={(value) => switchView(value as WorkbenchView)}
                data={[
                  { value: "topology", label: "拓扑" },
                  { value: "assets", label: "资产" },
                  { value: "traffic", label: "流量" },
                  { value: "performance", label: "性能" },
                ].filter(
                  (item) =>
                    ["topology", "assets"].includes(item.value) ||
                    (!workbench.editing && allows(environment, "observe")),
                )}
              />
              {hasObjects && !fileAsset && !featured && view === "topology" && (
                <ObjectLocator
                  spec={spec}
                  templates={templates}
                  onSelect={(id) => {
                    selectObject(id);
                    setFocusRequest({ id });
                  }}
                />
              )}
            </div>
            <div className={styles.addControls}>
              {workbench.editing && (
                <Menu position="bottom-end">
                  <Menu.Target>
                    <Button
                      variant="default"
                      size="xs"
                      leftSection={<Plus size={14} />}
                      rightSection={<ChevronDown size={13} />}
                    >
                      添加
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<Box size={16} />}
                      onClick={() => adding("asset")}
                    >
                      资产
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<Network size={16} />}
                      onClick={() => adding("network")}
                    >
                      交换机
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<Router size={16} />}
                      onClick={() => adding("router")}
                    >
                      路由器
                    </Menu.Item>
                    {identity.data?.administrator && (
                      <Menu.Item
                        leftSection={<Router size={16} />}
                        onClick={() => adding("external")}
                      >
                        外部设备
                      </Menu.Item>
                    )}
                  </Menu.Dropdown>
                </Menu>
              )}

              {paired && utilities}
              <button
                className={styles.taskButton}
                aria-label="运行任务"
                title="运行任务"
                data-state={taskState}
                aria-expanded={tasksOpened}
                onClick={() => setTasksOpened(true)}
              >
                <ListChecks size={16} />
                <span>运行任务</span>
                {taskState && taskState !== "succeeded" && (
                  <Status value={taskState} />
                )}
              </button>
            </div>
          </div>
        )}
      </div>
      {errors.map((error, index) => (
        <ErrorMessage key={index} error={error} />
      ))}
      {environment.error &&
        !(stopResolved && environment.operationId === stop.operationId) && (
          <div className={styles.error} role="alert">
            <span>{environment.error}</span>
            <button onClick={() => setTasksOpened(true)}>查看任务</button>
          </div>
        )}
      <div className={styles.body}>
        <section
          className={styles.canvas}
          data-view={view}
          aria-label={
            fileAsset
              ? "资产文件"
              : observedAsset
                ? "资产性能"
                : performance
                  ? "性能工作区"
                  : list
                    ? "资产管理"
                    : traffic
                      ? "流量工作区"
                      : "环境拓扑"
          }
        >
          <div
            key={
              fileAsset
                ? `files-${fileAsset.id}`
                : observedAsset
                  ? `observe-${observedAsset.id}`
                  : view
            }
            className={`${styles.viewContent} ${motionStyles.enter}`}
          >
            {performance && !observedAsset ? (
              <Suspense fallback={<Loading />}>
                <PerformanceWorkspace
                  environmentId={id}
                  assets={spec.assets}
                  onAsset={(item) => {
                    selectObject(item.id);
                    setObservationOpened(true);
                    setFilesOpened(false);
                  }}
                />
              </Suspense>
            ) : !hasObjects ? (
              <Empty
                icon={
                  <svg
                    className={styles.blueprint}
                    width="156"
                    height="78"
                    viewBox="0 0 156 78"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <g opacity=".68" strokeDasharray="3 4">
                      <path d="M18 60V31q0-5 5-5h30m85 34V31q0-5-5-5h-30" />
                      <rect x="2" y="50" width="32" height="23" rx="4" />
                      <rect x="122" y="50" width="32" height="23" rx="4" />
                    </g>
                    <path
                      fill="var(--surface)"
                      d="M51 18 78 5l27 13v11L78 43 51 29Z"
                    />
                    <path
                      fill="var(--accent-soft)"
                      d="m51 18 27 14 27-14-27-13Z"
                    />
                    <path d="M78 33v9m-19-16 4 2m3 2 4 2m20-1 7-4" />
                    <path d="M78 51v9m0 8v6M68 63h20" opacity=".7" />
                  </svg>
                }
                title="暂无网络设备"
                action={
                  workbench.editing || !blockEdit ? "添加交换机" : undefined
                }
                onAction={() => adding("network")}
              />
            ) : traffic ? (
              <Suspense fallback={<Loading />}>
                <TrafficWorkspace
                  canvas={canvas}
                  graph={graph}
                  colors={colors}
                  environment={environment}
                  onView={
                    canCompose
                      ? (view) => workbench.saveView.mutateAsync(view)
                      : undefined
                  }
                />
              </Suspense>
            ) : observedAsset ? (
              <Suspense fallback={<Loading />}>
                <ObservationWorkspace
                  key={observedAsset.id}
                  environmentId={id}
                  asset={observedAsset}
                  networks={spec.networks}
                  backLabel={
                    performance
                      ? "返回环境性能"
                      : list
                        ? "返回资产列表"
                        : "返回拓扑"
                  }
                  onClose={() => setObservationOpened(false)}
                />
              </Suspense>
            ) : fileAsset ? (
              <FileWorkspace
                key={fileAsset.id}
                environmentId={id}
                asset={fileAsset}
                onClose={() => setFilesOpened(false)}
                onSettings={
                  templatesById.get(fileAsset.templateId)?.kind === "vm"
                    ? () =>
                        setConnectionSettings({
                          asset: fileAsset,
                          kind: "ssh",
                        })
                    : undefined
                }
              />
            ) : list ? (
              <div className={styles.assetList}>
                <div className={styles.listTools}>
                  <SegmentedControl
                    className={styles.listKind}
                    size="sm"
                    aria-label="对象类型"
                    value={listKind}
                    onChange={(value) => {
                      setListKind(value);
                      selectObject(undefined);
                    }}
                    data={[
                      { value: "assets", label: "资产" },
                      { value: "networks", label: "网段" },
                    ]}
                  />
                  <div className={styles.listSearch}>
                    <CatalogSearch
                      label={listKind === "assets" ? "查找资产" : "查找网段"}
                      value={query}
                      onChange={setQuery}
                    />
                  </div>
                  {listKind === "assets" && (
                    <Select
                      className={styles.listStatus}
                      aria-label="资产状态"
                      value={assetFilter}
                      onChange={(value) => setAssetFilter(value!)}
                      allowDeselect={false}
                      data={[
                        { value: "all", label: "全部状态" },
                        { value: "running", label: "运行中" },
                        { value: "stopped", label: "已停止" },
                        { value: "suspended", label: "已暂停" },
                        { value: "failed", label: "失败" },
                      ]}
                    />
                  )}
                </div>
                <div key={listKind} className={motionStyles.enter}>
                  {listKind === "networks" ? (
                    <NetworkList
                      spec={spec}
                      query={query}
                      selection={selection}
                      onSelect={inspectRow}
                      onLocate={locateRow}
                      onClear={clearFilters}
                    />
                  ) : (
                    <div className={styles.tableScroll}>
                      <table
                        className={styles.assetTable}
                        aria-label="运行资产"
                      >
                        <thead>
                          <tr>
                            <th>资产</th>
                            <th>状态</th>
                            <th>连接网段</th>
                            <th>地址</th>
                          </tr>
                        </thead>
                        <tbody>
                          {listedAssets.map((item) => (
                            <tr
                              key={item.id}
                              aria-selected={selection === item.id}
                              onClick={(e) =>
                                inspectRow(
                                  item.id,
                                  e.currentTarget.querySelector("button"),
                                )
                              }
                              onContextMenu={(event) => {
                                event.preventDefault();
                                selectObject(item.id);
                                setContext({
                                  id: item.id,
                                  x: event.clientX,
                                  y: event.clientY,
                                });
                              }}
                            >
                              <td>
                                <div className={styles.rowTitle}>
                                  <button className={styles.assetName}>
                                    {templatesById.get(item.templateId)
                                      ?.kind ? (
                                      <CatalogMark
                                        kind={
                                          templatesById.get(item.templateId)!
                                            .kind
                                        }
                                        size={42}
                                      />
                                    ) : (
                                      <Box size={17} />
                                    )}
                                    {item.name}
                                  </button>
                                  <LocateInDiagram
                                    id={item.id}
                                    name={item.name}
                                    onLocate={locateRow}
                                  />
                                </div>
                              </td>
                              <td>
                                <Status
                                  value={assetStates.get(item.id) ?? "draft"}
                                />
                              </td>
                              <td>
                                {item.interfaces.length
                                  ? item.interfaces.map((nic) => (
                                      <span
                                        key={nic.id}
                                        className={styles.networkPair}
                                        title={networkNames.get(nic.networkId)}
                                      >
                                        <i
                                          style={{
                                            background: colors.get(
                                              nic.networkId,
                                            ),
                                          }}
                                          aria-hidden="true"
                                        />
                                        <span>
                                          {networkNames.get(nic.networkId) ??
                                            "—"}
                                        </span>
                                      </span>
                                    ))
                                  : "—"}
                              </td>
                              <td className="mono">
                                {item.interfaces.length
                                  ? item.interfaces.map((nic) => (
                                      <span
                                        key={nic.id}
                                        className={styles.networkPair}
                                        title={nic.address}
                                      >
                                        <span>{nic.address || "—"}</span>
                                      </span>
                                    ))
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                          {listedExternalDevices.map(({ device, network }) => (
                            <tr
                              key={device.id}
                              aria-selected={selection === device.id}
                              onClick={(e) =>
                                inspectRow(
                                  device.id,
                                  e.currentTarget.querySelector("button"),
                                )
                              }
                            >
                              <td>
                                <div className={styles.rowTitle}>
                                  <button className={styles.assetName}>
                                    <Router size={17} />
                                    {device.name}
                                  </button>
                                  <LocateInDiagram
                                    id={device.id}
                                    name={device.name}
                                    onLocate={locateRow}
                                  />
                                </div>
                              </td>
                              <td>外部设备</td>
                              <td>{network.name}</td>
                              <td className="mono">{device.address}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <ListPagination list={assetPage} />
                      {!results.length && (
                        <Empty
                          icon={<Box size={30} />}
                          title={
                            query || assetFilter !== "all"
                              ? "没有匹配的资产"
                              : "暂无资产"
                          }
                          clearFilters={
                            query || assetFilter !== "all"
                              ? clearFilters
                              : undefined
                          }
                        />
                      )}
                    </div>
                  )}
                </div>
                {workbench.editing && (
                  <Button
                    variant="subtle"
                    leftSection={<Plus size={15} />}
                    onClick={() =>
                      adding(listKind === "assets" ? "asset" : "network")
                    }
                  >
                    {listKind === "assets" ? "添加资产" : "添加网段"}
                  </Button>
                )}
              </div>
            ) : layout.isPending ? (
              <Loading />
            ) : (
              <TopologyCanvas
                environmentName={environment.name}
                canvas={canvas}
                presentation={presentation}
                focusRequest={focusRequest}
                focus={address.focus}
                colors={colors}
                locked={address.editing}
                onPort={(assetId, interfaceId, trigger) => {
                  if (address.editing || workbench.editing) return;
                  setSelection(assetId);
                  setFocusRequest(undefined);
                  address.choose({ assetId, interfaceId }, trigger, true);
                }}
                nodes={graph.nodes}
                edges={graph.edges}
                selection={selection}
                onSelect={selectObject}
                editing={workbench.editing}
                onConnect={({ source, target }) => {
                  const routerId = spec.routers?.find(
                    (item) => item.id === source || item.id === target,
                  )?.id;
                  const connectedNetwork = spec.networks.find(
                    (item) => item.id === source || item.id === target,
                  )?.id;
                  if (routerId && connectedNetwork) {
                    workbench.setSpec((value) =>
                      connectRouter(value, routerId, connectedNetwork),
                    );
                    return;
                  }
                  const assetId = spec.assets.some((item) => item.id === source)
                    ? source
                    : target;
                  const networkId = spec.networks.some(
                    (item) => item.id === source,
                  )
                    ? source
                    : target;
                  if (assetId && networkId && assetId !== networkId)
                    workbench.setSpec((value) =>
                      connectAsset(value, assetId, networkId),
                    );
                }}
                onContext={(objectId, x, y) => {
                  if (address.editing) return;
                  selectObject(objectId);
                  setContext({ id: objectId, x, y });
                }}
              />
            )}
          </div>
        </section>
        <AnimatePresence initial={false}>
          {(asset || network || router || externalDevice) &&
            !featured?.folded &&
            !fileAsset &&
            !observedAsset &&
            !traffic &&
            !performance && (
              <ObjectInspector
                docked={view === "topology"}
                featured={!!featured}
                address={address}
                asset={asset}
                network={network}
                router={router}
                device={externalDevice?.device}
                deviceNetwork={externalDevice?.network}
                spec={spec}
                template={asset && templatesById.get(asset.templateId)}
                state={workbench.state.data}
                editing={workbench.editing}
                busy={busy}
                canOperate={allows(environment, "operate", asset?.id)}
                canManage={allows(environment, "manage", asset?.id)}
                canCapture={Boolean(identity.data?.administrator)}
                onCapture={() => setCapturing(asset)}
                onMigrate={() => setMigrating(asset)}
                canConnect={allows(environment, "session", asset?.id)}
                canFile={allows(environment, "file", asset?.id)}
                onFiles={() => {
                  feature.leave();
                  setObservationOpened(false);
                  setFilesOpened(true);
                }}
                canObserve={allows(environment, "observe", asset?.id)}
                canAccess={allows(environment, "access", asset?.id)}
                services={workbench.services.data ?? []}
                onClose={featured ? feature.fold : closeInspector}
                onEdit={editObject}
                onRemove={remove}
                onDuplicate={duplicate}
                onAction={(action) => {
                  if (action === "rebuild") return setRebuilding(asset);
                  if (action === "force-stop") {
                    const target = workbench.state.data?.assets.find(
                      (item) => item.assetId === asset?.id,
                    );
                    if (asset && target?.instanceId)
                      setForcedStop({
                        asset,
                        revision: environment.revision,
                        instanceId: target.instanceId,
                      });
                    return;
                  }
                  workbench.action.mutate({ action, assetId: asset?.id });
                }}
                onConnect={connect}
                onLogs={() => setLogging(asset)}
                onObserve={() => {
                  feature.leave();
                  setFilesOpened(false);
                  setObservationOpened(true);
                }}
                onServices={() => {
                  workbench.exposeService.reset();
                  workbench.revokeService.reset();
                  setServing(asset?.id);
                }}
                onSelect={selectObject}
                onDiscover={
                  identity.data?.administrator && canCompose
                    ? () => adding("external")
                    : undefined
                }
              />
            )}
        </AnimatePresence>
      </div>
      {migrating && (
        <MigrationDialog
          id={id}
          asset={migrating}
          revision={environment.revision}
          onClose={() => setMigrating(undefined)}
          onSubmitted={workbench.refresh}
        />
      )}
      {connectionSettings && (
        <ConnectionDialog
          environmentId={id}
          asset={connectionSettings.asset}
          kind={connectionSettings.kind}
          onClose={() => setConnectionSettings(undefined)}
          onSaved={() => {
            void queryClient.invalidateQueries({
              queryKey: [
                connectionSettings.kind,
                id,
                connectionSettings.asset.id,
              ],
            });
            void queryClient.invalidateQueries({
              queryKey: ["files", id, connectionSettings.asset.id],
            });
            setConnectionSettings(undefined);
          }}
        />
      )}
      {capturing && (
        <CaptureTemplateDialog
          environmentId={id}
          asset={capturing}
          revision={environment.revision}
          defaultInitialization={
            templatesById.get(capturing.templateId)?.initialization
          }
          onClose={() => setCapturing(undefined)}
          onCreated={workbench.refresh}
        />
      )}
      <TaskTray
        opened={tasksOpened}
        onClose={() => setTasksOpened(false)}
        canRetry={(assetId) => !busy && allows(environment, "operate", assetId)}
        operations={workbench.operations.data ?? []}
        operation={operation}
        pagination={workbench.operations}
        spec={spec}
        retrying={workbench.retry.isPending}
        scopedStop={Boolean(workbench.state.data?.stopProgress)}
        stop={
          stop
            ? {
                evidence: stop,
                refreshing: workbench.state.isFetching,
                readError: workbench.state.error,
                retryError:
                  workbench.retry.variables?.operationId === stop.operationId
                    ? workbench.retry.error
                    : null,
                onRefresh: () => {
                  workbench.retry.reset();
                  void workbench.state.refetch();
                },
              }
            : undefined
        }
        onRetry={(operationId, expectedAssetIds) =>
          workbench.retry.mutate({ operationId, expectedAssetIds })
        }
      />
      {sharing && (
        <SharingDrawer
          environment={environment}
          onClose={() => setSharing(false)}
        />
      )}
      {vpnOpened && environment.permissions?.includes("access") && (
        <VPNDrawer
          vpn={vpn}
          spec={environment.appliedSpec ?? { networks: [], assets: [] }}
          busy={
            busy ||
            status === "destroyed" ||
            operation?.state === "queued" ||
            operation?.state === "running"
          }
          onClose={() => setVPNOpened(false)}
        />
      )}
      {logging && (
        <LogDrawer
          environmentId={id}
          asset={logging}
          onClose={() => setLogging(undefined)}
        />
      )}
      {servedAsset && (
        <ServiceDrawer
          key={servedAsset.id}
          asset={servedAsset}
          spec={spec}
          services={workbench.services.data ?? []}
          loading={workbench.services.isLoading}
          pending={
            busy ||
            workbench.exposeService.isPending ||
            workbench.revokeService.isPending
          }
          canManage={allows(environment, "access", servedAsset.id)}
          error={
            workbench.services.error ??
            workbench.exposeService.error ??
            workbench.revokeService.error
          }
          onCreate={(body, onAccepted) =>
            workbench.exposeService.mutate(
              { assetId: servedAsset.id, ...body },
              { onSuccess: onAccepted },
            )
          }
          onRevoke={(serviceId) => workbench.revokeService.mutate(serviceId)}
          onClose={() => setServing(undefined)}
        />
      )}
      {editor === "asset" && (
        <AssetEditor
          asset={editingObject ? asset : undefined}
          templates={templates}
          pagination={workbench.templates}
          search={workbench.templateSearch}
          onSearch={workbench.setTemplateSearch}
          spec={spec}
          onSave={updateAsset}
          onClose={() => setEditor(undefined)}
        />
      )}
      {editor === "router" && (
        <RouterEditor
          router={editingObject ? router : undefined}
          spec={spec}
          onSave={updateRouter}
          onClose={() => setEditor(undefined)}
        />
      )}
      {editor === "external" && (
        <ExternalDeviceEditor
          networks={spec.networks}
          assets={spec.assets}
          selectedNetwork={
            externalDevice?.network.id ??
            (network?.external ? network.id : undefined)
          }
          device={editingObject ? externalDevice?.device : undefined}
          onSave={updateNetwork}
          onConnectNetwork={() => adding("external-network")}
          onClose={() => setEditor(undefined)}
        />
      )}
      {(editor === "network" || editor === "external-network") && (
        <NetworkEditor
          initialExternal={editor === "external-network"}
          network={editingObject ? network : undefined}
          spec={spec}
          onSave={updateNetwork}
          onClose={() => setEditor(undefined)}
        />
      )}
      {savingBlueprint && (
        <SaveBlueprintDialog
          environmentId={environment.id}
          environmentName={environment.name}
          expectedRevision={environment.revision}
          spec={spec}
          onClose={() => setSavingBlueprint(false)}
        />
      )}
      <Modal
        opened={
          Boolean(workbench.preview.data) || Boolean(workbench.preview.error)
        }
        onClose={() => workbench.preview.reset()}
        title="应用环境变更"
        centered
        size="md"
      >
        <ErrorMessage error={workbench.preview.error} />
        <ErrorMessage error={workbench.apply.error} />
        {workbench.preview.data && (
          <>
            <div className={styles.changeReview}>
              {stops > 0 && (
                <strong className={styles.impact}>{stops} 台需停机</strong>
              )}
              {workbench.preview.data.changes.length ? (
                workbench.preview.data.changes.map((item) => (
                  <div
                    key={item.kind + ":" + item.id}
                    className={styles.change}
                    data-effect={item.effect}
                  >
                    <span>
                      {
                        {
                          add: "新增",
                          update: "修改",
                          replace: "替换",
                          remove: "移除",
                        }[item.effect]
                      }
                    </span>
                    <strong>{item.name}</strong>
                    {item.requiresStop && (
                      <span className={styles.stopRequired}>需要停机</span>
                    )}
                    {item.dataEffect && <p>{item.dataEffect}</p>}
                  </div>
                ))
              ) : (
                <div className={styles.empty}>没有改动</div>
              )}
            </div>
            <div className="dialog-actions">
              <Button
                variant="default"
                onClick={() => workbench.preview.reset()}
              >
                返回调整
              </Button>
              <Button
                onClick={() => workbench.apply.mutate()}
                loading={workbench.apply.isPending}
                disabled={
                  !workbench.preview.data.changes.length ||
                  (workbench.apply.error instanceof ApiError &&
                    workbench.apply.error.status === 409) ||
                  blockEdit
                }
              >
                应用变更
              </Button>
            </div>
          </>
        )}
      </Modal>
      <Modal
        opened={Boolean(forcedStop)}
        onClose={() => setForcedStop(undefined)}
        title={`强制停止 ${forcedStop?.asset.name ?? ""}？`}
        centered
        size="sm"
      >
        <p>
          {forceValid
            ? "将直接中断运行，未保存的数据可能丢失。"
            : "资产状态已变化，请重新核对。"}
        </p>
        <div className="dialog-actions">
          <Button
            variant="default"
            data-autofocus
            onClick={() => setForcedStop(undefined)}
          >
            取消
          </Button>
          <Button
            color="red"
            disabled={!forceValid}
            loading={workbench.action.isPending}
            onClick={() => {
              if (!forcedStop || !forceValid) return;
              workbench.action.mutate({
                action: "force-stop",
                assetId: forcedStop.asset.id,
              });
              setForcedStop(undefined);
            }}
          >
            确认强制停止
          </Button>
        </div>
      </Modal>
      <Modal
        opened={Boolean(rebuilding)}
        onClose={() => setRebuilding(undefined)}
        title={`重建 ${rebuilding?.name ?? ""}`}
        centered
        size="sm"
      >
        <p>系统盘上的改动将清除，恢复为模板初始内容。</p>
        <div className="dialog-actions">
          <Button variant="default" onClick={() => setRebuilding(undefined)}>
            取消
          </Button>
          <Button
            color="red"
            loading={workbench.action.isPending}
            disabled={busy}
            onClick={() => {
              workbench.action.mutate({
                action: "rebuild",
                assetId: rebuilding!.id,
              });
              setRebuilding(undefined);
            }}
          >
            重建资产
          </Button>
        </div>
      </Modal>
      <Modal
        opened={resetting}
        onClose={() => setResetting(false)}
        title={`全面重建 ${environment.name}`}
        centered
        size="sm"
      >
        <p>
          全部资产的系统盘和环境数据卷将恢复初始内容。网络、IP、名称和规格保留。
        </p>
        {spec.assets.some((asset) =>
          asset.volumes?.some((volume) => volume.persistentVolumeId),
        ) && <p>独立挂载的数据卷将解除挂载，原卷保留。</p>}
        <div className="dialog-actions">
          <Button variant="default" onClick={() => setResetting(false)}>
            取消
          </Button>
          <Button
            color="red"
            disabled={busy}
            loading={workbench.action.isPending}
            onClick={() => {
              workbench.action.mutate({
                action: "rebuild",
                resetVolumes: true,
              });
              setResetting(false);
            }}
          >
            清空改动并重建
          </Button>
        </div>
      </Modal>
      <Modal
        opened={destroying}
        onClose={() => setDestroying(false)}
        title={`销毁 ${environment.name}`}
        centered
        size="sm"
      >
        <div className="destroy-summary">
          <strong>{spec.assets.length} 个资产</strong>
          <span>{spec.networks.length} 个网段</span>
        </div>
        <p>运行资产及其系统盘将删除。</p>
        <div className="dialog-actions">
          <Button variant="default" onClick={() => setDestroying(false)}>
            取消
          </Button>
          <Button
            color="red"
            onClick={() => {
              setDestroying(false);
              workbench.action.mutate({ action: "destroy" });
            }}
          >
            销毁环境
          </Button>
        </div>
      </Modal>
      {recoveryOpened && (
        <RecoveryDrawer
          id={id}
          projectId={environment.projectId}
          revision={environment.revision}
          busy={busy}
          canManage={canManage}
          canClone={
            canManage &&
            allowsProject(identity.data, "compose", environment.projectId)
          }
          canCapture={["running", "stopped", "suspended"].includes(status)}
          canCaptureMemory={
            !environment.spec.assets.some((asset) => asset.pciBinding) &&
            environment.spec.assets.some(
              (asset) =>
                templatesById.get(asset.templateId)?.kind === "vm" &&
                ["running", "suspended"].includes(
                  assetStates.get(asset.id) ?? "",
                ),
            )
          }
          onClose={() => setRecoveryOpened(false)}
        />
      )}
      <Menu
        opened={Boolean(context)}
        onClose={() => setContext(undefined)}
        position="bottom-start"
      >
        <Menu.Target>
          <span
            className="context-anchor"
            style={{ left: context?.x, top: context?.y }}
          />
        </Menu.Target>
        <Menu.Dropdown>
          {workbench.editing ? (
            <>
              <Menu.Item
                leftSection={<Pencil size={15} />}
                onClick={editObject}
              >
                编辑
              </Menu.Item>
              {asset && <Menu.Item onClick={duplicate}>复制资产</Menu.Item>}
              <Menu.Item
                color="red"
                leftSection={<Trash2 size={15} />}
                onClick={remove}
              >
                移除
              </Menu.Item>
            </>
          ) : (
            canCompose && (
              <Menu.Item
                leftSection={<Pencil size={15} />}
                disabled={blockEdit}
                onClick={beginEdit}
              >
                调整环境
              </Menu.Item>
            )
          )}
        </Menu.Dropdown>
      </Menu>
    </main>
  );
}
