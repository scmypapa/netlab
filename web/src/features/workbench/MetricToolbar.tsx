import { ActionIcon, SegmentedControl, Switch } from "@mantine/core";
import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import {
  metricRanges,
  type useMetricWindow,
} from "../../foundation/useMetricWindow";
import styles from "./MetricToolbar.module.css";

type Props = {
  children: ReactNode;
  rangeLabel: string;
  refreshLabel: string;
  window: ReturnType<typeof useMetricWindow>;
  loading: boolean;
  onRefresh: () => void;
};

export function MetricToolbar({
  children,
  rangeLabel,
  refreshLabel,
  window: period,
  loading,
  onRefresh,
}: Props) {
  return (
    <header className={styles.toolbar}>
      <div className={styles.heading}>{children}</div>
      <SegmentedControl
        size="xs"
        className={styles.range}
        value={period.range}
        onChange={period.setRange}
        data={metricRanges}
        aria-label={rangeLabel}
      />
      <Switch
        size="sm"
        label="实时"
        aria-label="实时刷新"
        checked={period.live}
        onChange={(event) => period.setLive(event.currentTarget.checked)}
      />
      <ActionIcon
        size="lg"
        variant="subtle"
        color="gray"
        aria-label={refreshLabel}
        title={refreshLabel}
        loading={loading}
        onClick={onRefresh}
      >
        <RefreshCw size={16} />
      </ActionIcon>
    </header>
  );
}
