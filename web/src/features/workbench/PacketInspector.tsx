import { useState } from "react";
import type { Schema } from "../../api/client";
import { ErrorMessage } from "../../foundation/Feedback";
import { dateTime } from "../../foundation/format";
import { PacketBytes, PacketProtocols, type Field } from "./PacketWorkspace";
import styles from "./TrafficWorkspace.module.css";

export function PacketInspector({
  detail,
  loading,
  error,
  alerts,
  alert,
  interfaceName,
}: {
  detail?: Schema<"CapturePacketDetail">;
  loading: boolean;
  error: Error | null;
  alerts: Schema<"SecurityAlert">[];
  alert?: Schema<"SecurityAlert">;
  interfaceName?: string;
}) {
  const [field, setField] = useState<Field>();
  return (
    <div className={styles.inspector}>
      <ErrorMessage error={error} />
      {detail && (
        <div className={styles.packetSummary}>
          <strong>{detail.packet.protocol}</strong>
          <span>
            {detail.packet.source}:{detail.packet.sourcePort} →{" "}
            {detail.packet.destination}:{detail.packet.destinationPort}
          </span>
          <span>{detail.packet.length} 字节</span>
          <span>{dateTime(detail.packet.time)}</span>
          <span>{detail.packet.summary}</span>
          <span>{interfaceName}</span>
        </div>
      )}
      <div className={styles.detailGrid}>
        <section>
          <header className={styles.paneHeading}>
            <strong>协议层</strong>
          </header>
          <PacketProtocols
            detail={detail}
            field={field}
            onSelect={setField}
            alerts={alerts}
            loading={loading}
            alert={alert}
          />
        </section>
        <section>
          <header className={styles.paneHeading}>
            <strong>原始字节</strong>
            {field && (
              <span>
                {field.name} · {field.offset}–{field.offset + field.length - 1}
              </span>
            )}
          </header>
          <PacketBytes detail={detail} field={field} onSelect={setField} />
        </section>
      </div>
    </div>
  );
}
