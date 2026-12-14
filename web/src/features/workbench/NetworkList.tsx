import { LocateInDiagram } from "./LocateInDiagram";
import { useMemo } from "react";
import { Empty } from "../../foundation/Feedback";
import { ListPagination } from "../../foundation/ListPagination";
import { useLocalPage } from "../../foundation/useLocalPage";
import { Network, Router } from "lucide-react";
import type { Environment } from "../../api/client";
import styles from "./WorkbenchPage.module.css";

export function NetworkList({
  spec,
  query,
  selection,
  onSelect,
  onClear,
  onLocate,
}: {
  spec: Environment["spec"];
  query: string;
  selection?: string;
  onSelect: (id: string, trigger: HTMLButtonElement | null) => void;
  onClear: () => void;
  onLocate: (id: string) => void;
}) {
  const rows = useMemo(() => {
    const names = new Map(
      spec.networks.map((network) => [network.id, network.name]),
    );
    const connected = new Map<string, Map<string, string>>();
    for (const object of [...spec.assets, ...(spec.routers ?? [])]) {
      for (const iface of object.interfaces) {
        const items =
          connected.get(iface.networkId) ?? new Map<string, string>();
        items.set(object.id, object.name);
        connected.set(iface.networkId, items);
      }
    }
    return [
      ...spec.networks.map((network) => ({
        id: network.id,
        name: network.name,
        kind: network.external ? "外部网段" : "网段",
        address: network.cidr,
        connected: [
          ...Array.from(connected.get(network.id) ?? [], ([id, name]) => ({
            id,
            name,
          })),
          ...(network.devices ?? []).map(({ id, name }) => ({ id, name })),
        ],
        icon: Network,
      })),
      ...(spec.routers ?? []).map((router) => ({
        id: router.id,
        name: router.name,
        kind: "路由器",
        address: router.interfaces
          .map((iface) => iface.address)
          .filter(Boolean)
          .join("、"),
        connected: Array.from(
          new Set(router.interfaces.map((nic) => nic.networkId)),
        ).flatMap((id) => {
          const name = names.get(id);
          return name ? [{ id, name }] : [];
        }),
        icon: Router,
      })),
    ];
  }, [spec]);
  const needle = query.trim().toLocaleLowerCase();
  const filtered = useMemo(
    () =>
      needle
        ? rows.filter((row) =>
            `${row.name} ${row.address} ${row.connected.map((t) => t.name).join(" ")} ${row.kind}`
              .toLocaleLowerCase()
              .includes(needle),
          )
        : rows,
    [rows, needle],
  );
  const page = useLocalPage(filtered, query);
  return (
    <div className={styles.tableScroll}>
      <table
        className={styles.assetTable}
        data-connections
        aria-label="网段与路由器"
      >
        <thead>
          <tr>
            <th>名称</th>
            <th>类型</th>
            <th>地址</th>
            <th>连接对象</th>
          </tr>
        </thead>
        <tbody>
          {page.data.map((row) => (
            <tr
              key={row.id}
              aria-selected={selection === row.id}
              onClick={(e) =>
                onSelect(row.id, e.currentTarget.querySelector("button"))
              }
            >
              <td>
                <div className={styles.rowTitle}>
                  <button className={styles.assetName}>
                    <row.icon size={17} />
                    {row.name}
                  </button>
                  <LocateInDiagram
                    id={row.id}
                    name={row.name}
                    onLocate={onLocate}
                  />
                </div>
              </td>
              <td>{row.kind}</td>
              <td>{row.address || "—"}</td>
              <td>
                {row.connected.length ? (
                  <div className={styles.endpoints}>
                    {row.connected.map((target) => (
                      <button
                        key={target.id}
                        aria-label={"从" + row.name + "查看 " + target.name}
                        aria-pressed={selection === target.id}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelect(target.id, event.currentTarget);
                        }}
                      >
                        {target.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ListPagination list={page} />
      {!filtered.length && (
        <Empty
          icon={<Network size={30} />}
          title={query ? "没有匹配的网段或路由器" : "暂无网段或路由器"}
          clearFilters={query ? onClear : undefined}
        />
      )}
    </div>
  );
}
