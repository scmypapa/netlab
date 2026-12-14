import { ActionIcon, Button, CopyButton } from "@mantine/core";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Crosshair,
  LoaderCircle,
  Network,
  Pencil,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { Asset, EnvironmentSpec, Schema } from "../../api/client";
import { portalColor } from "./addresses";
import { networkOptions } from "./networking";
import type { AddressEditor } from "./useAddressEdit";
import styles from "./NetworkInterfaces.module.css";

type Nic = Schema<"Interface">;
type Props = {
  asset: Asset;
  spec: EnvironmentSpec;
  editor: AddressEditor;
  onSelect: (id: string) => void;
  services: Schema<"ServiceEndpoint">[];
  onServices: () => void;
};

// On phones the inspector is taller than the viewport. Reveal only the
// decision, not the entire sheet. Leave the scene and the keyboard focus alone.
function useDecisionViewport<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const scope = ref.current;
    if (!scope) return;
    const viewport = window.visualViewport;
    const reveal = () => {
      const bounds = scope.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      if (bounds.top >= top + 12 && bounds.bottom <= top + height - 12) return;
      scope.scrollIntoView({
        block: bounds.height + 24 > height ? "start" : "nearest",
        inline: "nearest",
        behavior: "instant",
      });
    };
    const onResize = () => {
      if (scope.contains(document.activeElement)) reveal();
    };
    reveal();
    const observer = new ResizeObserver(onResize);
    observer.observe(scope);
    viewport?.addEventListener("resize", onResize);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("resize", onResize);
    };
  }, []);
  return ref;
}

function IPInput({
  editor,
  nic,
  index,
}: {
  editor: AddressEditor;
  nic: Nic;
  index: number;
}) {
  const form = useDecisionViewport<HTMLFormElement>();
  const draft = editor.current!;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!draft.auto) {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    }
  }, [draft.auto]);
  return (
    <form
      ref={form}
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        editor.confirm();
      }}
    >
      <div className={styles.field}>
        <code>{nic.address || "自动分配"}</code>
        <ArrowRight size={16} />
        {draft.auto ? (
          <strong>自动分配</strong>
        ) : (
          <div className={styles.input}>
            <input
              ref={input}
              aria-label={`修改 eth${index} IP`}
              aria-invalid={Boolean(editor.notice)}
              aria-describedby="ip-problem"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={draft.value}
              onChange={(e) => editor.change(e.currentTarget.value)}
            />
            {editor.reviewed ? (
              <Check size={15} />
            ) : editor.checking ? (
              <LoaderCircle className={styles.spinner} size={15} />
            ) : null}
          </div>
        )}
      </div>
      <div id="ip-problem" role="status" className={styles.notice}>
        {editor.notice}{" "}
        {editor.refreshPreview && (
          <button
            className={styles.link}
            type="button"
            onClick={editor.refreshPreview}
          >
            重新预览
          </button>
        )}
      </div>
      <div className={styles.commands}>
        <button
          type="button"
          className={styles.link}
          onClick={() => editor.change(draft.value, !draft.auto)}
        >
          {draft.auto ? "指定 IP" : "重新分配"}
        </button>
        <Button variant="subtle" color="gray" onClick={editor.cancel}>
          取消
        </Button>
        <Button
          ref={editor.onCloseConfirm}
          type="submit"
          disabled={!editor.reviewed}
        >
          应用
        </Button>
      </div>
    </form>
  );
}
function ConfirmAddress({
  asset,
  editor,
  spec,
}: Pick<Props, "asset" | "editor" | "spec">) {
  const nic = editor.port!,
    review = editor.reviewed;
  const stop = review?.changes.filter(
    (x) => x.kind === "asset" && x.requiresStop,
  ).length;
  const section = useDecisionViewport<HTMLElement>();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section ref={section} className={styles.confirm} aria-label="确认改 IP">
      <h3>
        {stop ? (
          <>
            <TriangleAlert size={19} />
            {stop} 台需停机
          </>
        ) : (
          "确认改 IP"
        )}
      </h3>
      <div className={styles.description}>
        <code>eth{asset.interfaces.indexOf(nic)}</code>
        {spec.networks.find((n) => n.id === nic.networkId)?.name}
      </div>
      <div className={styles.diff}>
        <code>{nic.address}</code>
        <ArrowRight size={16} />
        <code>
          {editor.current?.auto ? "自动分配" : editor.current?.value.trim()}
        </code>
      </div>
      <div>
        {review?.changes.map((item) => (
          <div className={styles.change} key={item.kind + ":" + item.id}>
            <strong>{item.name}</strong>
            <span>
              {item.kind === "asset" && item.id === asset.id
                ? "IP"
                : item.kind === "asset" &&
                    editor.dependents.some((peer) => peer.id === item.id)
                  ? "DNS"
                  : {
                      add: "新增",
                      replace: "替换",
                      update: "修改",
                      remove: "移除",
                    }[item.effect]}
            </span>
            {(item.dataEffect ||
              item.effect === "replace" ||
              item.effect === "remove") && (
              <p>
                {item.dataEffect ??
                  (item.effect === "replace" ? "将替换此资产" : "将移除此项")}
              </p>
            )}
          </div>
        ))}
      </div>
      {(editor.notice || editor.error) && (
        <p role="alert" className={styles.notice}>
          {editor.notice || editor.error?.message}
        </p>
      )}
      <div className={styles.confirmButtons}>
        <Button
          ref={back}
          variant="default"
          disabled={editor.applying}
          onClick={editor.cancel}
        >
          取消
        </Button>
        <Button
          disabled={!review}
          loading={editor.applying}
          onClick={editor.apply}
        >
          确认应用
        </Button>
      </div>
    </section>
  );
}

