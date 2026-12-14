import { useState, useEffect, useRef } from "react";
import { ActionIcon } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Activity } from "lucide-react";
import { api, type Asset, type Network, type Schema } from "../../api/client";
import { Empty, ErrorMessage, Loading } from "../../foundation/Feedback";
import { MetricChart } from "../../foundation/MetricChart";
import { byteUnit, reading } from "../../foundation/format";
import { latestMetric } from "../../foundation/metrics";
import { useMetricWindow } from "../../foundation/useMetricWindow";
import { MetricToolbar } from "./MetricToolbar";
import styles from "./ObservationWorkspace.module.css";

type Metric = Schema<"MetricSeries">["metric"];
const plots = [
  { title: "CPU", unit: "核", measures: ["cpu"], scale: 1 },
  { title: "内存", unit: "GiB", measures: ["memory"], scale: 2 ** 30 },
  {
    title: "网络",
    unit: "MiB/s",
    measures: ["receive", "transmit"],
    scale: 2 ** 20,
  },
  {
    title: "磁盘",
    unit: "MiB/s",
    measures: ["disk_read", "disk_write"],
    scale: 2 ** 20,
  },
] satisfies {
  title: string;
  unit: string;
  measures: Metric[];
  scale: number;
}[];

export default function ObservationWorkspace({
  environmentId,
  asset,
  networks,
  onClose,
  backLabel = "返回拓扑",
}: {
  environmentId: string;
  asset: Asset;
  networks: Network[];
  onClose: () => void;
  backLabel?: string;
}) {
  const period = useMetricWindow();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus({ preventScroll: true });
  }, []);
  const [pickedInterface, setPickedInterface] = useState<string>();
  const { range, live } = period;
  const query = useQuery({
    queryKey: ["metrics", environmentId, asset.id, range],
    queryFn: ({ signal }) =>
      api.metrics(environmentId, asset.id, Number(range), signal),
    refetchInterval: live ? 10_000 : false,
    refetchOnWindowFocus: live,
  });
  const snapshot = useQuery({
    queryKey: ["metrics", environmentId, asset.id, "60"],
    queryFn: ({ signal }) => api.metrics(environmentId, asset.id, 60, signal),
    refetchInterval: live ? 10_000 : false,
    refetchOnWindowFocus: live,
  });
  const current = snapshot.isError ? undefined : snapshot.data;
  const interfaces = new Map(
    asset.interfaces.map((iface, index) => [
      iface.id,
      (networks.find((network) => network.id === iface.networkId)?.name ??
        "网卡") +
        " · 网卡" +
        (index + 1),
    ]),
  );
  const history = query.data;
  // Identity comes from the immutable interface id, never row order or IP.
  // An aggregate series must not be presented as a reading for one port.
  const available = new Set(
    history?.series
      .filter(
        (s) =>
          s.interfaceId &&
          (s.metric === "receive" || s.metric === "transmit") &&
          s.points.length,
      )
      .map((s) => s.interfaceId),
  );
  const activeInterface =
    pickedInterface &&
    interfaces.has(pickedInterface) &&
    available.has(pickedInterface)
      ? pickedInterface
      : undefined;
  const networkPlot = plots[2];
  const ordered = [
    networkPlot,
    ...plots.filter((plot) => plot !== networkPlot),
  ];

  return (
    <div
      className={styles.workspace}
      role="region"
      aria-label="资源观察"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          if (activeInterface) setPickedInterface(undefined);
          else onClose();
        }
      }}
    >
      <MetricToolbar
        window={period}
        rangeLabel="时间范围"
        refreshLabel="刷新资源数据"
        loading={query.isFetching || snapshot.isFetching}
        onRefresh={() => {
          void query.refetch();
          void snapshot.refetch();
        }}
      >
        <ActionIcon
          size="lg"
          variant="subtle"
          color="gray"
          ref={back}
          aria-label={backLabel}
          title={backLabel}
          onClick={onClose}
        >
          <ArrowLeft size={18} />
        </ActionIcon>
        <strong title={asset.name}>{asset.name}</strong>
      </MetricToolbar>
      <ErrorMessage error={query.error ?? snapshot.error} />
      {query.isLoading ? (
        <Loading />
      ) : (
        !query.error &&
        history &&
        (history.series.some((item) => item.points.length) ? (
          <div className={styles.grid}>
            {ordered.map((plot) => {
              const network = plot === networkPlot;
              const visible =
                network && activeInterface
                  ? {
                      ...history,
                      series: history.series.filter(
                        (series) => series.interfaceId === activeInterface,
                      ),
                    }
                  : history;
              let peak = 0;
              for (const series of visible.series)
                if ((plot.measures as Metric[]).includes(series.metric))
                  for (const point of series.points)
                    peak = Math.max(peak, point.value);
              const unit = plot.unit === "MiB/s" ? byteUnit(peak, true) : plot;
              return (
                <section
                  key={plot.title}
                  className={styles.plot}
                  data-interface={network}
                  data-focused-interface={network ? activeInterface : undefined}
                  aria-label={plot.title + "指标"}
                >
                  <h3>
                    {plot.title}
                    <span>{unit.unit}</span>
                    {network && activeInterface && (
                      <button
                        className={styles.clear}
                        onClick={() => setPickedInterface(undefined)}
                      >
                        全部网卡
                      </button>
                    )}
                  </h3>
                  <MetricChart
                    history={visible}
                    measures={plot.measures}
                    unit={unit.unit}
                    scale={unit.scale}
                    names={interfaces}
                  />
                </section>
              );
            })}
            <div className={styles.interfaceStats}>
              <table>
                <caption>接口速率</caption>
                <thead>
                  <tr>
                    <th>网卡</th>
                    <th>接收包/s</th>
                    <th>发送包/s</th>
                    <th>接收丢包/s</th>
                    <th>发送丢包/s</th>
                  </tr>
                </thead>
                <tbody>
                  {asset.interfaces.map((iface) => {
                    const detail = current && {
                      ...current,
                      series: current.series.filter(
                        (item) => item.interfaceId === iface.id,
                      ),
                    };
                    const value = (metric: Metric) =>
                      reading(latestMetric(detail, metric));
                    return (
                      <tr
                        key={iface.id}
                        data-spotlight={activeInterface === iface.id}
                      >
                        <td>
                          {available.has(iface.id) ? (
                            <button
                              className={styles.interface}
                              type="button"
                              aria-label={
                                "查看趋势 " + interfaces.get(iface.id)
                              }
                              onClick={() =>
                                setPickedInterface(
                                  activeInterface === iface.id
                                    ? undefined
                                    : iface.id,
                                )
                              }
                              aria-pressed={activeInterface === iface.id}
                              onKeyDown={(e) => {
                                if (e.key === "Escape" && activeInterface) {
                                  e.stopPropagation();
                                  setPickedInterface(undefined);
                                }
                              }}
                            >
                              {interfaces.get(iface.id)}
                            </button>
                          ) : (
                            interfaces.get(iface.id)
                          )}
                          {iface.address && <code>{iface.address}</code>}
                        </td>
                        <td>{value("receive_packets")}</td>
                        <td>{value("transmit_packets")}</td>
                        <td>{value("receive_drops")}</td>
                        <td>{value("transmit_drops")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <Empty icon={<Activity size={32} />} title="暂无资源记录" />
        ))
      )}
    </div>
  );
}
