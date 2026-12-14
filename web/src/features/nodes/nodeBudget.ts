import type { Node } from "../../api/client";
import { reading } from "../../foundation/format";

// These three terms all come from the same /nodes record. In particular
// capacity.cpu counts logical CPUs visible to the agent, not physical cores,
// and cpu_capacity in a metric series is not necessarily the same value.
export function cpuBudget(node: Node) {
  const logical = node.capacity?.cpu;
  const assigned = node.reserved?.cpu;
  const factor = node.cpuAllocationRatio;
  if (
    !Number.isFinite(logical) ||
    logical <= 0 ||
    !Number.isFinite(assigned) ||
    assigned < 0
  )
    return;
  const limit =
    Number.isFinite(factor) && factor >= 1 && Number.isFinite(logical * factor)
      ? logical * factor
      : undefined;
  const multiple = assigned / logical;
  const state =
    limit !== undefined && assigned > limit
      ? "exceeded"
      : limit !== undefined && assigned === limit
        ? "full"
        : multiple > 1
          ? "shared"
          : "within";
  return { logical, assigned, multiple, limit, state };
}

export type CpuBudget = NonNullable<ReturnType<typeof cpuBudget>>;

// Keep a fractional container quota visible: never round a slight oversubscription
// down to 1×, or round almost-full up to an unqualified limit.
export function allocationLabel(budget?: CpuBudget) {
  if (!budget || budget.state === "within") return "";
  if (budget.state === "exceeded") return "CPU 超出分配上限";
  if (budget.state === "full") return "CPU 额度已满";
  if (budget.multiple < 1.01) return "CPU 超配不足 1%";
  const rounded = Math.round(budget.multiple * 100) / 100;
  return (
    "CPU 超配 " +
    (rounded === budget.multiple ? "" : "约 ") +
    reading(rounded) +
    "×"
  );
}
