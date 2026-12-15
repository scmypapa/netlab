import type { Environment, Schema } from "../../api/client";
import { networkContains as contains } from "./networking";

export type TrafficSelection =
  { asset: string } | { source: string; destination: string };
export type TrafficLink = {
  source: string;
  target: string;
  sourceName: string;
  targetName: string;
  sourceNetworkId?: string;
  targetNetworkId?: string;
  value: number;
  rate?: number;
  severity?: number;
  alert?: Schema<"SecurityAlert">;
  sourceAddress?: string;
  targetAddress?: string;
  protocol?: string;
  networkId?: string;
  lastSeen: string;
  key: string;
};
export const riskLevels = [
  { value: "high", label: "高风险", color: "var(--negative)" },
  { value: "medium", label: "中风险", color: "var(--warning)" },
  { value: "low", label: "低风险", color: "var(--accent)" },
] as const;
export const riskLevel = (severity: number) =>
  riskLevels[severity === 1 ? 0 : severity === 2 ? 1 : 2];

type Spec = Environment["spec"];
type Conversation = Pick<
  Schema<"CaptureFlow">,
  | "source"
  | "destination"
  | "sourceAssetId"
  | "destinationAssetId"
  | "networkId"
>;
type Endpoint = {
  id: string;
  name: string;
  networkId?: string;
};
const plain = (s: string) => s.split("/")[0].toLowerCase();

