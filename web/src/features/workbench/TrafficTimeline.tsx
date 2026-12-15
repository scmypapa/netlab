import { Select } from "@mantine/core";
import { ChevronDown } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import { MetricChart } from "../../foundation/MetricChart";
import {
  type History,
  type Metric,
  sumMetricSeries,
} from "../../foundation/metrics";
import { clockTime, reading, byteUnit } from "../../foundation/format";
import { riskLevel, type TrafficLink } from "./trafficModel";
import styles from "./TrafficWorkspace.module.css";
const colors = ["#459de1", "#49b398"];
const both: Metric[] = ["receive", "transmit"];
const ranges = [
  { label: "15 分钟", value: "900" },
  { label: "1 小时", value: "3600" },
  { label: "24 小时", value: "86400" },
  { label: "7 天", value: "604800" },
];
type Window = { start: string; end: string };
type Props = {
  history?: History;
  range: string;
  timeWindow?: Window;
  onRange: (range: string) => void;
  onWindow: (value?: Window) => void;
  names: Map<string, string>;
  alerts: TrafficLink[];
  highlighted?: TrafficLink;
  onSelect: (v: TrafficLink) => void;
  onPreview: (v?: TrafficLink) => void;
  folded: boolean;
  onFold: () => void;
};
export function TrafficTimeline({
  history,
  names,
  alerts,
  range,
  timeWindow,
  onWindow,
  onRange,
  highlighted,
  onSelect,
  onPreview,
  folded,
  onFold,
}: Props) {
  const [asset, focus] = useState<string | null>(null);
  const [measures, display] = useState(both);
  const options = useMemo(
    () => Array.from(names, ([value, label]) => ({ value, label })),
    [names],
  );
  const totals = useMemo(() => {
    if (!history) return;
    const series = sumMetricSeries(
      history.series.filter(
        (s) => both.includes(s.metric) && (!asset || asset === s.assetId),
      ),
    );
    let peak = 0;
    for (const item of series)
      for (const point of item.points) peak = Math.max(peak, point.value);
    const unit = byteUnit(peak, true);
    return {
      history: { ...history, series },
      unit,
      hasSamples: series.some((s) => s.points.length),
    };
  }, [asset, history]);
  const start = Date.parse(timeWindow?.start ?? history?.start ?? ""),
    end = Date.parse(timeWindow?.end ?? history?.end ?? "");
  const marks = useMemo(() => {
    const byPosition = new Map<number, TrafficLink>();
    if (end > start)
      for (const item of alerts) {
        if (asset && item.source !== asset && item.target !== asset) continue;
        const t = (Date.parse(item.lastSeen) - start) / (end - start);
        if (!(t >= 0 && t <= 1)) continue;
        const bin = Math.floor(t * 100),
          current = byPosition.get(bin);
        if (!current || item.severity! < current.severity!)
          byPosition.set(bin, item);
      }
    return Array.from(byPosition.values());
  }, [alerts, asset, start, end]);
  const markTime = highlighted && Date.parse(highlighted.lastSeen);
  return (
    <section className={styles.timeline} aria-label="环境流量时间轴">
      <header>
        <button aria-expanded={!folded} onClick={onFold}>
          收发速率
          <ChevronDown
            size={15}
            style={{ rotate: folded ? "180deg" : undefined }}
          />
        </button>
        {both.map((m, i) => {
          const last = totals?.history.series
            .find((s) => s.metric === m)
            ?.points.at(-1);
          const unit = byteUnit(last?.value ?? 0, true);
          const fresh =
            last &&
            history &&
            Date.parse(history.end) - Date.parse(last.time) <=
              history.stepSeconds * 1500;
          return (
            <button
              key={m}
              className={styles.rate}
              aria-pressed={measures.includes(m)}
              onClick={() => display(measures.length === 1 ? both : [m])}
            >
              <i style={{ background: colors[i] }} />
              {i ? "发送" : "接收"}
              <b>{fresh ? reading(last.value, unit.scale) : "—"}</b>
              {fresh && <span>{unit.unit}</span>}
            </button>
          );
        })}
        <div className={styles.spacer} />
        <Select
          size="xs"
          searchable
          clearable
          placeholder="全部资产"
          aria-label="流量资产筛选"
          data={options}
          value={asset}
          onChange={focus}
          comboboxProps={{ withinPortal: false, position: "top-end" }}
        />
        <Select
          size="xs"
          aria-label="趋势范围"
          data={ranges}
          value={range}
          onChange={(v) => {
            if (v) onRange(v);
          }}
          allowDeselect={false}
          comboboxProps={{ withinPortal: false, position: "top-end" }}
        />
      </header>
      {!folded &&
        (totals?.hasSamples ? (
          <div className={styles.chart}>
            <MetricChart
              history={totals.history}
              measures={measures}
              colors={colors}
              scale={totals.unit.scale}
              unit={totals.unit.unit}
              seriesBy="metric"
              timeWindow={timeWindow}
              timeline
              showLegend={false}
              onTimeRange={(start, end) =>
                onWindow(
                  Date.parse(start) <= Date.parse(totals.history.start) &&
                    Date.parse(end) >= Date.parse(totals.history.end)
                    ? undefined
                    : { start, end },
                )
              }
            />
            <div className={styles.marks}>
              {marks.map((row) => (
                <button
                  key={row.key}
                  title={clockTime(row.lastSeen) + " " + row.alert!.signature}
                  aria-label={
                    clockTime(row.lastSeen) + " " + row.alert!.signature
                  }
                  style={
                    {
                      left:
                        ((Date.parse(row.lastSeen) - start) / (end - start)) *
                          100 +
                        "%",
                      "--tone": riskLevel(row.severity!).color,
                    } as CSSProperties
                  }
                  onClick={() => onSelect(row)}
                  onPointerEnter={() => onPreview(row)}
                  onPointerLeave={() => onPreview()}
                />
              ))}
              {markTime !== undefined &&
                markTime >= start &&
                markTime <= end &&
                end > start && (
                  <i
                    style={{
                      left: ((markTime - start) / (end - start)) * 100 + "%",
                    }}
                  />
                )}
            </div>
          </div>
        ) : (
          <div className={styles.empty}>
            {history ? "暂无速率样本" : "读取中…"}
          </div>
        ))}
    </section>
  );
}
