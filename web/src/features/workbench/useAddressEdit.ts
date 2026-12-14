import { hashKey, useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  type Asset,
  type Environment,
  type EnvironmentSpec,
  type Schema,
} from "../../api/client";
import { randomUUID } from "../../foundation/id";
import {
  checkAddress,
  dnsDependents,
  sameAddress,
  updateAddress,
} from "./addresses";

type Port = Schema<"Interface">;
type PortKey = { assetId: string; interfaceId: string };
type Edit = PortKey & {
  revision: number;
  original: EnvironmentSpec;
  value: string;
  auto: boolean;
  requestId: string;
};
type Review = {
  draft: Edit;
  spec: EnvironmentSpec;
  changes: Schema<"ChangeItem">[];
  impactId?: string;
};
export type AddressFocus = PortKey & {
  address?: string;
  dependents: string[];
  related?: string;
};
export type AddressEditor = ReturnType<typeof useAddressEdit>;

export function useAddressEdit({
  environment,
  asset,
  revision,
  enabled,
  active,
  refresh,
}: {
  environment?: Environment;
  asset?: Asset;
  revision?: number;
  enabled: boolean;
  active: boolean;
  refresh: () => void;
}) {
  const [port, setPort] = useState<PortKey>();
  const [pane, setPane] = useState<"overview" | "network">();
  const [draft, setDraft] = useState<Edit>();
  const [result, setResult] = useState<Review>();
  const [warning, setWarning] = useState<{ draft: Edit; message: string }>();
  const [confirming, setConfirming] = useState(false);
  const [related, setRelated] = useState<string>();
  const onExit = useRef<HTMLElement | null>(null);
  const closeOnCancel = useRef(false);
  const onClosePort = useRef<HTMLElement | SVGElement | null>(null);
  const onCloseConfirm = useRef<HTMLButtonElement>(null);
  const latest = useRef<Edit | undefined>(undefined);
  const applied = environment?.appliedSpec;
  const clean = useMemo(
    () =>
      !!applied &&
      !!environment &&
      (applied === environment.spec ||
        hashKey([applied]) === hashKey([environment.spec])),
    [applied, environment?.spec],
  );
  const available =
    enabled &&
    active &&
    clean &&
    !environment?.draft &&
    revision === environment?.revision;
  const currentPort =
    port?.assetId === asset?.id
      ? asset?.interfaces.find((n) => n.id === port?.interfaceId)
      : undefined;
  const current =
    draft &&
    asset?.id === draft.assetId &&
    draft.interfaceId === currentPort?.id
      ? draft
      : undefined;
  const editing = !!current;
  const value = current?.auto ? "" : (current?.value.trim() ?? "");
  const invalid =
    current && currentPort
      ? !available ||
        current.revision !== revision ||
        current.original !== applied
        ? "环境已更新或忙碌，请取消后重新核对"
        : !current.auto
          ? checkAddress(value, current.original, currentPort)
          : undefined
      : undefined;
  const dirty =
    currentPort &&
    current &&
    !invalid &&
    !sameAddress(currentPort.address, value);
  const reviewed = dirty && result?.draft === current ? result : undefined;
  const notice =
    invalid ||
    (current && warning?.draft === current ? warning.message : undefined);
  const dependents = useMemo(
    () =>
      reviewed && asset && currentPort
        ? dnsDependents(reviewed.spec, asset, currentPort, reviewed.changes)
        : [],
    [reviewed, asset, currentPort],
  );
  const focus = useMemo<AddressFocus | undefined>(
    () =>
      currentPort && asset
        ? {
            assetId: asset.id,
            interfaceId: currentPort.id,
            address: reviewed ? value : undefined,
            dependents: dependents.map((a) => a.id),
            related,
          }
        : undefined,
    [currentPort, asset, reviewed, value, dependents, related],
  );

  const apply = useMutation({
    mutationFn: async (review: Review) => {
      const snapshot = review.draft;
      if (
        !review.changes.length ||
        reviewed !== review ||
        !confirming ||
        !available ||
        latest.current !== snapshot
      )
        throw new Error("请先重新核对地址");
      return api.apply(environment!.id, {
        apply: true,
        expectedRevision: snapshot.revision,
        expectedImpactId: review.impactId,
        spec: review.spec,
        clientRequestId: snapshot.requestId,
      });
    },
    onSuccess: () => {
      clear();
      refresh();
    },
    onError: (error, review) => {
      if (error instanceof ApiError && error.status === 409) {
        setConfirming(false);
        setResult(undefined);
        setWarning({
          draft: review.draft,
          message: "影响范围已变化，请重新预览",
        });
        refresh();
      }
    },
  });

  function clear() {
    latest.current = undefined;
    setPane(undefined);
    setPort(undefined);
    setDraft(undefined);
    setResult(undefined);
    setWarning(undefined);
    setConfirming(false);
    setRelated(undefined);
    apply.reset();
  }
  function choose(
    key: PortKey,
    element: HTMLElement | SVGElement | null,
    fromGraph = false,
  ) {
    if (current || apply.isPending) return;
    const close =
      !fromGraph &&
      port?.assetId === key.assetId &&
      port?.interfaceId === key.interfaceId;
    onClosePort.current = element;
    setPane("network");
    setPort(close ? undefined : key);
  }
  function begin(nic: Port, element: HTMLElement) {
    if (!asset || !environment || !applied || !available || current) return;
    const key = { assetId: asset.id, interfaceId: nic.id };
    onExit.current = element;
    closeOnCancel.current = !currentPort;
    setPane("network");
    setPort(key);
    update({
      ...key,
      original: applied,
      revision: environment.revision,
      value: nic.address,
      auto: false,
      requestId: randomUUID(),
    });
  }
  function update(next: Edit) {
    latest.current = next;
    setConfirming(false);
    setWarning(undefined);
    setResult(undefined);
    setRelated(undefined);
    setDraft(next);
    apply.reset();
  }
  function cancel() {
    if (apply.isPending) return;
    if (confirming) {
      setConfirming(false);
      requestAnimationFrame(() =>
        onCloseConfirm.current?.focus({ preventScroll: true }),
      );
      return;
    }
    if (draft) {
      latest.current = undefined;
      setWarning(undefined);
      setDraft(undefined);
      setRelated(undefined);
      setResult(undefined);
      apply.reset();
      const trigger = onExit.current;
      if (closeOnCancel.current) setPort(undefined);
      requestAnimationFrame(() => {
        // An expanded row replaces the top-level edit control.
        const target = trigger?.isConnected
          ? trigger
          : document.getElementById(
              closeOnCancel.current
                ? "edit-primary-" + draft.assetId
                : "edit-nic-" + draft.interfaceId,
            );
        target?.focus({ preventScroll: true });
      });
      return;
    }
    if (port) {
      setPort(undefined);
      const trigger = onClosePort.current;
      requestAnimationFrame(() => {
        const target = trigger?.isConnected
          ? trigger
          : document.getElementById("nic-head-" + port.interfaceId);
        target?.focus({ preventScroll: true });
      });
    }
  }

  useEffect(() => {
    if (!current || !dirty || !environment?.id) return;
    const abort = new AbortController();
    const timer = window.setTimeout(async () => {
      const spec = updateAddress(
        current.original,
        current.assetId,
        current.interfaceId,
        value,
      );
      if (spec === current.original) return;
      try {
        const response = await api.preview(
          environment.id,
          { apply: false, expectedRevision: current.revision, spec },
          abort.signal,
        );
        if (abort.signal.aborted || latest.current !== current) return;
        if (response.revision !== current.revision)
          throw new Error("环境版本已变化，请取消后重新核对");
        if (!response.changes.length) throw new Error("地址没有变化");
        setResult({
          draft: current,
          spec,
          changes: response.changes,
          impactId: response.impactId,
        });
      } catch (error) {
        if (!abort.signal.aborted && latest.current === current)
          setWarning({
            draft: current,
            message:
              error instanceof Error ? error.message : "暂时无法核对地址",
          });
      }
    }, 260);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [current, dirty, environment?.id, value]);

  useEffect(() => {
    if (!active || (!port && !draft)) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector(
          '[role="dialog"]:not([aria-hidden="true"]),[role="menu"]',
        )
      )
        return;
      if (
        !draft &&
        !(event.target as HTMLElement | null)?.closest(
          '[aria-label="对象详情"], [aria-label="拓扑画布"]',
        )
      )
        return;
      event.preventDefault();
      cancel();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  });
  return {
    pane:
      pane ?? ((asset?.interfaces.length ?? 0) > 1 ? "network" : "overview"),
    setPane,
    choose,
    clear,
    port: currentPort,
    begin,
    cancel,
    applied: Boolean(applied),
    available,
    current,
    editing,
    notice,
    reviewed,
    dependents,
    focus,
    setRelated,
    change: (value: string, auto = false) => {
      if (current) update({ ...current, value, auto, requestId: randomUUID() });
    },
    refreshPreview:
      current && warning?.draft === current && !invalid
        ? () => update({ ...current, requestId: randomUUID() })
        : undefined,
    confirming,
    confirm: () => {
      if (reviewed) setConfirming(true);
    },
    onCloseConfirm,
    apply: () => {
      if (reviewed && !apply.isPending) apply.mutate(reviewed);
    },
    applying: apply.isPending,
    error: apply.error,
    checking: dirty && !reviewed && !notice,
  };
}
