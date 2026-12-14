import { test, expect } from "@playwright/test";
import {
  checkAddress,
  updateAddress,
  sameAddress,
  dnsDependents,
} from "../src/features/workbench/addresses";
import { orderSpec } from "./workbenchLab";

test("IPv4 网段、地址池、保留和同网占用；隔离网允许重叠", () => {
  const spec = orderSpec(),
    app = spec.assets[2],
    nic = app.interfaces[0],
    net = spec.networks[0];
  for (const a of [
    "10.42.10.255",
    "10.42.10.0",
    "10.42.10.1",
    "10.42.10.254",
    "10.42.10.11",
    "10.42.10.01",
    "10.42.10.42/24",
    "10.42.20.0",
    "10.42.10.256",
    "10.42.10.001",
  ])
    expect(checkAddress(a, spec, nic), a).toBeTruthy();
  expect(checkAddress("10.42.10.31", spec, nic)).toBeUndefined();
  expect(checkAddress("10.42.10.21", spec, nic)).toBeUndefined();
  spec.assets[5].interfaces[0].address = "10.42.10.31";
  expect(checkAddress("10.42.10.31", spec, nic)).toBeUndefined();
  net.external = { interface: "test" } as typeof net.external;
  net.allocationPool = "10.42.10.16/28";
  expect(checkAddress("10.42.10.17", spec, nic)).toBeUndefined();
  for (const value of ["10.42.10.16", "10.42.10.31", "10.42.10.32"])
    expect(checkAddress(value, spec, nic)).toBeTruthy();
});
test("IPv6 等价写法、非法地址、首地址和末地址", () => {
  const spec = orderSpec(),
    nic = spec.assets[2].interfaces[0],
    net = spec.networks[0];
  net.cidr = "2001:db8:1::/120";
  net.accessAddress = "2001:db8:1::fe";
  expect(sameAddress("2001:db8:1::ff", "2001:0DB8:1:0:0:0:0:00ff")).toBe(true);
  expect(checkAddress("2001:db8:1::ff", spec, nic)).toBeUndefined();
  for (const a of [
    "2001:db8:1::",
    "2001:db8:1::100",
    "2001:db8:1::FE",
    "2001:::db8:1::2",
    "::x",
    "2001:1:2:3:4:5:6:7:8::1",
  ])
    expect(checkAddress(a, spec, nic)).toBeTruthy();
});
test("按稳定 ID 原位保留字段，DNS 高亮需有实际预览", () => {
  const spec = orderSpec(),
    app = spec.assets[2],
    nic = app.interfaces[0],
    next = updateAddress(spec, app.id, nic.id, "10.42.10.31");
  expect(updateAddress(spec, app.id, nic.id, nic.address)).toBe(spec);
  expect(updateAddress(spec, app.id, "missing", "x")).toBe(spec);
  const expected = structuredClone(spec);
  expected.assets[2].interfaces[0].address = "10.42.10.31";
  expect(next).toEqual(expected);
  expect(next.assets[2].interfaces[1]).toBe(app.interfaces[1]);
  const changes = spec.assets.map((a) => ({
    kind: "asset" as const,
    effect: "update" as const,
    id: a.id,
    name: a.name,
  }));
  expect(dnsDependents(spec, app, nic, changes).map((a) => a.id)).toEqual([
    "web-01",
    "web-02",
  ]);
  expect(dnsDependents(spec, app, nic, [])).toEqual([]);
  expect(dnsDependents(spec, app, app.interfaces[1], changes)).toEqual([]);
});
