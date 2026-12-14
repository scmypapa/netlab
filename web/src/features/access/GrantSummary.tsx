import { useQuery } from "@tanstack/react-query";
import { api, type Principal } from "../../api/client";
import { ErrorMessage, Loading } from "../../foundation/Feedback";
import { permissionLabels } from "./PermissionEditor";
import styles from "./AccessWorkspace.module.css";

const scopeNames = { project: "项目", environment: "环境", asset: "资产" };

// Mount only for an administrator's explicit disclosure. This list is the
// principal's direct records, not an inferred effective privilege summary.
export function GrantSummary({
  id,
  principal,
}: {
  id: string;
  principal: Principal;
}) {
  const grants = useQuery({
    queryKey: ["principal-grants", principal.id],
    queryFn: () => api.principalGrants(principal.id),
    staleTime: 0,
  });
  return (
    <section
      className={styles.peek}
      id={id}
      aria-label={principal.name + "的直接授权"}
      aria-busy={grants.isFetching}
    >
      <h3>直接授权</h3>
      {grants.isFetching ? (
        <Loading />
      ) : grants.error ? (
        <>
          <ErrorMessage error={grants.error} />
          <button type="button" onClick={() => void grants.refetch()}>
            重新读取
          </button>
        </>
      ) : !grants.data?.length ? (
        <span>未配置直接授权</span>
      ) : (
        <dl>
          {grants.data.map(({ scopeKind, scopeId, scopeName, permissions }) => (
            <div key={scopeKind + ":" + scopeId}>
              <dt>
                {scopeNames[scopeKind]}
                <span>{scopeName || "已移除"}</span>
              </dt>
              <dd>
                {permissions.map((p) => permissionLabels[p] ?? p).join("、") ||
                  "未指定权限"}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
