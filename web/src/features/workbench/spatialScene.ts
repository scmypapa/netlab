import type { Edge } from "@xyflow/react";
import type { TopologyNode } from "./topology";
import { absolutePositions } from "./topologyLayout";
import { projection, type Camera } from "../../foundation/DeviceHousing";
import { housingSize } from "./AssetModels";
type Vec = [number, number, number];
type XY = { x: number; y: number };
type Body = { node: TopologyNode; at: Vec; side: number; dock?: Vec };
type Box = XY & { width: number; height: number };
// Sparse screen-space cells keep label placement local, even when a large
// environment contains hundreds of ports. Index each covered cell once.
function collisionMap() {
  const cells = new Map<string, Box[]>(),
    step = 180;
  function add(b: Box) {
    const xmin = Math.floor(b.x / step),
      xmax = Math.floor((b.x + b.width) / step);
    const ymin = Math.floor(b.y / step),
      ymax = Math.floor((b.y + b.height) / step);
    for (let x = xmin; x <= xmax; x++)
      for (let y = ymin; y <= ymax; y++) {
        const key = x + ":" + y,
          list = cells.get(key) ?? [];
        list.push(b);
        cells.set(key, list);
      }
  }
  function cost(a: Box) {
    let area = 0;
    const xmin = Math.floor(a.x / step),
      xmax = Math.floor((a.x + a.width) / step);
    const ymin = Math.floor(a.y / step),
      ymax = Math.floor((a.y + a.height) / step);
    for (let x = xmin; x <= xmax; x++)
      for (let y = ymin; y <= ymax; y++) {
        const boxes = cells.get(x + ":" + y);
        if (!boxes) continue;
        for (const b of boxes) {
          // Clip intersections to this cell so a crossing box counts once.
          const width =
            Math.min(a.x + a.width, b.x + b.width, (x + 1) * step) -
            Math.max(a.x, b.x, x * step);
          const height =
            Math.min(a.y + a.height, b.y + b.height, (y + 1) * step) -
            Math.max(a.y, b.y, y * step);
          if (width > 0 && height > 0) area += width * height;
        }
      }
    return area;
  }
  return { add, cost };
}
const floor = (x: number, y: number, z = 0): Vec => [
  (x + y) * Math.SQRT1_2,
  (y - x) * Math.SQRT1_2,
  z,
];
const offset = ([x, y, z]: Vec, a: number, b: number, h = 0): Vec => [
  x + a,
  y + b,
  z + h,
];

