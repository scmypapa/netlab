import { CatalogSearch } from "../../foundation/CatalogSearch";
import { ActionIcon, Button } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";
import { GitBranch, Layers3, List, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { Empty, ErrorMessage, Loading } from "../../foundation/Feedback";
import { dateTime, stateLabel } from "../../foundation/format";
import { Status } from "../../foundation/Status";
import { LoadMore } from "../../foundation/LoadMore";
import { useCursorList } from "../../foundation/useCursorList";
import { CreateEnvironmentDialog } from "./CreateEnvironmentDialog";
import { allowsProject } from "../access/permissions";
import styles from "./Environments.module.css";

// The directory API has counts, not links. Represent network scale as a
// layered folder; never infer a topology or fetch every project to draw one.
function ProjectMark({ count }: { count: number }) {
  const depth = Math.min(3, Math.max(count, 0));
  return (
    <svg
      width={54}
      height={54}
      viewBox="0 0 60 60"
      className={styles.mark}
      data-depth={depth}
      aria-hidden="true"
    >
      <path d="M4 37 30 24 56 37 30 51Z" fill="currentColor" opacity=".08" />
      {!depth ? (
        <path
          d="M4 30 30 17 56 30 30 43Z"
          stroke="currentColor"
          fill="none"
          strokeWidth="1.8"
          strokeDasharray="5 3"
        />
      ) : (
        Array.from({ length: depth }, (_, i) => (
          <g
            key={i}
            transform={"translate(0 " + ((depth - 1) * 4 - i * 8) + ")"}
          >
            <g data-cover={i === depth - 1}>
              <path d="M5 26 30 14 55 26V32L30 44 5 32Z" fill="currentColor" />
              <path d="M5 26 30 38V44L5 32Z" fill="#001937" opacity=".22" />
              <path d="M30 38 55 26V32L30 44Z" fill="#001538" opacity=".47" />
              <path
                d="M5 26 30 14 55 26 30 38Z"
                stroke="white"
                strokeWidth=".8"
                strokeOpacity=".68"
                fill="#fff"
                fillOpacity=".2"
              />
              {i === depth - 1 && (
                <>
                  <path
                    d="M19 26 30 31 41 26M30 31V21"
                    fill="none"
                    stroke="white"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <circle cx="19" cy="26" r="2.35" fill="#fff" />
                  <circle cx="41" cy="26" r="2.35" fill="#fff" />
                  <circle cx="30" cy="21" r="2.35" fill="#fff" />
                </>
              )}
            </g>
          </g>
        ))
      )}
    </svg>
  );
}

function moveInDirectory(event: React.KeyboardEvent<HTMLDivElement>) {
  if (
    event.nativeEvent.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    !["ArrowDown", "ArrowUp"].includes(event.key)
  )
    return;
  if (
    !(event.target instanceof HTMLElement) ||
    !event.target.matches("input,[data-project]")
  )
    return;
  const targets = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>("input,[data-project]"),
  );
  const current = targets.indexOf(event.target);
  const next = targets[current + (event.key === "ArrowDown" ? 1 : -1)];
  if (current < 0 || !next) return;
  event.preventDefault();
  next.focus();
}