// Index both scoped and unscoped addresses. Duplicate addresses without an
// identifying network must never select an arbitrary guest.
export function trafficEndpoints(spec: Spec) {
  const addresses = new Map<string, Endpoint | null>();
  const byAsset = new Map(spec.assets.map((a) => [a.id, a]));
  const networks = new Map(spec.networks.map((n) => [n.id, n]));
  function add(
    id: string,
    name: string,
    networkId: string,
    address: string,
    mac?: string,
  ) {
    const entry = { id, name, networkId };
    for (const raw of [address, mac]) {
      if (!raw) continue;
      const value = plain(raw);
      for (const key of [value, networkId + "/" + value])
        addresses.set(key, addresses.has(key) ? null : entry);
    }
  }
  for (const asset of spec.assets)
    for (const nic of asset.interfaces)
      add(asset.id, asset.name, nic.networkId, nic.address, nic.mac);
  for (const router of spec.routers ?? [])
    for (const nic of router.interfaces)
      add(router.id, router.name, nic.networkId, nic.address);
  for (const net of spec.networks)
    for (const device of net.devices ?? [])
      add(device.id, device.name, net.id, device.address, device.mac);
  const inferred = new Map<string, Spec["networks"][number] | undefined>();
  function known(item: Conversation, side: "source" | "destination") {
    const address = plain(item[side]);
    const id = item[`${side}AssetId`];
    const asset = id ? byAsset.get(id) : undefined;
    const match = addresses.get(
      (item.networkId ? item.networkId + "/" : "") + address,
    );
    if (!asset || match?.id === id) return match;
    const nic =
      asset.interfaces.find(
        (n) => plain(n.address) === address || plain(n.mac ?? "") === address,
      ) ??
      asset.interfaces.find((n) => n.networkId === item.networkId) ??
      (asset.interfaces.length === 1 ? asset.interfaces[0] : undefined);
    return {
      id: asset.id,
      name: asset.name,
      networkId: nic?.networkId,
    };
  }
  return (
    item: Conversation,
    side: "source" | "destination",
  ): Endpoint | undefined => {
    const endpoint = known(item, side);
    if (endpoint) return endpoint;
    const address = plain(item[side]);
    if (!item.networkId && addresses.get(address) === null) return;
    const networkId =
      item.networkId ||
      known(item, side === "source" ? "destination" : "source")?.networkId;
    if (!networkId && !inferred.has(address)) {
      const candidates = spec.networks.filter((n) => contains(n.cidr, address));
      inferred.set(
        address,
        candidates.length === 1 ? candidates[0] : undefined,
      );
    }
    const net = networkId ? networks.get(networkId) : inferred.get(address);
    if (!net) return;
    return (
      addresses.get(net.id + "/" + address) ?? {
        id: net.id,
        name: net.name,
        networkId: net.id,
      }
    );
  };
}
export function trafficLink(
  resolve: ReturnType<typeof trafficEndpoints>,
  item: Conversation & { protocol: string },
  lastSeen: string,
  alert?: Schema<"SecurityAlert">,
): TrafficLink | undefined {
  const from: Endpoint | undefined =
    resolve(item, "source") ??
    (alert
      ? {
          id: "",
          name: alert.sourceAssetName || "未定位来源",
        }
      : undefined);
  const to: Endpoint | undefined =
    resolve(item, "destination") ??
    (alert
      ? {
          id: "",
          name: alert.destinationAssetName || "未定位目标",
        }
      : undefined);
  if (!from || !to || (!alert && from.id === to.id)) return;
  const networkId =
    item.networkId ||
    (from.networkId === to.networkId ? from.networkId : undefined);
  return {
    source: from.id,
    target: to.id,
    sourceName: from.name,
    targetName: to.name,
    sourceNetworkId: from.networkId,
    targetNetworkId: to.networkId,
    networkId,
    sourceAddress: item.source,
    targetAddress: item.destination,
    protocol: item.protocol,
    key: alert
      ? "alert/" + alert.id
      : [
          from.id,
          to.id,
          from.networkId,
          to.networkId,
          networkId,
          item.protocol,
        ].join("/"),
    value: 0,
    lastSeen,
    alert,
    severity: alert?.severity,
  };
}
export function buildTrafficLinks(
  resolve: ReturnType<typeof trafficEndpoints>,
  flows: Schema<"CaptureFlow">[],
  packets?: Schema<"CapturePacket">[],
) {
  const grouped = new Map<string, TrafficLink>();
  for (const item of packets ?? flows) {
    const bytes = "length" in item ? item.length : item.bytes;
    if (bytes <= 0) continue;
    const link = trafficLink(
      resolve,
      item,
      "time" in item ? item.time : item.lastSeen,
    );
    if (!link) continue;
    const row = grouped.get(link.key) ?? link;
    row.value += bytes;
    if ("bytesPerSecond" in item)
      row.rate = (row.rate ?? 0) + item.bytesPerSecond;
    if (row !== link && Date.parse(row.lastSeen) < Date.parse(link.lastSeen))
      row.lastSeen = link.lastSeen;
    if (row.sourceAddress !== link.sourceAddress) row.sourceAddress = undefined;
    if (row.targetAddress !== link.targetAddress) row.targetAddress = undefined;
    grouped.set(link.key, row);
  }
  return [...grouped.values()].sort((a, b) => b.value - a.value);
}
export function addressFilter(address: string) {
  if (/^(?:[\da-f]{2}:){5}[\da-f]{2}$/i.test(address))
    return `eth.addr == ${address}`;
  return `${address.includes(":") ? "ipv6" : "ip"}.addr == ${address.split("/")[0]}`;
}
export function endpointFilter(spec: Spec, members: string[]) {
  const expressions = members.flatMap((member) => {
    const network = spec.networks.find((network) => network.id === member);
    if (network) {
      const interfaces = [
        ...spec.assets.flatMap((asset) => asset.interfaces),
        ...(spec.routers ?? []).flatMap((router) => router.interfaces),
        ...(network.devices ?? []).map((device) => ({
          ...device,
          networkId: network.id,
        })),
      ].filter((iface) => iface.networkId === network.id);
      const known = (side: "src" | "dst") => {
        const addresses = [
          ...new Set(
            interfaces
              .map((iface) => iface.address.split("/")[0])
              .filter(Boolean),
          ),
        ];
        const macs = [
          ...new Set(
            interfaces.flatMap((iface) =>
              "mac" in iface && iface.mac ? [iface.mac] : [],
            ),
          ),
        ];
        const ip = addresses.map(
          (address) =>
            `${address.includes(":") ? "ipv6" : "ip"}.${side} == ${address}`,
        );
        const ethernet = macs.map((mac) => `eth.${side} == ${mac}`);
        return (
          [
            ...ip,
            ...(ethernet.length
              ? [`(!ip && !ipv6 && (${ethernet.join(" || ")}))`]
              : []),
          ].join(" || ") || "frame.number < 0"
        );
      };
      return [`(!((${known("src")}) && (${known("dst")})))`];
    }
    const asset = spec.assets.find((asset) => asset.id === member);
    const router = spec.routers?.find((router) => router.id === member);
    const device = spec.networks
      .flatMap((network) => network.devices ?? [])
      .find((device) => device.id === member);
    return (
      asset?.interfaces ??
      router?.interfaces ??
      (device ? [device] : [])
    ).flatMap((iface) => [
      ...(iface.address ? [addressFilter(iface.address)] : []),
      ...("mac" in iface && iface.mac ? [`eth.addr == ${iface.mac}`] : []),
    ]);
  });
  return `(${[...new Set(expressions)].join(" || ")})`;
}
export function selectionFilter(
  spec: Spec,
  selection: TrafficSelection | undefined,
) {
  if (!selection) return "";
  const managed = (id: string) => spec.assets.some((asset) => asset.id === id);
  const network = (id: string) =>
    spec.networks.some((network) => network.id === id);
  return "asset" in selection
    ? managed(selection.asset) || network(selection.asset)
      ? ""
      : endpointFilter(spec, [selection.asset])
    : managed(selection.source)
      ? endpointFilter(spec, [selection.destination])
      : managed(selection.destination)
        ? endpointFilter(spec, [selection.source])
        : `(${endpointFilter(spec, [selection.source])} && ${endpointFilter(spec, [selection.destination])})`;
}
export function selectionAsset(
  spec: Spec,
  selection: TrafficSelection | undefined,
) {
  const ids = selection
    ? "asset" in selection
      ? [selection.asset]
      : [selection.source, selection.destination]
    : [];
  return ids.find((id) => spec.assets.some((asset) => asset.id === id));
}
export function selectionNetwork(
  spec: Spec,
  selection: TrafficSelection | undefined,
) {
  const ids = selection
    ? "asset" in selection
      ? [selection.asset]
      : [selection.source, selection.destination]
    : [];
  const network = ids.find((id) =>
    spec.networks.some((network) => network.id === id),
  );
  if (network) return network;
  const memberships = ids.map(
    (id) =>
      new Set(
        [
          ...(spec.assets.find((asset) => asset.id === id)?.interfaces ?? []),
          ...(spec.routers?.find((router) => router.id === id)?.interfaces ??
            []),
          ...spec.networks
            .filter((network) =>
              network.devices?.some((device) => device.id === id),
            )
            .map((network) => ({ networkId: network.id })),
        ].map((iface) => iface.networkId),
      ),
  );
  const unique = [...(memberships[0] ?? [])].filter((id) =>
    memberships.every((networks) => networks.has(id)),
  );
  return unique.length === 1 ? unique[0] : undefined;
}

