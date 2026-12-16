import { Vector3 } from "three";
import type { TrafficScene } from "../TrafficGraph";
import type { TopologyNode } from "../topology";

type Position = { x: number; z: number };
export type Zone = Position & {
  id: string;
  name: string;
  cidr: string;
  color: string;
  width: number;
  cabinets: Cabinet[];
  neighbors: Map<Zone, Channel>;
};
export type Cabinet = Position & { zone: Zone; devices: Device[] };
export type Device = Position & {
  id: string;
  name: string;
  type: TopologyNode["data"]["kind"];
  zone: Zone;
  u: number;
  units: number;
};
export type Port = { device: Device; network: Zone; id: string };
export type Channel = { from: Zone; to: Zone; points: Vector3[]; ports: Port[] };
export type Layout = ReturnType<typeof arrange>;
const colors = [
  "#19ddff",
  "#8485ff",
  "#ffb039",
  "#51dfbc",
  "#c7a1fa",
  "#ff987a",
  "#6bc9ff",
  "#dbc667",
  "#70d9bf",
  "#ef95bb",
  "#96a8fa",
];

// A state refresh and an inspector selection don't change the rack geometry.
export function structure({ nodes, edges }: TrafficScene) {
  return JSON.stringify([
    nodes.map(({ id, data: d }) => [
      id,
      d.kind,
      d.label,
      d.kind === "network" ? d.secondary : d.interfaces?.find((i) => i.primary)?.networkId,
    ]),
    edges.map(({ id, source, target }) => [id, source, target]),
  ]);
}

function createZone(id: string, name: string, cidr: string, color: string): Zone {
  return { id, name, cidr, color, width: 0, x: 0, z: 0, cabinets: [], neighbors: new Map() };
}

