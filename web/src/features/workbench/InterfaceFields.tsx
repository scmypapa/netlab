import { SegmentedControl, TextInput } from "@mantine/core";
import { useState } from "react";
import type { Asset, EnvironmentSpec, Schema } from "../../api/client";
import { randomUUID } from "../../foundation/id";
import { checkAddress, sameAddress } from "./addresses";
import { networkOptions } from "./networking";
import styles from "./ObjectEditors.module.css";

type Port = Schema<"Interface">;
type Choice = { mode: "keep" | "auto" | "manual"; value: string };
const newPort = (networkId: string): Port => ({
  id: randomUUID(),
  networkId,
  primary: false,
  address: "",
  mac: "",
});
const initial = (port: Port): Choice => ({
  mode: port.address ? "keep" : "auto",
  value: port.address,
});

// Reordering network pills never reorders an existing guest's interfaces.
// Multiple interfaces on a network have distinct identities and independent values.
export function useAssetInterfaces(spec: EnvironmentSpec, asset?: Asset) {
  const [ports, setPorts] = useState<Port[]>(
    () =>
      asset?.interfaces ?? spec.networks.slice(0, 1).map((n) => newPort(n.id)),
  );
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const setNetworks = (ids: string[]) => {
    const kept = ports.filter((n) => ids.includes(n.networkId));
    for (const networkId of ids) {
      if (kept.some((n) => n.networkId === networkId)) continue;
      const original = asset?.interfaces.filter(
        (n) => n.networkId === networkId,
      );
      kept.push(...(original?.length ? original : [newPort(networkId)]));
    }
    setPorts(kept);
  };
  const hasPrimary = ports.some((n) => n.primary);
  const interfaces = ports.map((nic, i) => {
    const choice = choices[nic.id] ?? initial(nic);
    const value =
      choice.mode === "keep"
        ? nic.address
        : choice.mode === "manual"
          ? choice.value.trim()
          : "";
    return {
      ...nic,
      primary: nic.primary || (!hasPrimary && i === 0),
      address: sameAddress(nic.address, value) ? nic.address : value,
    };
  });
  const draft = asset
    ? {
        ...spec,
        assets: spec.assets.map((a) =>
          a.id === asset.id ? { ...a, interfaces } : a,
        ),
      }
    : spec;
  const errors = interfaces.map((nic) => {
    if (choices[nic.id]?.mode !== "manual") return;
    if (
      interfaces.some(
        (other) =>
          other.id !== nic.id &&
          other.networkId === nic.networkId &&
          other.address &&
          sameAddress(other.address, nic.address),
      )
    )
      return "该地址已分配给另一张网卡";
    return checkAddress(nic.address, draft, nic);
  });
  return {
    spec,
    ports,
    choices,
    errors,
    interfaces,
    setNetworks,
    networks: [...new Set(ports.map((n) => n.networkId))],
    change: (id: string, choice: Choice) =>
      setChoices((before) => ({ ...before, [id]: choice })),
  };
}

export function InterfaceFields({
  editor,
}: {
  editor: ReturnType<typeof useAssetInterfaces>;
}) {
  const labels = networkOptions(editor.spec);
  return (
    <>
      {editor.ports.map((nic, i) => {
        const network = labels.find((n) => n.value === nic.networkId);
        const choice = editor.choices[nic.id] ?? initial(nic);
        return (
          <fieldset key={nic.id} className={styles.nicField}>
            <legend>
              {network?.title} · eth{i}
            </legend>
            <SegmentedControl
              fullWidth
              aria-label={`eth${i} 地址分配`}
              value={choice.mode}
              data={[
                ...(nic.address ? [{ label: "保留当前", value: "keep" }] : []),
                { label: nic.address ? "重新分配" : "自动分配", value: "auto" },
                { label: "指定 IP", value: "manual" },
              ]}
              onChange={(mode) =>
                editor.change(nic.id, {
                  ...choice,
                  mode: mode as Choice["mode"],
                })
              }
            />
            {choice.mode === "keep" && <code>{nic.address}</code>}
            {choice.mode === "manual" && (
              <TextInput
                aria-label={`eth${i} IP 地址`}
                placeholder={network?.label}
                value={choice.value}
                autoComplete="off"
                onChange={(event) =>
                  editor.change(nic.id, {
                    mode: "manual",
                    value: event.currentTarget.value,
                  })
                }
                error={editor.errors[i]}
                required
              />
            )}
          </fieldset>
        );
      })}
    </>
  );
}
