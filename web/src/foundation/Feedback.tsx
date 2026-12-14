import { Alert, Button, Loader } from "@mantine/core";
import { CircleAlert, Plus, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

export function ErrorMessage({ error }: { error: Error | null | undefined }) {
  return error ? (
    <Alert
      color="red"
      icon={<CircleAlert size={17} />}
      role="alert"
      className="error-message"
    >
      {error.message}
    </Alert>
  ) : null;
}
export function Loading() {
  return (
    <div className="loading">
      <Loader size="sm" />
    </div>
  );
}
export function Empty({
  icon,
  title,
  action,
  onAction,
  clearFilters,
}: {
  icon: ReactNode;
  title: string;
  action?: string;
  onAction?: () => void;
  clearFilters?: () => void;
}) {
  return (
    <div className="empty">
      <div className="empty-symbol">{icon}</div>
      <h2>{title}</h2>
      {clearFilters ? (
        <Button
          variant="default"
          onClick={clearFilters}
          leftSection={<RotateCcw size={15} />}
        >
          清除筛选
        </Button>
      ) : (
        action && (
          <Button leftSection={<Plus size={16} />} onClick={onAction}>
            {action}
          </Button>
        )
      )}
    </div>
  );
}
