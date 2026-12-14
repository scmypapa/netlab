import { randomUUID } from "../../foundation/id";
import { Button, Modal, Select, Switch, TextInput } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Layers3 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type Blueprint } from "../../api/client";
import { ErrorMessage } from "../../foundation/Feedback";
import { LoadMore } from "../../foundation/LoadMore";
import { useCursorList } from "../../foundation/useCursorList";
import styles from "./Environments.module.css";

function relativeCount(value: number, unit: string) {
  return value === 0
    ? unit + "相同"
    : unit + " " + (value > 0 ? "+" : "−") + Math.abs(value);
}
export function CreateEnvironmentDialog({
  blueprint,
  onClose,
}: {
  blueprint?: Blueprint;
  onClose: () => void;
}) {
  const [name, setName] = useState(blueprint?.name ?? "");
  const [blueprintId, setBlueprintId] = useState(blueprint?.id ?? "blank");
  const [versionId, setVersionId] = useState(blueprint?.latestVersionId);
  const [run, setRun] = useState(true);
  const [clientRequestId] = useState(() => randomUUID());
  const blueprints = useCursorList(["blueprints"], api.blueprints);
  const choices = [
    ...new Map(
      [...(blueprint ? [blueprint] : []), ...(blueprints.data ?? [])].map(
        (item) => [item.id, item],
      ),
    ).values(),
  ];
  const selected = choices.find((item) => item.id === blueprintId);
  // Selecting a blueprint pins an immutable version id. A failed page or a
  // later catalog refresh must not silently replace a historical selection.
  const canChooseVersion =
    !!selected &&
    (selected.latestVersion > 1 ||
      Boolean(versionId && selected.latestVersionId !== versionId));
  const versions = useCursorList(
    ["blueprint-versions", blueprintId],
    (page) => api.blueprintVersions(blueprintId, page),
    { enabled: canChooseVersion },
  );
  const history = (versions.data ?? []).filter(
    (item) =>
      item.blueprintId === selected?.id &&
      item.id !== selected?.latestVersionId,
  );
  const target = versionId ?? selected?.latestVersionId;
  const summary =
    target === selected?.latestVersionId
      ? selected
      : history.find((item) => item.id === target);
  const ready =
    blueprintId === "blank" || Boolean(selected && target && summary);

  const navigate = useNavigate();
  const client = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      api.createEnvironment({
        name,
        clientRequestId,
        ...(blueprintId === "blank"
          ? { spec: { assets: [], networks: [] } }
          : {
              projectId: selected!.projectId,
              blueprintVersionId: target,
              run,
            }),
      }),
    onSuccess: (environment) => {
      void client.invalidateQueries({ queryKey: ["environments"] });
      navigate(`/environments/${environment.id}`);
      onClose();
    },
  });
  return (
    <Modal opened onClose={onClose} title="新建环境" centered size={640}>
      <form
        className={styles.creation}
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !create.isPending) create.mutate();
        }}
      >
        <section>
          <Select
            disabled={create.isPending}
            label="环境模板"
            searchable
            allowDeselect={false}
            value={blueprintId}
            data={[
              { value: "blank", label: "空白环境" },
              ...choices.map((item) => ({
                value: item.id,
                label: item.name,
              })),
            ]}
            onChange={(value) => {
              if (!value || value === blueprintId) return;
              setBlueprintId(value);
              const next = choices.find((item) => item.id === value);
              setVersionId(next?.latestVersionId);
              if (!name || name === selected?.name) setName(next?.name ?? "");
            }}
          />
          <LoadMore list={blueprints} />
          {selected && canChooseVersion && (
            <>
              <Select
                label="版本"
                searchable
                allowDeselect={false}
                value={target ?? null}
                disabled={create.isPending}
                data={[
                  {
                    value: selected.latestVersionId,
                    label: `v${selected.latestVersion}（最新）`,
                  },
                  ...history.map((item) => ({
                    value: item.id,
                    label: `v${item.version}`,
                  })),
                ]}
                onChange={(value) => {
                  if (value) setVersionId(value);
                }}
              />
              {!versions.isFetchNextPageError && <LoadMore list={versions} />}
              {versions.error && (
                <>
                  <ErrorMessage error={versions.error} />
                  <Button
                    variant="default"
                    size="xs"
                    loading={versions.isFetching}
                    onClick={() =>
                      void (versions.isFetchNextPageError
                        ? versions.fetchNextPage()
                        : versions.refetch())
                    }
                  >
                    重新加载版本
                  </Button>
                </>
              )}
            </>
          )}
          {selected && !summary && !versions.isFetching && !versions.error && (
            <p role="alert">所选版本已不在列表中，请重新选择模板或版本。</p>
          )}
          {blueprintId !== "blank" && summary && (
            <div aria-live="polite">
              <div className="blueprint-scale">
                <Layers3 size={18} />
                <span>{summary.assetCount} 个资产</span>
                <span>{summary.networkCount} 个网段</span>
              </div>
              {selected && target !== selected.latestVersionId && (
                <div className={styles.difference}>
                  <span>相比 v{selected.latestVersion}</span>
                  <strong>
                    {relativeCount(
                      summary.assetCount - selected.assetCount,
                      "资产",
                    )}
                  </strong>
                  <strong>
                    {relativeCount(
                      summary.networkCount - selected.networkCount,
                      "网段",
                    )}
                  </strong>
                </div>
              )}
            </div>
          )}
        </section>
        <section>
          <TextInput
            disabled={create.isPending}
            label="环境名称"
            data-autofocus
            required
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          {blueprintId !== "blank" && (
            <Switch
              disabled={create.isPending}
              label="创建后运行"
              checked={run}
              onChange={(event) => setRun(event.currentTarget.checked)}
            />
          )}
          <ErrorMessage error={blueprints.error ?? create.error} />
        </section>
        <div className={styles.creationFooter}>
          <Button variant="default" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" loading={create.isPending} disabled={!ready}>
            {blueprintId !== "blank" && run ? "创建并运行" : "创建环境"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