export function NetworkInterfaces({
  asset,
  spec,
  editor,
  onSelect,
  services,
  onServices,
}: Props) {
  const labels = networkOptions(spec);
  const primary =
    asset.interfaces.find((nic) => nic.primary) ?? asset.interfaces[0];
  const linked = spec.networks.filter((n) => n.dnsAssetId === asset.id);
  const open = editor.port?.id;
  const addressControls = editor.available && !editor.editing;
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const target = document.getElementById("nic-row-" + open),
      pane = root.current?.closest("aside");
    if (!target || !pane) return;
    const bounds = pane.getBoundingClientRect(),
      row = target.getBoundingClientRect();
    if (row.bottom > bounds.bottom - 18)
      pane.scrollTop += row.bottom - bounds.bottom + 18;
    if (row.top < bounds.top + 12) pane.scrollTop += row.top - bounds.top - 12;
  }, [open, editor.editing]);
  if (editor.confirming && editor.current && editor.port)
    return <ConfirmAddress {...{ asset, editor, spec }} />;
  return (
    <section ref={root} className={styles.interfaces} aria-label="网卡配置">
      <div className={styles.heading}>
        <h3>网络接口</h3>
        {!open && addressControls && primary && (
          <button
            id={"edit-primary-" + asset.id}
            className={styles.link}
            onClick={(e) => editor.begin(primary, e.currentTarget)}
          >
            <Pencil size={14} />改 IP
          </button>
        )}
      </div>
      {!asset.interfaces.length && <span>未连接网段</span>}
      {asset.interfaces.map((nic, i) => {
        const selected = open === nic.id,
          label = labels.find((n) => n.value === nic.networkId);
        return (
          <div
            key={nic.id}
            id={"nic-row-" + nic.id}
            data-nic-id={nic.id}
            data-active={selected}
            className={styles.row}
            style={
              {
                "--wire": portalColor(spec.networks, nic.networkId),
              } as CSSProperties
            }
          >
            <button
              type="button"
              id={"nic-head-" + nic.id}
              className={styles.head}
              disabled={editor.editing}
              aria-label={`eth${i} ${nic.primary ? "主网卡" : "副网卡"} ${label?.title ?? ""}`}
              aria-expanded={selected}
              onClick={(event) =>
                editor.choose(
                  { assetId: asset.id, interfaceId: nic.id },
                  event.currentTarget,
                )
              }
            >
              <span className={styles.dot} />
              <code>eth{i}</code>
              <span>{nic.primary ? "主网卡" : "副网卡"}</span>
              <strong>{label?.title}</strong>
              <ChevronDown size={14} />
            </button>
            {selected && editor.editing ? (
              <IPInput editor={editor} nic={nic} index={i} />
            ) : (
              <>
                <div className={styles.address}>
                  <button
                    disabled={editor.editing}
                    className={styles.code}
                    onClick={(event) =>
                      editor.choose(
                        { assetId: asset.id, interfaceId: nic.id },
                        event.currentTarget,
                      )
                    }
                  >
                    {nic.address || "自动分配"}
                  </button>
                  {nic.address && (
                    <CopyButton value={nic.address}>
                      {({ copied, copy }) => (
                        <ActionIcon
                          aria-label={copied ? "已复制" : "复制 " + nic.address}
                          variant="subtle"
                          color="gray"
                          onClick={copy}
                        >
                          {copied ? <Check size={16} /> : <Copy size={15} />}
                        </ActionIcon>
                      )}
                    </CopyButton>
                  )}
                </div>
                {selected && (
                  <div className={styles.expanded}>
                    <button
                      className={styles.cidr}
                      onClick={() => onSelect(nic.networkId)}
                      title={"查看 " + label?.title}
                    >
                      {spec.networks.find((n) => n.id === nic.networkId)?.cidr}
                    </button>
                    {addressControls && (
                      <button
                        id={"edit-nic-" + nic.id}
                        className={styles.link}
                        onClick={(event) =>
                          editor.begin(nic, event.currentTarget)
                        }
                      >
                        <Pencil size={14} />改 IP
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
      {editor.dependents.length > 0 ? (
        <div className={styles.dependents}>
          <strong>
            <Network size={16} />
            {
              spec.networks.find((n) => n.id === editor.port?.networkId)?.name
            }{" "}
            DNS
          </strong>
          {editor.dependents.map((item) => (
            <button
              key={item.id}
              aria-label={"定位 " + item.name}
              onPointerEnter={(e) => {
                if (e.pointerType !== "touch") editor.setRelated(item.id);
              }}
              onPointerLeave={(e) => {
                // A tap can emit a synthetic mouseleave after click. The
                // focused control still owns this highlight until blur.
                if (
                  e.pointerType !== "touch" &&
                  document.activeElement !== e.currentTarget
                )
                  editor.setRelated(undefined);
              }}
              onFocus={() => editor.setRelated(item.id)}
              onBlur={() => editor.setRelated(undefined)}
              onClick={(e) => {
                e.currentTarget.focus({ preventScroll: true });
                editor.setRelated(item.id);
              }}
            >
              {item.name}
              <Crosshair size={16} />
            </button>
          ))}
        </div>
      ) : (
        !editor.editing && (
          <>
            <details>
              <summary>
                地址来源
                <ChevronDown size={16} />
              </summary>
              <div className={styles.meta}>
                <span>环境配置</span>
                <span>{editor.applied ? "已应用" : "未应用"}</span>
              </div>
              {asset.interfaces.map((nic, i) => (
                <div className={styles.meta} key={nic.id}>
                  <code>eth{i}</code>
                  <code>{nic.mac || "—"}</code>
                </div>
              ))}
            </details>
            {(linked.length > 0 || services.length > 0) && (
              <details>
                <summary>
                  关联服务
                  <ChevronDown size={16} />
                </summary>
                {linked.map((n) => (
                  <button
                    key={n.id}
                    className={styles.meta}
                    onClick={() => onSelect(n.id)}
                  >
                    {n.name} DNS
                    <ArrowRight size={15} />
                  </button>
                ))}
                {services.map((s) => (
                  <button
                    key={s.id}
                    className={styles.meta}
                    onClick={onServices}
                  >
                    <code>
                      {s.protocol.toUpperCase()} / {s.targetPort}
                    </code>
                    <code>
                      {s.address}:{s.port}
                    </code>
                  </button>
                ))}
              </details>
            )}
          </>
        )
      )}
    </section>
  );
}