export function EnvironmentsPage() {
  const identity = useQuery({ queryKey: ["identity"], queryFn: api.identity });
  const canCreate = allowsProject(identity.data, "compose");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [search] = useDebouncedValue(query, 250);
  const counts = useQuery({
    queryKey: ["environments", "summary", search],
    queryFn: ({ signal }) => api.environmentCounts(search, signal),
  });
  const status = filter === "all" ? "" : filter;
  const environments = useCursorList(
    ["environments", { search, status }],
    (page) => api.environments({ ...page, search, status }),
  );
  const [creating, setCreating] = useState(false);
  const items = environments.data ?? [];
  // External references are customer-supplied identifiers, not decoration.
  // They stay in the accessible name and visible for search and name clashes.
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const { name } of items) {
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  const states = [
    ...new Set([
      "running",
      "stopped",
      "draft",
      "failed",
      ...Object.keys(counts.data?.statuses ?? {}),
    ]),
  ].filter(
    (state) =>
      state === "running" ||
      state === "stopped" ||
      state === filter ||
      (counts.data?.statuses[state] ?? 0) > 0,
  );
  return (
    <main className={`collection-page ${styles.directory}`}>
      <div className="page-heading">
        <div>
          <h1>环境</h1>
        </div>
        {canCreate && (
          <Button
            leftSection={<Plus size={16} />}
            onClick={() => setCreating(true)}
          >
            新建环境
          </Button>
        )}
      </div>
      <ErrorMessage error={counts.error} />
      <div className={styles.listSurface} onKeyDown={moveInDirectory}>
        <div className={styles.toolbar}>
          <div className={styles.summary} role="group" aria-label="环境状态">
            {["all", ...states].map((value) => {
              const label = value === "all" ? "全部环境" : stateLabel(value);
              const count =
                counts.data &&
                (value === "all"
                  ? counts.data.total
                  : (counts.data.statuses[value] ?? 0));
              return (
                <button
                  type="button"
                  key={value}
                  aria-label={label}
                  aria-description={
                    count === undefined ? undefined : String(count)
                  }
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {value === "all" ? label : <Status value={value} />}
                  <strong>{count ?? "—"}</strong>
                </button>
              );
            })}
          </div>
          <CatalogSearch label="搜索环境" value={query} onChange={setQuery} />
        </div>
        <ErrorMessage error={environments.error} />
        {environments.isPending ? (
          <Loading />
        ) : items.length ? (
          <div className={styles.tableScroll}>
            <table className={`data-table ${styles.table}`}>
              <thead>
                <tr>
                  <th>环境</th>
                  <th>状态</th>
                  <th>资产</th>
                  <th>网段</th>
                  <th>最近更新</th>
                  <th aria-label="操作" />
                </tr>
              </thead>
              <tbody>
                {items.map((environment) => (
                  <tr key={environment.id} data-state={environment.status}>
                    <td className={styles.environment}>
                      <Link
                        className="object-link"
                        data-project=""
                        aria-keyshortcuts="ArrowDown ArrowUp"
                        to={`/environments/${environment.id}`}
                      >
                        <ProjectMark count={environment.networkCount} />
                        <span
                          className={styles.identity}
                          data-quiet={Boolean(
                            environment.externalReference &&
                            !search &&
                            !duplicates.has(environment.name),
                          )}
                        >
                          <strong>{environment.name}</strong>
                          {environment.externalReference && (
                            <span
                              className={`${styles.reference} secondary-line`}
                              title={environment.externalReference}
                            >
                              {environment.externalReference}
                            </span>
                          )}
                        </span>
                      </Link>
                    </td>
                    <td className={styles.state}>
                      <Status value={environment.status} />
                    </td>
                    <td className={styles.assetCount}>
                      <span className={styles.measure}>
                        <strong>{environment.assetCount}</strong>
                      </span>
                    </td>
                    <td className={styles.networkCount}>
                      <span className={styles.measure}>
                        <strong>{environment.networkCount}</strong>
                      </span>
                    </td>
                    <td className={styles.updated}>
                      <time dateTime={environment.updatedAt}>
                        {dateTime(environment.updatedAt)}
                      </time>
                      <details className={styles.mobileDetails}>
                        <summary aria-label={environment.name + " 详情"}>
                          详情
                        </summary>
                        <dl>
                          <dt>资产</dt>
                          <dd>{environment.assetCount}</dd>
                          <dt>网段</dt>
                          <dd>{environment.networkCount}</dd>
                          <dt>更新于</dt>
                          <dd>
                            <time dateTime={environment.updatedAt}>
                              {dateTime(environment.updatedAt)}
                            </time>
                          </dd>
                        </dl>
                      </details>
                    </td>
                    <td className={styles.actions}>
                      <ActionIcon
                        component={Link}
                        to={`/environments/${environment.id}`}
                        aria-label="进入拓扑"
                        title="进入拓扑"
                        variant="subtle"
                        color="gray"
                      >
                        <GitBranch size={17} />
                      </ActionIcon>
                      <ActionIcon
                        component={Link}
                        to={`/environments/${environment.id}?view=assets`}
                        aria-label="查看资产"
                        title="查看资产"
                        variant="subtle"
                        color="gray"
                      >
                        <List size={17} />
                      </ActionIcon>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !environments.error && (
            <Empty
              icon={<Layers3 size={30} />}
              title={query || filter !== "all" ? "没有匹配的环境" : "暂无环境"}
              action={
                canCreate && !query && filter === "all" ? "新建环境" : undefined
              }
              clearFilters={
                query || filter !== "all"
                  ? () => {
                      setQuery("");
                      setFilter("all");
                    }
                  : undefined
              }
              onAction={() => setCreating(true)}
            />
          )
        )}
        <LoadMore list={environments} />
      </div>
      {creating && (
        <CreateEnvironmentDialog onClose={() => setCreating(false)} />
      )}
    </main>
  );
}
