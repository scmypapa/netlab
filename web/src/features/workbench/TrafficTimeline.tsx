import { useState, type CSSProperties } from "react";
import { MetricChart } from "../../foundation/MetricChart";
import type { History } from "../../foundation/metrics";
import styles from "./TrafficWorkspace.module.css";

const measures: History["series"][number]["metric"][] = ["receive", "transmit"];

export function TrafficTimeline({
  history,
  names,
  colors,
  ...props
}: Omit<
  Parameters<typeof MetricChart>[0],
  "measures" | "seriesBy" | "timeline" | "showLegend" | "focusedAsset"
> & {
  names: ReadonlyMap<string, string>;
  colors: string[];
}) {
  const [focusedAsset, setFocusedAsset] = useState<string>();
  if (
    !history.series.some(
      (item) => measures.includes(item.metric) && item.points.length,
    )
  ) {
    return (
      <div className={styles.noRates} role="status">
        暂无速率样本
      </div>
    );
  }
  const identities = [
    ...new Set([
      ...names.keys(),
      ...history.series.map((series) => series.assetId),
    ]),
  ];
  const focus = identities.includes(focusedAsset ?? "")
    ? focusedAsset
    : undefined;
  return (
    <>
      <div
        className={styles.assetLegend}
        role="group"
        aria-label="流量资产筛选"
        onKeyDown={(event) => {
          if (event.key === "Escape" && focus) {
            event.preventDefault();
            event.stopPropagation();
            setFocusedAsset(undefined);
            return;
          }
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          const list = Array.from(
            event.currentTarget.querySelectorAll("button"),
          );
          const index = list.findIndex((x) => x === event.target);
          if (index === -1) return;
          event.preventDefault();
          const next =
            (index + list.length + (event.key === "ArrowRight" ? 1 : -1)) %
            list.length;
          list[next].focus();
          if (focus) setFocusedAsset(identities[next]);
        }}
      >
        {identities.map((id, index) => (
          <button
            key={id}
            aria-pressed={focus === id}
            onClick={() => setFocusedAsset(focus === id ? undefined : id)}
            style={
              {
                "--series-color": colors[index % colors.length],
              } as CSSProperties
            }
          >
            <i />
            {names.get(id) ?? "历史资产"}
          </button>
        ))}
      </div>
      <div className={styles.chart}>
        <MetricChart
          {...props}
          history={history}
          names={names}
          colors={colors}
          measures={measures}
          seriesBy="asset"
          timeline
          showLegend={false}
          focusedAsset={focus}
        />
      </div>
    </>
  );
}
