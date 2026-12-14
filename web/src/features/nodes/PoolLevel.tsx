import type { Schema } from "../../api/client";
import { reading } from "../../foundation/format";
import styles from "./StorageWorkspace.module.css";

type Storage = Schema<"StorageInfo">;

// capacity - available can include filesystem reserves. Do not combine this
// pair with provisioned guest volume sizes or sum pools that share backing.
export function physicalSpace(info?: Storage) {
  if (!info) return;
  const { capacityBytes: total, availableBytes: free } = info;
  if (
    !Number.isFinite(total) ||
    !Number.isFinite(free) ||
    total <= 0 ||
    free < 0 ||
    free > total
  )
    return;
  const used = total - free;
  return { total, used, free, ratio: used / total };
}
export function storageSize(bytes: number) {
  return bytes > 0 && bytes < 2 ** 30
    ? reading(bytes, 2 ** 20) + " MiB"
    : reading(bytes, 2 ** 30) + " GiB";
}

export function PoolLevel({ info }: { info?: Storage }) {
  const current = physicalSpace(info);
  if (!current) return <span className={styles.unknown}>容量暂不可用</span>;
  const { ratio, total, free } = current;
  return (
    <span className={styles.poolLevel}>
      <span className={styles.utilization}>
        <span>已占用 {(ratio * 100).toFixed(1)}%</span>
        <span className={styles.gauge} aria-hidden="true">
          <span style={{ width: ratio * 100 + "%" }} />
        </span>
      </span>
      <span className={styles.available}>
        <strong>{storageSize(free)} 可用</strong>
        <span>总容量 {storageSize(total)}</span>
      </span>
    </span>
  );
}
export function CapacityDetail({
  pool,
  active,
}: {
  pool: Schema<"StoragePool">;
  active: boolean;
}) {
  const current = active ? physicalSpace(pool.storage) : undefined;
  const layer = active ? physicalSpace(pool.containerStorage) : undefined;
  return (
    <div className={styles.spaceDetail} role="group" aria-label="存储容量明细">
      {current ? (
        <div className={styles.reading}>
          <span title="总容量减去可用空间，可能包含系统保留">
            已占用 <strong>{storageSize(current.used)}</strong>
          </span>
          <span
            role="progressbar"
            aria-label="存储使用率"
            aria-valuenow={Number((current.ratio * 100).toFixed(2))}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            {(current.ratio * 100).toFixed(1)}%
          </span>
        </div>
      ) : (
        <span>容量暂不可用</span>
      )}
      {Number.isFinite(pool.allocatedGiB) && (
        <span>
          已分配 <strong>{reading(pool.allocatedGiB)} GiB</strong>
        </span>
      )}
      {layer && (
        <span>
          容器可写层可用 <strong>{storageSize(layer.free)}</strong>
        </span>
      )}
      {pool.containerAllocatedGiB !== undefined && (
        <span>
          容器层已分配{" "}
          <strong>{reading(pool.containerAllocatedGiB)} GiB</strong>
        </span>
      )}
    </div>
  );
}