export function packetAlerts(
  packet: Schema<"CapturePacket">,
  alerts: Schema<"SecurityAlert">[],
) {
  const timestamp = Date.parse(packet.time);
  return alerts.filter((alert) => {
    const forward =
      packet.source === alert.source &&
      packet.destination === alert.destination &&
      packet.sourcePort === alert.sourcePort &&
      packet.destinationPort === alert.destinationPort;
    const reverse =
      packet.source === alert.destination &&
      packet.destination === alert.source &&
      packet.sourcePort === alert.destinationPort &&
      packet.destinationPort === alert.sourcePort;
    return (
      (!packet.networkId ||
        !alert.networkId ||
        packet.networkId === alert.networkId) &&
      (forward || reverse) &&
      (packet.transportProtocol ?? packet.protocol)
        .toLowerCase()
        .replace(/icmpv[46]|ipv6-icmp/g, "icmp") ===
        alert.protocol.toLowerCase().replace(/icmpv[46]|ipv6-icmp/g, "icmp") &&
      timestamp >= Date.parse(alert.firstSeen) - 1000 &&
      timestamp <= Date.parse(alert.lastSeen) + 1000
    );
  });
}

export function alertFilter(alert: Schema<"SecurityAlert">) {
  const protocol = alert.protocol.toLowerCase(),
    portProtocol =
      protocol === "tcp" || protocol === "udp" ? protocol : undefined;
  return [
    addressFilter(alert.source),
    addressFilter(alert.destination),
    portProtocol
      ? `${portProtocol}.port == ${alert.sourcePort} && ${portProtocol}.port == ${alert.destinationPort}`
      : protocol === "icmpv4"
        ? "icmp"
        : protocol === "icmpv6"
          ? "icmpv6"
          : protocol,
  ].join(" && ");
}
