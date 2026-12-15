import { ActionIcon, Menu, TextInput } from "@mantine/core";
import {
  ArrowRight,
  ArrowUpRight,
  ListFilter,
  PanelRightClose,
  Search,
  X,
} from "lucide-react";
import { useState, type CSSProperties } from "react";
import {
  clockTime,
  byteUnit,
  reading,
  dateTime,
} from "../../foundation/format";
import { riskLevel, riskLevels, type TrafficLink } from "./trafficModel";
import styles from "./TrafficRecords.module.css";

type Props = {
  alerts: TrafficLink[];
  links: TrafficLink[];
  current?: TrafficLink;
  preview?: TrafficLink;
  roles?: Record<string, string>;
  connections: boolean;
  onTab: (v: boolean) => void;
  level?: string;
  onLevel: (v?: string) => void;
  scope?: string;
  onClear: () => void;
  onHide: () => void;
  onSelect: (v: TrafficLink) => void;
  onPreview: (v?: TrafficLink) => void;
  more?: () => void;
  fetching: boolean;
};
export function Endpoints({ row }: { row: TrafficLink }) {
  return (
    <div className={styles.endpoints}>
      <div>
        <span>来源</span>
        <b>{row.sourceName}</b>
        <code>{row.sourceAddress}</code>
      </div>
      <div>
        <span>目标</span>
        <b>{row.targetName}</b>
        <code>{row.targetAddress}</code>
      </div>
    </div>
  );
}
export function TrafficRecords({
  alerts,
  links,
  current,
  preview,
  roles,
  connections,
  onTab,
  level,
  onLevel,
  scope,
  onClear,
  onHide,
  onSelect,
  onPreview,
  more,
  fetching,
}: Props) {
  const [query, setQuery] = useState<string>();
  const [limit, show] = useState(60);
  const needle = query?.trim().toLowerCase();
  const data = connections ? links : alerts;
  const rows = needle
    ? data.filter((r) =>
        [
          r.alert?.signature,
          r.sourceName,
          r.targetName,
          r.protocol,
          r.sourceAddress,
          r.targetAddress,
          roles?.[r.source],
          roles?.[r.target],
        ].some((s) => s?.toLowerCase().includes(needle)),
      )
    : data;
  return (
    <>
      <header className={styles.tabs}>
        <button aria-pressed={!connections} onClick={() => onTab(false)}>
          告警{" "}
          <span>
            {alerts.length}
            {more ? "+" : ""}
          </span>
        </button>
        <button aria-pressed={connections} onClick={() => onTab(true)}>
          连接 <span>{links.length}</span>
        </button>
        <div />
        <ActionIcon
          size="sm"
          variant="subtle"
          color="gray"
          aria-label="搜索记录"
          title="搜索记录"
          onClick={() => setQuery(query === undefined ? "" : undefined)}
        >
          <Search size={16} />
        </ActionIcon>
        <Menu withinPortal={false} position="bottom-end">
          <Menu.Target>
            <ActionIcon
              size="sm"
              variant={level ? "light" : "subtle"}
              color={level ? "blue" : "gray"}
              aria-label="风险筛选"
              title="风险筛选"
            >
              <ListFilter size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item onClick={() => onLevel()}>全部风险</Menu.Item>
            {riskLevels.map((r) => (
              <Menu.Item
                key={r.value}
                leftSection={
                  <i
                    className={styles.marker}
                    style={{ background: r.color }}
                  />
                }
                onClick={() => {
                  onTab(false);
                  onLevel(r.value);
                }}
              >
                {r.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <ActionIcon
          size="sm"
          variant="subtle"
          color="gray"
          aria-label="收起侧栏"
          title="收起侧栏"
          onClick={onHide}
        >
          <PanelRightClose size={16} />
        </ActionIcon>
      </header>
      {query !== undefined && (
        <TextInput
          mx="sm"
          mt="xs"
          autoFocus
          aria-label="搜索名称、地址、角色或协议"
          placeholder="名称、地址、角色或协议"
          value={query}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery(undefined);
          }}
          onChange={(e) => setQuery(e.target.value)}
          size="xs"
          rightSection={
            <ActionIcon
              aria-label="关闭搜索"
              variant="subtle"
              onClick={() => setQuery(undefined)}
            >
              <X size={14} />
            </ActionIcon>
          }
        />
      )}
      {scope && (
        <button className={styles.scope} onClick={onClear}>
          {scope}
          <X size={14} />
        </button>
      )}
      <div className={styles.feed}>
        {rows.slice(0, limit).map((row) => {
          const { alert, protocol, rate, value } = row;
          const unit = byteUnit(rate || value, !!rate);
          const risk = alert ? riskLevel(alert.severity) : undefined;
          const lead = alert && current?.key === row.key;
          return (
            <button
              key={row.key}
              className={styles.record}
              style={
                { "--tone": risk?.color ?? "var(--chart-1)" } as CSSProperties
              }
              data-preview={preview?.key === row.key}
              aria-current={lead ? "true" : undefined}
              title={
                alert
                  ? dateTime(row.lastSeen) + " · " + alert.signature
                  : undefined
              }
              onPointerEnter={() => onPreview(row)}
              onPointerLeave={() => onPreview()}
              onFocus={() => onPreview(row)}
              onBlur={() => onPreview()}
              onClick={() => onSelect(row)}
            >
              <div className={styles.line}>
                <i className={styles.marker} aria-label={risk?.label} />
                {alert ? (
                  <>
                    <time>{clockTime(row.lastSeen)}</time>
                    {lead ? (
                      <span>{protocol}</span>
                    ) : (
                      <strong>{alert.signature}</strong>
                    )}
                    <span>{alert.count} 次</span>
                  </>
                ) : (
                  <>
                    <strong>{protocol}</strong>
                    <span>
                      {reading(rate || value, unit.scale)} {unit.unit}
                    </span>
                  </>
                )}
              </div>
              {lead ? (
                <>
                  <div className={styles.title}>
                    {alert.signature}
                    <ArrowUpRight size={16} />
                  </div>
                  <Endpoints row={row} />
                </>
              ) : (
                <div className={styles.route}>
                  {row.sourceName}
                  <ArrowRight size={14} />
                  {row.targetName}
                </div>
              )}
            </button>
          );
        })}
        {!rows.length && (
          <div className={styles.empty}>
            {fetching ? "读取中…" : connections ? "没有匹配连接" : "暂无告警"}
          </div>
        )}
        {rows.length > limit ? (
          <button className={styles.more} onClick={() => show((n) => n + 60)}>
            显示更多
          </button>
        ) : (
          !connections &&
          more && (
            <button className={styles.more} onClick={more} disabled={fetching}>
              更早告警
            </button>
          )
        )}
      </div>
    </>
  );
}
