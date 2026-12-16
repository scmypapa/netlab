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
  const obstacles: Obstacle[] = [];
  const spacing = Math.max(11.6, ...zones.map((z) => z.width + 7.5));
  const sites = orbits(zones.length, spacing);
  // Prefer adjacent sites for networks sharing a router.
  const placed = new Set<Zone>();
  for (const z of zones) {
    const linked = [...z.neighbors.keys()].filter((n) => placed.has(n));
    let best = 0,
      score = Infinity;
    for (let i = 0; i < sites.length && linked.length; i++) {
      const cost = linked.reduce((d, n) => d + Math.hypot(sites[i].x - n.x, sites[i].z - n.z), 0);
      if (cost < score) {
        best = i;
        score = cost;
      }
    }
    const [site] = sites.splice(best, 1);
    placed.add(z);
    z.x = site.x;
    z.z = site.z;
    z.cabinets.forEach((cab, j) => {
      cab.x = z.x + (j - (z.cabinets.length - 1) / 2) * 1.2;
      cab.z = z.z;
      for (const d of cab.devices) {
        d.x = cab.x;
        d.z = cab.z;
      }
    });
    obstacles.push({ x: z.x, z: z.z, rx: z.width / 2 + 0.62, rz: 1.47 });
  }
  const radius = Math.max(
    7,
    ...obstacles.map((b) => Math.hypot(Math.abs(b.x) + b.rx, Math.abs(b.z) + b.rz) + 1.45),
  );
  const route = aisles(obstacles, Math.ceil(radius) + 2);
  for (const c of channels) c.points = route(c.from, c.to);
  return { zones, devices, ports, channels, obstacles, radius };
}

type Obstacle = Position & { rx: number; rz: number };

// Stagger adjacent rings to leave unobstructed aisles between banks.
function orbits(count: number, pitch: number) {
  const sites: Position[] = [];
  const rings: number[] = [];
  for (let left = count; left > 0;) {
    const n = left <= 6 ? left : Math.round(Math.sqrt(left * Math.PI) * 2 - 3.75);
    rings.push(n);
    left -= n;
  }
  let outer = 0;
  for (const n of rings.reverse()) {
    const radius = Math.max(outer, n === 1 ? 0 : pitch / (2 * Math.sin(Math.PI / n)));
    const start =
      n === 2 ? Math.PI : n === 1 ? 0 : Math.PI / 2 + (n % 2 ? 0 : Math.PI / n) + (outer ? 0.18 : 0);
    for (let i = 0; i < n; i++) {
      const theta = start + (2 * Math.PI * i) / n;
      sites.push({ x: Math.round(radius * Math.cos(theta)), z: Math.round(radius * Math.sin(theta) * 0.92) });
    }
    outer = radius + pitch * 0.89;
  }
  return sites;
}

// Route once per physical run. Reuse the search grid and collapse straight runs
// into single segments shared by picking, the fibre and the traffic animation.
function aisles(obstacles: Obstacle[], r: number) {
  const size = 2 * r + 1;
  const key = (x: number, z: number) => (z + r) * size + x + r;
  const pos = (i: number) => new Vector3((i % size) - r, 0.133, Math.floor(i / size) - r);
  const cells = new Int32Array(size * size),
    queue = new Int32Array(cells.length);
  for (let i = 0; i < size; i++)
    cells[i] = cells[(size - 1) * size + i] = cells[i * size] = cells[i * size + size - 1] = -1;
  for (const o of obstacles)
    for (let x = Math.ceil(o.x - o.rx); x <= o.x + o.rx; x++)
      for (let z = Math.ceil(o.z - o.rz); z <= o.z + o.rz; z++) cells[key(x, z)] = -1;
  function port(a: Zone, b: Zone) {
    const gap = Math.abs(b.x - a.x) - (a.width + b.width) / 2;
    const direction = gap < 1.3 ? -Math.sign(a.x + b.x || 1) : Math.sign(b.x - a.x);
    const terminal = new Vector3(a.x + direction * (a.width / 2 + 0.38), 0.133, a.z + 0.99);
    const lane = key(a.x + direction * (Math.floor(a.width / 2 + 0.62) + 1), a.z + 1);
    return { terminal, lane };
  }
  return (a: Zone, b: Zone) => {
    const { terminal: first, lane: start } = port(a, b),
      { terminal: last, lane: end } = port(b, a);
    const dx = Math.sign(b.x - a.x) || 1,
      dz = (Math.sign(b.z - a.z) || 1) * size;
    const steps = Math.abs(a.x - b.x) > Math.abs(a.z - b.z) ? [dx, dz, -dz, -dx] : [dz, dx, -dx, -dz];
    queue[0] = start;
    cells[start] = start;
    let n = 1;
    for (let i = 0; i < n && !cells[end]; i++) {
      const p = queue[i];
      for (const step of steps) {
        const q = p + step;
        if (cells[q] === 0) {
          cells[q] = p;
          queue[n++] = q;
          if (q === end) break;
        }
      }
    }
    const path = [last, pos(end)];
    if (cells[end] > 0 && end !== start) {
      for (let p = cells[end], prev = end; p !== start; prev = p, p = cells[p])
        if (prev - p !== p - cells[p]) path.push(pos(p));
    }
    if (start !== end) path.push(pos(start));
    path.push(first);
    for (let i = 0; i < n; i++) cells[queue[i]] = 0;
    return path.reverse();
  };
}
