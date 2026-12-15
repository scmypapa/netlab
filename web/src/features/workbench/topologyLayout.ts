import type { Edge, XYPosition } from "@xyflow/react";
import type { ELK, ElkNode } from "elkjs/lib/elk-api";
import type { TopologyNode } from "./topology";
import { canvasLabelWidth } from "../../foundation/canvasLabel";

export const topologyNodeSize = {
  asset: { width: 226, height: 72 },
  network: { width: 236, height: 84 },
  router: { width: 212, height: 72 },
};

export async function layoutTopology(
  nodes: TopologyNode[],
  edges: Edge[],
  engine: Pick<ELK, "layout">,
) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const fonts =
    typeof document !== "undefined"
      ? getComputedStyle(document.documentElement)
      : null;
  const ui = fonts?.getPropertyValue("--font-ui") || "sans-serif";
  const mono = fonts?.getPropertyValue("--font-mono") || "monospace";
  const addressFont = `450 14px ${mono}`;
  const dimensions = new Map(
    nodes.map((node) => {
      const base = topologyNodeSize[node.type!];
      const network = node.type === "network";
      const router = node.type === "router";
      const fontSize = network ? 17 : router ? 18 : 16;
      const label = canvasLabelWidth(
        node.data.label,
        `620 ${fontSize}px ${ui}`,
      );
      const address = canvasLabelWidth(node.data.secondary, addressFont);
      // Reserve the glyph, gaps and status icon before laying out the LAN.
      const inset = network ? 112 : router ? 142 : 124;
      return [
        node.id,
        {
          id: node.id,
          width: Math.max(
            base.width,
            label + inset,
            address + (network ? inset : 144),
          ),
          height: base.height,
        },
      ];
    }),
  );
  const memberships = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (
      byId.get(edge.source)?.type !== "network" ||
      byId.get(edge.target)?.type !== "asset"
    )
      continue;
    const networks = memberships.get(edge.target) ?? new Set<string>();
    networks.add(edge.source);
    memberships.set(edge.target, networks);
  }
  const groups = new Map<string, string[]>();
  const parents = new Map<string, string>();
  for (const [id, networks] of memberships) {
    if (networks.size !== 1) continue;
    const network = [...networks][0];
    parents.set(id, network);
    const children = groups.get(network) ?? [];
    children.push(id);
    groups.set(network, children);
  }
  // A single dual-homed boundary is easier to read between the two LANs.
  // This is a geometry rule, independent of names, addresses and input order.
  const pair = pairedNetworks(
    nodes,
    edges,
    groups,
    parents,
    dimensions,
    ui,
    addressFont,
  );
  if (pair) return pair;
  const local = new Map<string, XYPosition>();
  const blocks: { id: string; width: number; height: number }[] = [];
  for (const node of nodes) {
    if (parents.has(node.id)) continue;
    const children = (groups.get(node.id) ?? []).sort();
    let size = dimensions.get(node.id)!;
    if (children.length) {
      const columns = Math.ceil(Math.sqrt(children.length));
      const rows = Math.ceil(children.length / columns);
      const widths = Array.from({ length: columns }, (_, column) =>
        Math.max(
          ...children
            .filter((_, index) => index % columns === column)
            .map((id) => dimensions.get(id)!.width),
        ),
      );
      size = {
        id: node.id,
        width: Math.max(
          size.width,
          widths.reduce((sum, width) => sum + width, 0) +
            (columns - 1) * 24 +
            36,
        ),
        height: rows * topologyNodeSize.asset.height + (rows - 1) * 24 + 106,
      };
      children.forEach((id, index) =>
        local.set(id, {
          x:
            18 +
            widths
              .slice(0, index % columns)
              .reduce((sum, width) => sum + width + 24, 0),
          y:
            86 +
            Math.floor(index / columns) * (topologyNodeSize.asset.height + 24),
        }),
      );
    }
    dimensions.set(node.id, size);
    blocks.push({ ...size });
  }
  const roots = new Set(blocks.map((block) => block.id));
  const links = edges
    .filter((edge) => roots.has(edge.source) && roots.has(edge.target))
    .sort((a, b) => a.id.localeCompare(b.id));
  const adjacency = new Map(
    blocks.map((block) => [block.id, new Set<string>()]),
  );
  for (const edge of links) {
    adjacency.get(edge.source)!.add(edge.target);
    adjacency.get(edge.target)!.add(edge.source);
  }
  const unvisited = new Set(blocks.map((block) => block.id).sort());
  const depth = new Map<string, number>();
  while (unvisited.size) {
    const component = [unvisited.values().next().value!];
    unvisited.delete(component[0]);
    for (let i = 0; i < component.length; i++)
      for (const neighbor of [...adjacency.get(component[i])!].sort())
        if (unvisited.delete(neighbor)) component.push(neighbor);
    // Orient only the layout graph. Network links and routing stay unchanged.
    const root = [...component].sort(
      (a, b) =>
        adjacency.get(b)!.size - adjacency.get(a)!.size || a.localeCompare(b),
    )[0];
    depth.set(root, 0);
    const queue = [root];
    for (let i = 0; i < queue.length; i++)
      for (const neighbor of [...adjacency.get(queue[i])!].sort()) {
        if (depth.has(neighbor)) continue;
        depth.set(neighbor, depth.get(queue[i])! + 1);
        queue.push(neighbor);
      }
  }
  const graph = await engine.layout<ElkNode>({
    id: "topology",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.aspectRatio": "1.7",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.nodeNode": "44",
      "elk.spacing.componentComponent": "64",
      "elk.layered.spacing.nodeNodeBetweenLayers": "72",
      "elk.layered.wrapping.strategy": "MULTI_EDGE",
      "elk.padding": "[top=32,left=32,bottom=32,right=32]",
      "elk.randomSeed": "1",
    },
    children: blocks.sort((a, b) => a.id.localeCompare(b.id)),
    edges: links.map((edge) => {
      const forward =
        depth.get(edge.source)! < depth.get(edge.target)! ||
        (depth.get(edge.source) === depth.get(edge.target) &&
          edge.source < edge.target);
      return {
        id: edge.id,
        sources: [forward ? edge.source : edge.target],
        targets: [forward ? edge.target : edge.source],
      };
    }),
  });
  const positions = new Map(
    (graph.children ?? []).map((node) => [node.id, { x: node.x!, y: node.y! }]),
  );
  const sources = new Map(links.map((edge) => [edge.id, edge.source]));
  const paths = new Map(
    (graph.edges ?? []).map((edge) => {
      const points = edge.sections!.flatMap((section) => [
        section.startPoint,
        ...(section.bendPoints ?? []),
        section.endPoint,
      ]);
      return [
        edge.id,
        edge.sources[0] === sources.get(edge.id) ? points : points.reverse(),
      ];
    }),
  );
  for (const [id, parent] of parents) {
    const origin = positions.get(parent)!,
      point = local.get(id)!;
    positions.set(id, { x: origin.x + point.x, y: origin.y + point.y });
  }
  return { positions, dimensions, parents, paths, bridge: undefined };
}

