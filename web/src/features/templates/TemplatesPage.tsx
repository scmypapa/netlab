import { CatalogMark } from "../../foundation/CatalogMark";
import { CatalogSearch } from "../../foundation/CatalogSearch";
import { Button, Drawer } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebouncedValue } from "@mantine/hooks";
import { Boxes, Plus, Search } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { Empty, ErrorMessage, Loading } from "../../foundation/Feedback";
import { memory } from "../../foundation/format";
import { Status } from "../../foundation/Status";
import { ListPagination } from "../../foundation/ListPagination";
import { useCursorPage } from "../../foundation/useCursorPage";
import { BlueprintsPanel } from "./BlueprintsPanel";
import { TemplateDetails, type TemplateSample } from "./TemplateDetails";
import { TemplateImportForm } from "./TemplateImport";
import styles from "./Templates.module.css";

export function TemplatesPage() {
  const [params, setParams] = useSearchParams();
  const section =
    params.get("tab") === "environments" ? "environments" : "assets";
  return (
    <main className="collection-page">
      <div className="page-heading">
        <h1>模板</h1>
        <div className="module-switch" role="group" aria-label="模板分类">
          {[
            ["assets", "资产模板"],
            ["environments", "环境模板"],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={section === value}
              onClick={() =>
                setParams(value === "assets" ? {} : { tab: value })
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {section === "assets" ? <AssetTemplatesPanel /> : <BlueprintsPanel />}
    </main>
  );
}

function moveInLibrary(e: React.KeyboardEvent<HTMLDivElement>) {
  if (
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    e.shiftKey ||
    e.nativeEvent.isComposing
  )
    return;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const rows = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"),
  );
  const i = rows.indexOf(e.target as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? rows.length - 1
        : i + (e.key === "ArrowUp" ? -1 : 1);
  rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
}

function AssetTemplatesPanel() {
  const [kind, setKind] = useState("all");
  const [query, setQuery] = useState("");
  const [search] = useDebouncedValue(query, 250);
  const selectedKind = kind === "all" ? "" : kind;
  const templates = useCursorPage(
    ["templates", { search, kind: selectedKind }],
    (page) => api.templates({ ...page, search, kind: selectedKind }),
    {
      refetchInterval: (items) =>
        items.some(
          (item) =>
            item.state === "importing" ||
            (item.state === "deleting" && !item.error),
        )
          ? 2500
          : false,
    },
  );
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string>();
  // A local resource snapshot (not a second selection or a hidden fetch).
  // Keep it stable across filtering and pagination, even if the list refreshes.
  const [baseline, setBaseline] = useState<TemplateSample>();
  const identity = useQuery({ queryKey: ["identity"], queryFn: api.identity });
  const client = useQueryClient();
  const items = templates.data ?? [];
  const detail = items.find((item) => item.id === selected) ?? items[0];
  return (
    <>
      <section className={styles.catalog} aria-label="资产模板库">
        <div className={styles.catalogTools}>
          <CatalogSearch label="搜索模板" value={query} onChange={setQuery} />
          <div className="filter-pills" role="group" aria-label="模板类型">
            {[
              ["all", "全部模板"],
              ["vm", "虚拟机"],
              ["container", "容器"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={kind === value ? "selected" : ""}
                onClick={() => setKind(value)}
                aria-pressed={kind === value}
              >
                {label}
              </button>
            ))}
          </div>
          {identity.data?.administrator && (
            <Button
              leftSection={<Plus size={16} />}
              onClick={() => setCreating(true)}
            >
              导入模板
            </Button>
          )}
        </div>
        <ErrorMessage error={templates.error} />
        {templates.isPending ? (
          <Loading />
        ) : items.length || query || kind !== "all" ? (
          <div className={styles.library}>
            <aside className={styles.directory} aria-label="资产模板目录">
              <div className={styles.items} onKeyDown={moveInLibrary}>
                {items.map((template) => (
                  <button
                    key={template.id}
                    className={styles.item}
                    aria-label={template.name}
                    title={`${template.name} · ${template.resources.cpu} 核 · ${memory(template.resources.memoryMiB)}`}
                    aria-pressed={template.id === detail?.id}
                    onClick={() => setSelected(template.id)}
                  >
                    <CatalogMark
                      kind={template.kind === "vm" ? "vm" : "container"}
                    />
                    <span className={styles.itemText}>
                      <strong>{template.name}</strong>
                      <span>
                        {template.os} ·{" "}
                        {template.format?.toUpperCase() ??
                          (template.kind === "container" ? "OCI" : "—")}
                      </span>
                    </span>
                    <Status value={template.state ?? "importing"} />
                  </button>
                ))}
                {!items.length && (
                  <Empty
                    icon={<Search size={24} />}
                    title="没有匹配的模板"
                    clearFilters={() => {
                      setQuery("");
                      setKind("all");
                    }}
                  />
                )}
              </div>
              <ListPagination list={templates} />
            </aside>
            {detail ? (
              <TemplateDetails
                key={detail.id}
                template={detail}
                baseline={baseline}
                onBaseline={setBaseline}
                onClose={() => setSelected(undefined)}
              />
            ) : (
              <div />
            )}
          </div>
        ) : (
          !templates.error && (
            <Empty
              icon={<Boxes size={30} />}
              title={kind !== "all" ? "没有匹配的模板" : "暂无资产模板"}
              action={identity.data?.administrator ? "导入模板" : undefined}
              onAction={() => setCreating(true)}
            />
          )
        )}
      </section>
      <Drawer
        opened={creating}
        onClose={() => setCreating(false)}
        title="导入资产模板"
        position="right"
        size={720}
      >
        <TemplateImportForm
          onCreated={() => {
            setCreating(false);
            void client.invalidateQueries({ queryKey: ["templates"] });
          }}
        />
      </Drawer>
    </>
  );
}
