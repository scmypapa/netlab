import { ChevronDown, ChevronRight, ShieldAlert } from "lucide-react";
import { useMemo, useLayoutEffect, useEffect, useRef, useState } from "react";
import type { Schema } from "../../api/client";
import { dateTime } from "../../foundation/format";
import styles from "./PacketWorkspace.module.css";
import { riskLevel, packetAlerts, type TrafficLink } from "./trafficModel";

export type Field = Schema<"PacketField">;
type Packet = Schema<"CapturePacket">;
const time = (value: string) => {
  const date = new Date(value);
  return (
    date.toLocaleTimeString("zh-CN", { hour12: false }) +
    "." +
    String(date.getMilliseconds()).padStart(3, "0")
  );
};
const socket = (address: string, port: number) =>
  port
    ? `${address.includes(":") ? `[${address}]` : address}:${port}`
    : address;

function socketKey({
  source,
  destination,
  sourcePort,
  destinationPort,
}: Packet | Schema<"SecurityAlert">) {
  return [source + "/" + sourcePort, destination + "/" + destinationPort]
    .sort()
    .join("|");
}
function indexAlerts(alerts: Schema<"SecurityAlert">[]) {
  const grouped = new Map<string, Schema<"SecurityAlert">[]>();
  for (const alert of alerts) {
    const k = socketKey(alert);
    const group = grouped.get(k) ?? [];
    group.push(alert);
    grouped.set(k, group);
  }
  return grouped;
}
export function PacketList({
  packets,
  selectedId,
  onSelect,
  onOpen,
  alerts,
  loading,
  onOlder,
  fetching,
  live,
  connection,
}: {
  packets: Packet[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onOpen?: (id: string) => void;
  alerts: Schema<"SecurityAlert">[];
  loading: boolean;
  onOlder?: () => void;
  fetching: boolean;
  live: boolean;
  connection?: TrafficLink;
}) {
  const host = useRef<HTMLDivElement>(null);
  const relatedByPacket = useMemo(() => indexAlerts(alerts), [alerts]);
  const following = useRef(true);
  useLayoutEffect(() => {
    if (live) following.current = true;
  }, [live]);
  useLayoutEffect(() => {
    const list = host.current!;
    if (selectedId)
      list
        .querySelector("tr[aria-selected=true]")
        ?.scrollIntoView({ block: "nearest" });
    else if (live && following.current) list.scrollTop = list.scrollHeight;
  }, [packets, live, selectedId]);
  return (
    <div
      className={styles.list}
      data-compact={!!connection}
      ref={host}
      onScroll={(e) => {
        const el = e.currentTarget;
        following.current =
          el.scrollHeight - el.scrollTop - el.clientHeight < 20;
      }}
    >
      {onOlder && (
        <button className={styles.older} onClick={onOlder} disabled={fetching}>
          {fetching ? "读取中…" : "更早报文"}
        </button>
      )}
      <table
        aria-label="报文列表"
        role="grid"
        onKeyDown={(event) => {
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key))
            return;
          event.preventDefault();
          const current = packets.findIndex(
            (packet) => packet.id === selectedId,
          );
          const index =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? packets.length - 1
                : Math.max(
                    0,
                    Math.min(
                      packets.length - 1,
                      current + (event.key === "ArrowDown" ? 1 : -1),
                    ),
                  );
          if (packets[index]) {
            onSelect(packets[index].id!);
            host.current
              ?.querySelector<HTMLTableRowElement>(
                `tbody tr:nth-child(${index + 1})`,
              )
              ?.focus();
          }
        }}
      >
        <thead>
          <tr>
            <th>No.</th>
            <th>时间</th>
            <th>来源</th>
            <th>目标</th>
            <th>协议</th>
            <th>长度</th>
            <th>摘要</th>
            <th aria-label="关联风险">
              <ShieldAlert size={13} />
            </th>
          </tr>
        </thead>
        <tbody>
          {packets.map((packet, index) => {
            const related = packetAlerts(
                packet,
                relatedByPacket.get(socketKey(packet)) ?? [],
              ).sort((a, b) => a.severity - b.severity),
              risk = related[0] && riskLevel(related[0].severity);
            return (
              <tr
                key={packet.id}
                title={connection ? packet.summary : undefined}
                aria-selected={selectedId === packet.id}
                data-risk={risk?.value}
                data-protocol={packet.protocol.toLowerCase()}
                tabIndex={
                  selectedId === packet.id || (!selectedId && index === 0)
                    ? 0
                    : -1
                }
                onClick={() => {
                  (onOpen ?? onSelect)(packet.id!);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    (onOpen ?? onSelect)(packet.id!);
                  }
                }}
              >
                <td>
                  <button
                    tabIndex={-1}
                    aria-label={`查看第 ${packet.number} 帧`}
                  >
                    {packet.number}
                  </button>
                </td>
                <td>
                  {time(packet.time)}
                  {connection && (
                    <span
                      className={styles.direction}
                      title={packet.source + " → " + packet.destination}
                    >
                      {packet.source === connection.sourceAddress
                        ? "↗"
                        : packet.source === connection.targetAddress
                          ? "↙"
                          : ""}
                    </span>
                  )}
                </td>
                <td title={packet.source}>
                  {socket(packet.source, packet.sourcePort)}
                </td>
                <td title={packet.destination}>
                  {socket(packet.destination, packet.destinationPort)}
                </td>
                <td>
                  <span className={styles.protocolTag}>{packet.protocol}</span>
                </td>
                <td>{packet.length}</td>
                <td title={packet.summary}>{packet.summary}</td>
                <td>
                  {risk && (
                    <span
                      className={styles.risk}
                      style={{ color: risk.color }}
                      title={related.map((alert) => alert.signature).join("\n")}
                      aria-label={`关联${risk.label}`}
                    >
                      <ShieldAlert size={13} />
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!packets.length && (
        <div className={styles.empty}>
          {loading ? "读取报文…" : "没有匹配报文"}
        </div>
      )}
    </div>
  );
}

const covers = (field: Field, offset: number) =>
  field.length > 0 &&
  offset >= field.offset &&
  offset < field.offset + field.length;
export function fieldAt(fields: Field[], offset: number): Field | undefined {
  let found: Field | undefined;
  for (const field of fields) {
    const candidate =
      fieldAt(field.children, offset) ??
      (covers(field, offset) ? field : undefined);
    if (candidate && (!found || candidate.length < found.length))
      found = candidate;
  }
  return found;
}
function ProtocolField({
  field,
  selected,
  onSelect,
  top = false,
}: {
  field: Field;
  selected?: Field;
  onSelect: (field: Field) => void;
  top?: boolean;
}) {
  const [open, setOpen] = useState(top);
  const button = useRef<HTMLButtonElement>(null);
  const active = selected === field;
  useEffect(() => {
    if (selected && selected !== field && covers(field, selected.offset))
      setOpen(true);
  }, [selected, field]);
  useEffect(() => {
    if (active) button.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <div className={styles.fieldGroup}>
      <button
        ref={button}
        className={styles.field}
        aria-expanded={field.children.length ? open : undefined}
        data-selected={active}
        title={field.name}
        onClick={() => {
          onSelect(field);
          if (field.children.length) setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") {
            event.preventDefault();
            setOpen(true);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            setOpen(false);
          }
        }}
      >
        {field.children.length ? (
          open ? (
            <ChevronDown size={12} />
          ) : (
            <ChevronRight size={12} />
          )
        ) : (
          <span className={styles.spacer} />
        )}
        <span>{field.label}</span>
      </button>
      {open && field.children.length > 0 && (
        <div className={styles.children}>
          {field.children.map((child, index) => (
            <ProtocolField
              key={child.name + index}
              field={child}
              selected={selected}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}
export function PacketProtocols({
  detail,
  field,
  onSelect,
  alerts,
  loading,
  alert,
}: {
  detail?: Schema<"CapturePacketDetail">;
  field?: Field;
  onSelect: (field: Field) => void;
  alerts: Schema<"SecurityAlert">[];
  loading: boolean;
  alert?: Schema<"SecurityAlert">;
}) {
  const related = detail ? packetAlerts(detail.packet, alerts) : [];
  if (alert && !related.some((item) => item.id === alert.id))
    related.unshift(alert);
  return (
    <div className={styles.protocols} aria-label="报文协议层">
      {!detail && (
        <div className={styles.empty}>{loading ? "解析报文…" : "选择报文"}</div>
      )}
      {related.map((alert) => (
        <details key={alert.id} className={styles.alert}>
          <summary style={{ color: riskLevel(alert.severity).color }}>
            <ShieldAlert size={13} /> {alert.signature}
          </summary>
          <div>{alert.category}</div>
          <div>
            {alert.source}:{alert.sourcePort} → {alert.destination}:
            {alert.destinationPort} · {alert.protocol}
          </div>
          <div>
            {dateTime(alert.firstSeen)} – {dateTime(alert.lastSeen)} ·{" "}
            {alert.count} 次
          </div>
          <div>
            规则 {alert.generatorId}:{alert.signatureId}:{alert.revision}
          </div>
        </details>
      ))}
      {detail?.layers.map((layer, index) => (
        <ProtocolField
          key={layer.name + index}
          field={layer}
          selected={field}
          onSelect={onSelect}
          top
        />
      ))}
    </div>
  );
}

export function PacketBytes({
  detail,
  field,
  onSelect,
}: {
  detail?: Schema<"CapturePacketDetail">;
  field?: Field;
  onSelect: (field: Field) => void;
}) {
  const bytes = useMemo(() => detail?.hex.match(/.{2}/g) ?? [], [detail?.hex]);
  const host = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(0);
  const rows = Math.ceil(bytes.length / 16);
  const height = 25;
  // Both representations use the same row window, including jumbo frames.
  const first = Math.max(0, start - 12),
    end = Math.min(rows, start + 56);
  useLayoutEffect(() => {
    if (!field || !host.current) return;
    const box = host.current,
      y = Math.floor(field.offset / 16) * height;
    if (y < box.scrollTop || y + height + 20 > box.scrollTop + box.clientHeight)
      box.scrollTop = Math.max(0, y - box.clientHeight / 3);
  }, [field]);
  const selected = (index: number) => Boolean(field && covers(field, index));
  const choose = (index: number) => {
    const found = fieldAt(detail?.layers ?? [], index);
    if (found) onSelect(found);
  };
  return (
    <div
      className={styles.hex}
      ref={host}
      onScroll={(e) => setStart(Math.floor(e.currentTarget.scrollTop / height))}
      aria-label="报文字节"
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
          "button[data-offset]",
        );
        if (!button) return;
        event.preventDefault();
        const next =
          Number(button.dataset.offset) + (event.key === "ArrowRight" ? 1 : -1);
        if (next >= 0 && next < bytes.length) {
          choose(next);
          event.currentTarget
            .querySelector<HTMLButtonElement>(`[data-offset="${next}"]`)
            ?.focus();
        }
      }}
    >
      <div
        style={{
          height: rows * height,
          paddingTop: first * height,
          boxSizing: "border-box",
        }}
      >
        {Array.from({ length: end - first }, (_, i) => i + first).map((row) => (
          <div className={styles.hexRow} key={row}>
            <span className={styles.offset}>
              {(row * 16).toString(16).padStart(4, "0")}
            </span>
            <code>
              {bytes.slice(row * 16, row * 16 + 16).map((byte, column) => (
                <button
                  key={column}
                  data-offset={row * 16 + column}
                  tabIndex={
                    field
                      ? field.offset === row * 16 + column
                        ? 0
                        : -1
                      : row === 0 && column === 0
                        ? 0
                        : -1
                  }
                  data-selected={selected(row * 16 + column)}
                  aria-label={`字节 ${row * 16 + column}，${byte}`}
                  onClick={() => choose(row * 16 + column)}
                >
                  {byte}
                </button>
              ))}
            </code>
            <code className={styles.ascii}>
              {bytes.slice(row * 16, row * 16 + 16).map((byte, column) => {
                const value = parseInt(byte, 16);
                return (
                  <button
                    key={column}
                    tabIndex={-1}
                    data-selected={selected(row * 16 + column)}
                    aria-label={`ASCII ${row * 16 + column}`}
                    onClick={() => choose(row * 16 + column)}
                  >
                    {value >= 32 && value < 127
                      ? String.fromCharCode(value)
                      : "."}
                  </button>
                );
              })}
            </code>
          </div>
        ))}
      </div>
    </div>
  );
}