export function absolutePositions(nodes: TopologyNode[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return Object.fromEntries(
    nodes.map((node) => {
      const parent = node.parentId ? byId.get(node.parentId) : undefined;
      return [
        node.id,
        {
          x: node.position.x + (parent?.position.x ?? 0),
          y: node.position.y + (parent?.position.y ?? 0),
        },
      ];
    }),
  );
}

function pairedNetworks(
  nodes: TopologyNode[],
  edges: Edge[],
  groups: Map<string, string[]>,
  parents: Map<string, string>,
  dimensions: Map<string, { id: string; width: number; height: number }>,
  ui: string,
  addressFont: string,
) {
  const networks = nodes.filter((n) => n.type === "network");
  const routers = nodes.filter((n) => n.type === "router");
  const shared = nodes.filter((n) => n.type === "asset" && !parents.has(n.id));
  if (networks.length !== 2 || routers.length > 1 || shared.length !== 1)
    return;
  const hub = shared[0],
    router = routers[0],
    ports = hub.data.interfaces;
  if (ports?.length !== 2 || new Set(ports.map((n) => n.networkId)).size !== 2)
    return;
  const first = ports.find((n) => n.primary)?.networkId ?? ports[0].networkId;
  networks.sort((a, b) =>
    a.id === first ? -1 : b.id === first ? 1 : a.id.localeCompare(b.id),
  );
  const links = networks.map((network) => ({
    hub: edges.filter((e) => e.target === hub.id && e.source === network.id),
    router: edges.filter(
      (e) => e.source === router?.id && e.target === network.id,
    ),
  }));
  if (
    links.some(
      (l) => l.hub.length !== 1 || l.router.length !== (router ? 1 : 0),
    )
  )
    return;
  const rows = Math.max(
    2,
    ...networks.map((n) => groups.get(n.id)?.length ?? 0),
  );
  if (rows > 6) return;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const positions = new Map<string, XYPosition>(),
    paths = new Map<string, XYPosition[]>();
  const lane = Math.max(
    330,
    ...networks.map((n) => dimensions.get(n.id)!.width),
    ...[...parents.keys()].map((id) => dimensions.get(id)!.width + 34),
  );
  const mid = Math.max(
    250,
    dimensions.get(hub.id)!.width,
    router ? dimensions.get(router.id)!.width : 0,
    canvasLabelWidth(hub.data.label, `620 20px ${ui}`) + 32,
    ...ports.map((n) => canvasLabelWidth(n.address, addressFont) + 116),
  );
  const gap = 57,
    top = router ? 141 : 0,
    height = 112 + rows * 96,
    cy = top + height / 2,
    cx = lane + gap + mid / 2;
  const put = (id: string, x: number, y: number, width: number, h: number) => {
    dimensions.set(id, { id, width, height: h });
    positions.set(id, { x, y });
  };
  put(hub.id, lane + gap, cy - 112, mid, 224);
  if (router) put(router.id, lane + gap, 0, mid, 76);
  networks.forEach((net, i) => {
    const x = i ? lane + 2 * gap + mid : 0,
      center = x + lane / 2;
    put(net.id, x, top, lane, height);
    const children = (groups.get(net.id) ?? []).slice().sort((a, b) => {
      const left = byId.get(a)!.data,
        right = byId.get(b)!.data;
      return (
        left.kind.localeCompare(right.kind) ||
        left.label.localeCompare(right.label) ||
        a.localeCompare(b)
      );
    });
    const y = top + 90 + Math.min(20, (rows - children.length) * 20);
    children.forEach((id, index) =>
      put(id, x + 17, y + index * 96, lane - 34, 80),
    );
    const from = i ? x : lane,
      to = i ? cx + mid / 2 : cx - mid / 2;
    paths.set(links[i].hub[0].id, [
      { x: from, y: cy },
      { x: to, y: cy },
    ]);
    if (router)
      paths.set(links[i].router[0].id, [
        { x: to, y: 38 },
        { x: center, y: 38 },
        { x: center, y: top },
      ]);
  });
  return { positions, dimensions, parents, paths, bridge: hub.id };
}
