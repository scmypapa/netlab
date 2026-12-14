import { CatalogMark } from "../../foundation/CatalogMark";
import { CatalogSearch } from "../../foundation/CatalogSearch";
import { ActionIcon, Button, Drawer, Group, Modal } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebouncedValue } from "@mantine/hooks";
import { ChevronRight, Layers3, Network, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type Blueprint, type Schema } from "../../api/client";
import { Empty, ErrorMessage, Loading } from "../../foundation/Feedback";
import { dateTime, memory } from "../../foundation/format";
import { ListPagination } from "../../foundation/ListPagination";
import { useCursorPage } from "../../foundation/useCursorPage";
import { CreateEnvironmentDialog } from "../environments/CreateEnvironmentDialog";
import { allowsProject } from "../access/permissions";
import styles from "./Templates.module.css";

export function BlueprintsPanel() {
  const [query, setQuery] = useState("");
  const [search] = useDebouncedValue(query, 250);
  const blueprints = useCursorPage(["blueprints", { search }], (page) =>
    api.blueprints({ ...page, search }),
  );
  const [selected, setSelected] = useState<Blueprint>();
  const navigate = useNavigate();
  const items = blueprints.data ?? [];
  return (
    <>
      <div className="collection-toolbar">
        <CatalogSearch label="搜索环境模板" value={query} onChange={setQuery} />
      </div>
      <ErrorMessage error={blueprints.error} />
      {blueprints.isPending ? (
        <Loading />
      ) : items.length ? (
        <div className={styles.blueprintList}>
          <table
            aria-label="环境模板"
            className={`data-table ${styles.blueprints}`}
          >
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <button
                      className="object-link object-link-button"
                      onClick={() => setSelected(item)}
                    >
                      <CatalogMark kind="environment" />
                      <strong>{item.name}</strong>
                    </button>
                  </td>
                  <td className="table-action">
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={`查看${item.name}`}
                      onClick={() => setSelected(item)}
                    >
                      <ChevronRight size={18} />
                    </ActionIcon>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        !blueprints.error && (
          <Empty
            icon={<Layers3 size={30} />}
            title={query ? "没有匹配的模板" : "暂无环境模板"}
            clearFilters={query ? () => setQuery("") : undefined}
            action={query ? undefined : "打开环境"}
            onAction={() => navigate("/environments")}
          />
        )
      )}
      <ListPagination list={blueprints} />
      {selected && (
        <BlueprintDetails
          key={selected.id}
          blueprint={selected}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}

function BlueprintDetails({
  blueprint,
  onClose,
}: {
  blueprint: Blueprint;
  onClose: () => void;
}) {
  const identity = useQuery({ queryKey: ["identity"], queryFn: api.identity });
  const canCreate = allowsProject(
    identity.data,
    "compose",
    blueprint.projectId,
  );
  const versionId = blueprint.latestVersionId;
  const [creating, setCreating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.deleteBlueprint(blueprint.id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["blueprints"] });
      onClose();
    },
  });
  const version = useQuery({
    queryKey: ["blueprint-version", versionId],
    queryFn: () => api.blueprintVersion(versionId),
  });
  return (
    <>
      <Drawer
        opened
        onClose={onClose}
        title={blueprint.name}
        position="right"
        size={760}
      >
        <div className="form-stack">
          <ErrorMessage error={version.error} />
          {version.isPending ? (
            <Loading />
          ) : (
            version.data && (
              <>
                <details className={styles.versionInfo}>
                  <summary>
                    {blueprint.latestVersion
                      ? "版本 " + blueprint.latestVersion
                      : "版本信息"}
                  </summary>
                  <div className="blueprint-scale">
                    <Layers3 size={18} />
                    <span>{version.data.assetCount} 个资产</span>
                    <span>{version.data.networkCount} 个网段</span>
                    {Boolean(version.data.spec.routers?.length) && (
                      <span>{version.data.spec.routers?.length} 个路由器</span>
                    )}
                    {blueprint.updatedAt && (
                      <time dateTime={blueprint.updatedAt}>
                        更新于 {dateTime(blueprint.updatedAt)}
                      </time>
                    )}
                  </div>
                </details>
                <Membership key={versionId} spec={version.data.spec} />
                {(canCreate || blueprint.permissions?.includes("compose")) && (
                  <div className="drawer-footer">
                    <Group justify="space-between">
                      {blueprint.permissions?.includes("compose") && (
                        <Button
                          variant="subtle"
                          color="red"
                          leftSection={<Trash2 size={15} />}
                          onClick={() => setConfirming(true)}
                        >
                          删除模板
                        </Button>
                      )}
                      {canCreate && (
                        <Button onClick={() => setCreating(true)}>
                          创建环境
                        </Button>
                      )}
                    </Group>
                  </div>
                )}
              </>
            )
          )}
        </div>
      </Drawer>
      <Modal
        opened={confirming}
        onClose={() => setConfirming(false)}
        title={`删除 ${blueprint.name}？`}
        centered
        size="sm"
      >
        <ErrorMessage error={remove.error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setConfirming(false)}>
            取消
          </Button>
          <Button
            color="red"
            loading={remove.isPending}
            onClick={() => remove.mutate()}
          >
            删除
          </Button>
        </Group>
      </Modal>
      {creating && (
        <CreateEnvironmentDialog
          blueprint={blueprint}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}

// Preview membership from the immutable version only. This local selection
// never filters the spec passed to creation or opens the workbench renderer.
function Membership({ spec }: { spec: Schema<"EnvironmentSpec"> }) {
  const [network, setNetwork] = useState<string>();
  const selected = spec.networks.find((n) => n.id === network);
  const members = new Map(spec.networks.map((n) => [n.id, new Set<string>()]));
  for (const asset of spec.assets)
    for (const card of asset.interfaces ?? [])
      members.get(card.networkId)?.add(asset.id);
  const assets = selected
    ? spec.assets.filter((a) => members.get(selected.id)?.has(a.id))
    : spec.assets;
  const routers = spec.routers?.filter(
    (r) => !selected || r.interfaces.some((i) => i.networkId === selected.id),
  );
  const names = new Map(spec.networks.map((n) => [n.id, n.name]));
  return (
    <div className={styles.blueprintGrid}>
      <section>
        <h3>网段</h3>
        {spec.networks.map((n) => (
          <button
            key={n.id}
            type="button"
            className={styles.membership}
            aria-pressed={selected?.id === n.id}
            onClick={() => setNetwork(selected?.id === n.id ? undefined : n.id)}
          >
            <Network size={17} />
            <span>
              <strong>{n.name}</strong>
              <span className="mono">{n.cidr}</span>
            </span>
            <span>{members.get(n.id)?.size} 资产</span>
          </button>
        ))}
        {!spec.networks.length && (
          <p className={styles.emptyStorage}>未配置网段</p>
        )}
      </section>
      <section className={styles.members} aria-label="模板成员">
        <div className={styles.memberTitle}>
          <h3 aria-live="polite">
            {selected ? selected.name + " · " : ""}资产
          </h3>
          {selected && (
            <button type="button" onClick={() => setNetwork(undefined)}>
              查看全部
            </button>
          )}
        </div>
        {assets.map((asset) => (
          <div key={asset.id} className={styles.blueprintRow}>
            <strong>{asset.name}</strong>
            <span>
              {asset.resources.cpu} 核 · {memory(asset.resources.memoryMiB)}
            </span>
          </div>
        ))}
        {!assets.length && (
          <p className={styles.emptyStorage}>
            {selected ? "此网段暂未关联资产" : "未配置资产"}
          </p>
        )}
        {!!routers?.length && (
          <>
            <h3>路由器</h3>
            {routers?.map((router) => (
              <div key={router.id} className={styles.blueprintRow}>
                <strong>{router.name}</strong>
                <span>
                  {router.interfaces
                    .map((i) => names.get(i.networkId) ?? i.networkId)
                    .join(" · ")}
                </span>
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
