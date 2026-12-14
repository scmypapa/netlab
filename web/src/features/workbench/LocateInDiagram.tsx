import { LocateFixed } from "lucide-react";
import styles from "./WorkbenchPage.module.css";

export function LocateInDiagram({
  id,
  name,
  onLocate,
}: {
  id: string;
  name: string;
  onLocate: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className={styles.jump}
      aria-label={"在拓扑中定位 " + name}
      title="在拓扑中定位"
      onClick={(event) => {
        event.stopPropagation();
        onLocate(id);
      }}
    >
      <LocateFixed size={16} aria-hidden="true" />
    </button>
  );
}
