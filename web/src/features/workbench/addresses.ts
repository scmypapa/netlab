import type { Asset, EnvironmentSpec, Network, Schema } from "../../api/client";
import { addressBits, networkContains } from "./networking";
type Port = Schema<"Interface">;

export function sameAddress(a: string, b: string) {
  const key = addressBits(a);
  return a === b || Boolean(key && key === addressBits(b));
}

// Validation is advisory. The control plane owns allocation, permissions and
// final collision checks, including peers outside the viewer's visibility.
export function checkAddress(value: string, spec: EnvironmentSpec, nic: Port) {
  const address = value.trim(),
    bits = addressBits(address);
  const network = spec.networks.find((n) => n.id === nic.networkId);
  if (!network) return "网段不存在";
  if (!bits) return "请输入不含前缀长度的 IP 地址";
  const pool = (network.external && network.allocationPool) || network.cidr;
  const prefix = Number(pool.split("/")[1]);
  if (!networkContains(pool, address)) return "可用范围：" + pool;
  const host = bits.slice(prefix);
  if (!host.includes("1")) return "不能使用网段首地址";
  if (bits.length === 32 && prefix < 31 && !host.includes("0"))
    return "不能使用广播地址";
  const matches = (a?: string) => Boolean(a && addressBits(a) === bits);
  if (matches(network.gateway)) return "这是网关地址";
  if (matches(network.accessAddress)) return "这是平台管理地址";
  const attached = (p: { networkId: string; address: string }) =>
    p.networkId === nic.networkId && matches(p.address);
  const owner =
    spec.assets.find((a) =>
      a.interfaces.some((n) => n.id !== nic.id && attached(n)),
    ) ??
    spec.routers?.find((r) => r.interfaces.some(attached)) ??
    network.devices?.find((d) => matches(d.address));
  return owner ? owner.name + " 已使用该地址" : undefined;
}

export function updateAddress(
  spec: EnvironmentSpec,
  assetId: string,
  interfaceId: string,
  value: string,
) {
  const asset = spec.assets.find((item) => item.id === assetId);
  const nic = asset?.interfaces.find((item) => item.id === interfaceId);
  const address = value.trim();
  if (!asset || !nic || sameAddress(nic.address, address)) return spec;
  const updated = {
    ...asset,
    interfaces: asset.interfaces.map((item) =>
      item === nic ? { ...item, address } : item,
    ),
  };
  return {
    ...spec,
    assets: spec.assets.map((item) => (item === asset ? updated : item)),
  };
}

// Resolve uses the last DNS interface on the same logical network. Only mark
// dependencies the server actually reported; sibling networks can reuse IPs.
export function dnsDependents(
  spec: EnvironmentSpec,
  asset: Asset,
  nic: Port,
  changes: Schema<"ChangeItem">[],
) {
  const network = spec.networks.find((n) => n.id === nic.networkId);
  if (
    network?.dnsAssetId !== asset.id ||
    asset.interfaces.findLast((n) => n.networkId === nic.networkId)?.id !==
      nic.id
  )
    return [];
  const changed = new Set(
    changes
      .filter((item) => item.kind === "asset" && item.id !== asset.id)
      .map((item) => item.id),
  );
  return spec.assets.filter(
    (other) =>
      changed.has(other.id) &&
      other.interfaces.some((item) => item.networkId === network.id),
  );
}

export function portalColor(networks: Network[], id: string) {
  const i = networks.findIndex((n) => n.id === id);
  return i === 0
    ? "var(--port-a, var(--accent))"
    : i === 1
      ? "var(--port-b, var(--positive))"
      : `var(--chart-${(Math.max(i, 0) % 8) + 1})`;
}