export function spatialLayout(nodes: TopologyNode[]) {
  const positions = absolutePositions(nodes);
  const roots = nodes.filter((n) => !n.parentId);
  const hub = roots.find((n) => n.data.bridge);
  const children = new Map<string, TopologyNode[]>();
  for (const node of nodes)
    if (node.parentId) {
      const members = children.get(node.parentId) ?? [];
      members.push(node);
      children.set(node.parentId, members);
    }
  const center = (n: TopologyNode) => ({
    x: positions[n.id].x + Number(n.style?.width ?? 200) / 2,
    y: positions[n.id].y + Number(n.style?.height ?? 76) / 2,
  });
  const columns = (n: TopologyNode) =>
    Math.ceil(Math.sqrt((children.get(n.id)?.length ?? 0) + 1));
  const size = (n: TopologyNode) =>
    n.type === "network"
      ? Math.max(218, columns(n) * 136 + 30)
      : n.type === "router"
        ? 132
        : 148;
  const side = Math.max(280, ...roots.map(size)),
    lanes = side * 0.74 + 80;
  // Keep a tall, single-rank fan-out readable in the landscape viewport.
  const centers = roots.map(center);
  const span = (axis: "x" | "y") => {
    const values = centers.map((p) => p[axis]);
    return Math.max(...values) - Math.min(...values);
  };
  const landscape = span("y") > 2 * Math.max(side, span("x"));
  const objects: Body[] = [];
  for (const n of roots) {
    const { x, y } = center(n);
    // The plane's dual-homed asset sits between its two network planes. For
    // arbitrary graphs we retain the automatically routed root positions.
    const at = hub
      ? n.type === "network"
        ? floor((x < center(hub).x ? -1 : 1) * lanes, 0)
        : floor(0, n.type === "router" ? -side * 0.98 - 88 : side * 0.57 + 46)
      : landscape
        ? floor(y * 1.4, x * 2.45)
        : floor(x * 1.4, y * 2.45);
    const tile: Body = { node: n, at, side: size(n) };
    objects.push(tile);
    if (n.type !== "network") continue;
    const members = children.get(n.id) ?? [];
    members.sort(
      (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
    );
    // The switch occupies the last slot on its LAN, without a second graph
    // node. Cable endpoints still use the perimeter of the whole LAN.
    const count = members.length + 1,
      c = columns(n);
    [...members, n].forEach((item, i) => {
      const row = Math.floor(i / c);
      const rowLength = Math.min(c, count - row * c);
      const local: Vec =
        count === 2
          ? i
            ? floor(52, 58)
            : floor(-52, -58)
          : count === 3
            ? [floor(-85, -41), floor(85, -41), floor(0, 77)][i]
            : [
                ((i % c) - (rowLength - 1) / 2) * 136,
                (row - (Math.ceil(count / c) - 1) / 2) * 136,
                0,
              ];
      const position = offset(at, local[0], local[1], 3);
      if (item === n) tile.dock = position;
      else objects.push({ node: item, at: position, side: 0 });
    });
  }
  return objects;
}

export function spatialScene(objects: Body[], edges: Edge[], camera: Camera) {
  const project = projection(camera);
  const tiles = objects
    .filter((b) => b.side)
    .map((b) => {
      const r = b.side / 2;
      const corners = [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r],
      ];
      const top = corners.map(([x, y]) => project(offset(b.at, x, y)));
      const base = corners.map(([x, y]) => project(offset(b.at, x, y, -11)));
      const vertical = top
        .map((point, i) => [
          point,
          top[(i + 1) % 4],
          base[(i + 1) % 4],
          base[i],
        ])
        .filter((face) => face[1].x < face[0].x);
      const lines = [];
      if (b.node.type === "network")
        for (let i = 1; i < 6; i++) {
          const pos = r * (i / 3 - 1);
          lines.push(
            [project(offset(b.at, -r, pos)), project(offset(b.at, r, pos))],
            [project(offset(b.at, pos, -r)), project(offset(b.at, pos, r))],
          );
        }
      return { ...b, top, base, vertical, lines, center: project(b.at) };
    })
    .sort((a, b) => a.center.depth - b.center.depth);
  const byId = new Map(objects.map((b) => [b.node.id, b]));
  const devices = objects
    .map((b) => ({
      ...b,
      point: project(b.dock ?? b.at),
      scale: b.node.data.bridge ? 1.7 : b.node.type === "router" ? 1.55 : 1.23,
    }))
    .sort((a, b) => a.point.depth - b.point.depth);
  const obstacles = collisionMap(),
    occupied: Box[] = [];
  const hold = (b: Box) => {
    occupied.push(b);
    obstacles.add(b);
  };
  const sizeOf = (node: TopologyNode) => housingSize[node.data.kind];
  const vertical = Math.sin((camera.pitch * Math.PI) / 180);
  for (const { point, scale, node } of devices) {
    const body = sizeOf(node);
    const radius =
      node.type === "router" ? body.w / 2 : Math.hypot(body.w, body.d) / 2;
    const up =
      (body.h * Math.cos((camera.pitch * Math.PI) / 180) +
        radius * vertical +
        2) *
      scale;
    const halfWidth = (radius + 1) * scale;
    hold({
      x: point.x - halfWidth,
      y: point.y - up,
      width: 2 * halfWidth,
      height: up + (radius * vertical + 1) * scale,
    });
  }
  const socket = (owner: Body, peer: Body) => {
    const dx = peer.at[0] - owner.at[0],
      dy = peer.at[1] - owner.at[1],
      r = owner.side / 2;
    const t = r / Math.max(1, Math.abs(dx), Math.abs(dy));
    const preferred = project(offset(owner.at, dx * t, dy * t, 1));
    const cost = (p: XY) =>
      obstacles.cost({ x: p.x - 8, y: p.y - 7, width: 16, height: 14 });
    if (!cost(preferred)) return preferred;
    // The exact ray can disappear under a server as the camera rotates.
    // Move a socket along its own tile perimeter, never to another tile.
    let best = preferred,
      score = Infinity;
    for (const sign of [-1, 1])
      for (let i = -5; i <= 5; i++) {
        const along = (i * r) / 5;
        for (const uv of [
          [r * sign, along],
          [along, r * sign],
        ]) {
          const p = project(offset(owner.at, uv[0], uv[1], 1));
          const scoreAtPoint =
            cost(p) * 400 + Math.hypot(p.x - preferred.x, p.y - preferred.y);
          if (scoreAtPoint < score) {
            score = scoreAtPoint;
            best = p;
          }
        }
      }
    return best;
  };
  const wires = edges.flatMap((edge) => {
    const a = byId.get(edge.source),
      b = byId.get(edge.target);
    if (!a || !b || edge.hidden) return [];
    return [{ edge, source: socket(a, b), target: socket(b, a) }];
  });
  // Place labels in screen space. Their positions do not depend on live state,
  // selection, or address edits, so inspecting a link never moves the camera.
  // Labels should not hide sockets or cross the link they explain.
  for (const { source: a, target: b } of wires) {
    for (let i = 0; i <= 10; i++) {
      obstacles.add({
        x: a.x + ((b.x - a.x) * i) / 10 - 5,
        y: a.y + ((b.y - a.y) * i) / 10 - 5,
        width: 10,
        height: 10,
      });
    }
  }
  const nodeLabelSize = (label: string) =>
    [...label].reduce((w, c) => w + (c.charCodeAt(0) > 127 ? 17 : 10), 0);
  const networkLabels = tiles
    .filter((b) => b.node.type === "network")
    .map((tile) => {
      const x = tile.center.x,
        y = Math.max(...tile.base.map((p) => p.y)) + 48;
      const width = Math.max(
        174,
        Math.min(
          300,
          Math.max(
            nodeLabelSize(tile.node.data.label),
            tile.node.data.secondary.length * 9,
          ),
        ),
      );
      hold({ x: x - width / 2, y: y - 16, width, height: 50 });
      return { node: tile.node, x, y, width };
    });
  const ordered = devices
    .filter(({ node }) => node.type !== "network")
    .sort((a, b) => Number(b.node.data.bridge) - Number(a.node.data.bridge));
  const labels = ordered.map(({ point, node, scale }) => {
    const width = Math.min(
        220,
        Math.max(
          116,
          [...node.data.label].reduce(
            (w, c) => w + (c.charCodeAt(0) > 127 ? 15 : 9),
            46,
          ),
        ),
      ),
      height = 36;
    const d = scale * 46,
      up = point.y - (node.type === "router" ? 51 : 68) * scale - height - 12,
      down = point.y + 28 * scale + 15;
    const x = point.x - width / 2,
      y = point.y - 20 * scale - height / 2;
    const candidates = [
      [x, up],
      [x - d, up],
      [x + d, up],
      [x + d * 0.66, up - 30],
      [x - d * 0.66, up - 30],
      [x - d - width / 2 - 12, y - 26],
      [x + d + width / 2 + 12, y - 26],
      [x, down],
      [x - 62, down],
      [x + 62, down],
      [x, up - 50],
      [x, up - 85],
      [x, down + 48],
      [x - d, up - 70],
      [x + d, up - 70],
    ];
    let best = { x, y, width, height },
      bestCost = Infinity;
    for (const [left, top] of candidates) {
      const candidate = { x: left, y: top, width, height };
      const cost = obstacles.cost(candidate);
      if (cost < bestCost) {
        best = candidate;
        bestCost = cost;
      }
      if (!cost) break;
    }
    hold({
      ...best,
      x: best.x - 4,
      y: best.y - 4,
      width: width + 8,
      height: height + 8,
    });
    return {
      node,
      box: best,
      point,
      anchor: project(
        offset(byId.get(node.id)!.at, 0, 0, sizeOf(node).h * scale),
      ),
    };
  });
  // Fixed bounds for a camera pose, never a function of selection.
  const extents = [
    ...occupied.flatMap((b) => [b, { x: b.x + b.width, y: b.y + b.height }]),
    ...tiles.flatMap((b) => b.base),
  ];
  const left = Math.min(...extents.map((p) => p.x)),
    right = Math.max(...extents.map((p) => p.x)),
    top = Math.min(...extents.map((p) => p.y)),
    bottom = Math.max(...extents.map((p) => p.y));
  const bounds = {
    x: left - 37,
    y: top - 38,
    width: right - left + 74,
    height: bottom - top + 82,
  };
  return { devices, tiles, labels, networkLabels, wires, bounds };
}
