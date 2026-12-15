import { expect, test } from "@playwright/test";
import type { EnvironmentSpec, Schema } from "../src/api/client";
import {
  buildTrafficLinks,
  trafficEndpoints,
  selectionNetwork,
} from "../src/features/workbench/trafficModel";
const spec: EnvironmentSpec = {
  networks: [
    {
      id: "a",
      name: "生产交换机",
      cidr: "10.0.0.0/24",
      devices: [
        {
          id: "device",
          name: "现场 PLC",
          address: "10.0.0.20",
          mac: "aa:bb:cc:dd:ee:20",
        },
      ],
    },
    { id: "b", name: "隔离交换机", cidr: "10.0.0.0/24" },
  ],
  routers: [
    {
      id: "router",
      name: "边界路由器",
      interfaces: [{ id: "ra", networkId: "a", address: "10.0.0.1" }],
    },
  ],
  assets: ["a", "b"].map((networkId, i) => ({
    id: `asset-${i}`,
    name: `业务主机${i}`,
    templateId: "t",
    resources: { cpu: 1, memoryMiB: 512, diskGiB: 2 },
    interfaces: [
      {
        id: `nic-${i}`,
        networkId,
        address: "10.0.0.2",
        mac: `02:00:00:00:00:0${i + 1}`,
        primary: true,
      },
    ],
  })),
};
const flow = (
  source: string,
  destination: string,
  more: Partial<Schema<"CaptureFlow">> = {},
): Schema<"CaptureFlow"> => ({
  source,
  destination,
  networkId: "a",
  protocol: "UDP",
  sourcePort: 1,
  destinationPort: 2,
  bytes: 100,
  packets: 1,
  bytesPerSecond: 10,
  firstSeen: "2026-10-27T00:00:00Z",
  lastSeen: "2026-10-27T00:00:01Z",
  ...more,
});

test("通信身份只来自环境，IP和MAC归到同一资产，重叠网段不串联", () => {
  const resolve = trafficEndpoints(spec);
  expect(resolve(flow("10.0.0.2", "10.0.0.1"), "source")?.id).toBe("asset-0");
  expect(
    resolve(flow("02:00:00:00:00:01", "ff:ff:ff:ff:ff:ff"), "source")?.id,
  ).toBe("asset-0");
  expect(
    resolve(flow("10.0.0.2", "10.0.0.1", { networkId: "b" }), "source")?.id,
  ).toBe("asset-1");
  expect(
    resolve(flow("10.0.0.2", "10.0.0.1", { networkId: undefined }), "source"),
  ).toBeUndefined();
  const links = buildTrafficLinks(resolve, [
    flow("10.0.0.2", "10.0.0.1"),
    flow("02:00:00:00:00:01", "ff:ff:ff:ff:ff:ff"),
    flow("10.0.0.2", "224.0.0.251"),
    flow("10.0.0.2", "8.8.8.8"),
    flow("10.0.0.2", "aa:bb:cc:dd:ee:20"),
    flow("192.0.2.3", "198.51.100.4", { networkId: undefined }),
    flow("10.0.0.2", "10.0.0.1", { bytes: 0, packets: 0, bytesPerSecond: 0 }),
  ]);
  const ids = new Set(["asset-0", "router", "a", "device"]);
  expect(links).toHaveLength(3);
  expect(
    links.every((link) => ids.has(link.source) && ids.has(link.target)),
  ).toBe(true);
  expect(links.find((link) => link.target === "a")?.value).toBe(300);
  expect(
    selectionNetwork(spec, { source: "asset-0", destination: "router" }),
  ).toBe("a");
});