export function arrange({ nodes, edges }: TrafficScene) {
  const zones = nodes
    .filter((n) => n.type === "network")
    .map(({ id, data }, i) => createZone(id, data.label, data.secondary, colors[i % colors.length]));
  const nets = new Map(zones.map((z) => [z.id, z]));
  const local = createZone("", "未接入网段", "", "#97aabd");
  const devices = new Map<string, Device>();
  const ports = new Map<string, Port>();
  const channels: Channel[] = [];
  const groups = new Map<Zone, TopologyNode[]>();
  const attached = new Map<string, { network: Zone; id: string }[]>();
  for (const edge of edges) {
    const network = nets.get(edge.source) ?? nets.get(edge.target);
    if (!network) continue;
    const owner = network.id === edge.source ? edge.target : edge.source;
    if (!attached.has(owner)) attached.set(owner, []);
    attached.get(owner)!.push({ network, id: edge.id });
  }
  for (const node of nodes) {
    const primary = node.data.interfaces?.find((n) => n.primary)?.networkId;
    const z = nets.get(node.id) ?? nets.get(primary ?? "") ?? attached.get(node.id)?.[0].network ?? local;
    if (!groups.has(z)) groups.set(z, []);
    groups.get(z)!.push(node);
  }
  if (groups.has(local)) zones.push(local);
  for (const z of zones) {
    const items = groups.get(z)!;
    // A cabinet fits at most five named devices. Place the switch in its own network.
    const count = Math.max(Math.ceil(items.length / 5), Math.min(5, items.length));
    z.width = count * 1.2;
    z.cabinets = Array.from({ length: count }, () => ({ zone: z, x: 0, z: 0, devices: [] }));
    items.forEach(({ id, data }, i) => {
      const cab = z.cabinets[i % count];
      const units = data.kind === "network" || data.kind === "router" ? 2 : 4;
      const u =
        items.length > count
          ? 31 - cab.devices.length * 6
          : data.kind === "network"
            ? 35
            : data.kind === "router"
              ? 29
              : 20 + ((i * 7) % 11);
      const d: Device = { id, name: data.label, type: data.kind, zone: z, units, u, x: 0, z: 0 };
      devices.set(id, d);
      cab.devices.push(d);
      for (const connection of attached.get(id) ?? []) {
        const port = { ...connection, device: d };
        ports.set(port.id, port);
        const to = connection.network;
        if (to === z) continue;
        let channel = z.neighbors.get(to);
        if (!channel) {
          channel = { from: z, to, ports: [], points: [] };
          z.neighbors.set(to, channel);
          to.neighbors.set(z, channel);
          channels.push(channel);
        }
        channel.ports.push(port);
      }
    });
  }
  const pending = new Set(zones),
    order: Zone[] = [];
  for (const root of [...zones].sort((a, b) => b.neighbors.size - a.neighbors.size)) {
    if (!pending.delete(root)) continue;
    const queue = [root];
    for (const z of queue) {
      order.push(z);
      for (const n of z.neighbors.keys()) if (pending.delete(n)) queue.push(n);
    }
  }
  // Golden-angle sites keep the active banks dispersed. Snap only the service
  // lanes to a grid, leaving each bank free to sit off-centre in its block.
  const laneX = Math.max(6, ...zones.map((z) => z.width)) + 4.4;
  const laneZ = 7.6;
  const sites = zones.map((_, i) => {
    const angle = i * Math.PI * (3 - Math.sqrt(5)) + (zones.length > 4 ? 0.15 : 1.12);
    const radius = Math.sqrt(i + 0.35) * 1.16;
    const u = radius * Math.cos(angle),
      v = radius * Math.sin(angle);
    const x = Math.round(u),
      z = Math.round(v);
    return { x: x * laneX + (u - x) * 1.9, z: z * laneZ + (v - z) * 3.4 };
  });
  const placed = new Set<Zone>();
  for (const z of order) {
    const linked = [...z.neighbors.keys()].filter((n) => placed.has(n));
    const cost = (site: Position) => linked.reduce((d, n) => d + Math.hypot(site.x - n.x, site.z - n.z), 0);
    let best = 0;
    for (let i = 1; linked.length && i < sites.length; i++) if (cost(sites[i]) < cost(sites[best])) best = i;
    const [site] = sites.splice(best, 1);
    z.x = site.x;
    z.z = site.z;
    placed.add(z);
    z.cabinets.forEach((cab, j) => {
      cab.x = z.x + (j - (z.cabinets.length - 1) / 2) * 1.2;
      cab.z = z.z;
      for (const d of cab.devices) {
        d.x = cab.x;
        d.z = cab.z;
      }
    });
  }
  for (const channel of channels) channel.points = route(channel.from, channel.to, laneX, laneZ);
  const extent = {
    x0: Math.min(...zones.map((z) => z.x - z.width / 2 - 0.5)),
    x1: Math.max(...zones.map((z) => z.x + z.width / 2 + 0.5)),
    z0: Math.min(...zones.map((z) => z.z - 1.6)),
    z1: Math.max(...zones.map((z) => z.z + 1.7)),
  };
  const obstacles = zones.map(({ x, z, width }) => ({ x, z, rx: width / 2 + 0.66, rz: 1.44 }));
  return { zones, devices, ports, channels, extent, obstacles, laneX, laneZ };
}

// Only the two short feeds leave their block. All long runs use shared aisles.
function route(a: Zone, b: Zone, dx: number, dz: number) {
  const ax = Math.round(a.x / dx),
    bx = Math.round(b.x / dx);
  const az = Math.round(a.z / dz),
    bz = Math.round(b.z / dz);
  const dir = Math.sign(bx - ax) || 1;
  const other = ax === bx ? dir : -dir;
  const point = (x: number, z: number) => new Vector3(x, 0.132, z);
  const s = point(a.x + dir * (a.width / 2 + 0.38), a.z + 0.99);
  const t = point(b.x + other * (b.width / 2 + 0.38), b.z + 0.99);
  const left = (ax + dir * 0.5) * dx,
    right = (bx + other * 0.5) * dx;
  const aisle = (Math.floor((az + bz) / 2) + 0.5) * dz;
  const path = [s, point(left, s.z)];
  if (left !== right) path.push(point(left, aisle), point(right, aisle));
  path.push(point(right, t.z), t);
  return path;
}
