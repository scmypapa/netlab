import { Button, Drawer, Loader, Modal, Progress } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  RefreshCw,
} from "lucide-react";
import { memo, useRef, useEffect, useState } from "react";
import Markdown from "react-markdown";
import { api, type Schema } from "../../api/client";
import { ErrorMessage, Loading } from "../../foundation/Feedback";
import { dateTime } from "../../foundation/format";
import styles from "./UpdatePanel.module.css";

type Phase = Schema<"UpdateActivity">["phase"];
const phases: Record<Phase, string> = {
  queued: "准备更新",
  downloading: "下载发布包",
  installing: "安装更新",
  waiting_operations: "等待当前任务完成",
  updating_nodes: "更新节点",
  restarting: "重启服务",
  succeeded: "更新完成",
  failed: "更新失败",
};
const active = (phase?: Phase) =>
  !!phase && phase !== "succeeded" && phase !== "failed";

export function UpdatePanel({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  // A delayed status refresh must never silently retarget an open confirmation.
  const [decision, setDecision] = useState<{
    from: string;
    to: string;
    retry: boolean;
  }>();
  const query = useQuery({
    queryKey: ["system-update"],
    queryFn: api.updateStatus,
    retry: false,
    refetchInterval: (query) =>
      active(query.state.data?.activity?.phase) || !query.state.data?.checkedAt
        ? 3_000
        : false,
  });
  const update = (data: Schema<"SystemUpdate">) =>
    client.setQueryData(["system-update"], data);
  const check = useMutation({ mutationFn: api.checkUpdate, onSuccess: update });
  const apply = useMutation({
    mutationFn: api.applyUpdate,
    onSuccess: (data) => {
      setDecision(undefined);
      update(data);
    },
  });
  const data = query.data;
  const busy = active(data?.activity?.phase);
  const latest = data?.latest;
  const retryVersion =
    data?.activity?.phase === "failed" ? data.activity.version : undefined;
  const targetVersion = retryVersion ?? latest?.version;
  const failedCheck = Boolean(check.error || data?.checkError || query.error);
  const showTarget = Boolean(
    targetVersion &&
    (retryVersion || data?.available) &&
    targetVersion !== data?.currentVersion,
  );
  const actionable = Boolean(
    data?.canApply &&
    targetVersion &&
    (retryVersion || data.available) &&
    !busy &&
    !query.error &&
    !check.isPending &&
    (!failedCheck || retryVersion),
  );
  const matches =
    decision &&
    data?.currentVersion === decision.from &&
    targetVersion === decision.to &&
    Boolean(retryVersion) === decision.retry;
  function confirm() {
    if (!actionable || !targetVersion || !data) return;
    apply.reset();
    setDecision({
      from: data.currentVersion,
      to: targetVersion,
      retry: Boolean(retryVersion),
    });
  }
  const totalNodes = data?.activity?.totalNodes;
  const completedNodes = data?.activity?.completedNodes;
  const nodeProgress =
    totalNodes !== undefined &&
    totalNodes > 0 &&
    completedNodes !== undefined &&
    completedNodes >= 0 &&
    completedNodes <= totalNodes
      ? (100 * completedNodes) / totalNodes
      : undefined;
  return (
    <>
      <Drawer
        opened
        onClose={onClose}
        position="right"
        size={640}
        title="系统更新"
      >
        <div className={styles.panel}>
          <ErrorMessage error={query.error} />
          {query.isPending ? (
            <Loading />
          ) : (
            data && (
              <>
                <section
                  className={styles.versions}
                  aria-label="软件版本"
                  data-available={showTarget}
                >
                  <div className={styles.version}>
                    <span>当前版本</span>
                    <strong>
                      {data.currentVersion === "dev"
                        ? "开发版本"
                        : data.currentVersion}
                    </strong>
                  </div>
                  {showTarget && (
                    <>
                      <ArrowRight className={styles.upgradeArrow} size={20} />
                      <div className={styles.version}>
                        <span>{retryVersion ? "未完成版本" : "可用更新"}</span>
                        <strong>{targetVersion}</strong>
                      </div>
                    </>
                  )}
                  <Button
                    className={styles.check}
                    variant="default"
                    leftSection={<RefreshCw size={15} />}
                    aria-label="检查更新"
                    title={
                      data.checkedAt
                        ? "上次检查 " + dateTime(data.checkedAt)
                        : undefined
                    }
                    loading={check.isPending}
                    disabled={busy || apply.isPending}
                    onClick={() => check.mutate()}
                  >
                    检查更新
                  </Button>
                  <div className={styles.lastChecked} aria-live="polite">
                    {check.isPending ? (
                      "正在检查…"
                    ) : data.checkedAt && failedCheck ? (
                      <time dateTime={data.checkedAt}>
                        上次检查 {dateTime(data.checkedAt)}
                      </time>
                    ) : !data.checkedAt && !failedCheck ? (
                      "正在读取发布信息"
                    ) : null}
                  </div>
                  {!data.available &&
                    !failedCheck &&
                    !check.isPending &&
                    !busy &&
                    !retryVersion &&
                    data.currentVersion !== "dev" &&
                    latest && (
                      <span className={styles.current}>
                        <Check size={15} />
                        已是最新版本
                      </span>
                    )}
                  {data.available &&
                    data.canApply &&
                    latest &&
                    !retryVersion && (
                      <Button
                        className={styles.apply}
                        leftSection={<Download size={15} />}
                        disabled={!actionable}
                        onClick={confirm}
                      >
                        更新到 {latest?.version}
                      </Button>
                    )}
                </section>
                <ErrorMessage
                  error={
                    check.error ??
                    (data.checkError ? new Error(data.checkError) : null)
                  }
                />
                {data.activity && (
                  <section
                    className={styles.activity}
                    aria-label="更新进度"
                    aria-live="polite"
                    data-phase={data.activity.phase}
                  >
                    <header>
                      {busy ? (
                        <Loader
                          size={16}
                          aria-label={phases[data.activity.phase]}
                        />
                      ) : data.activity.phase === "failed" ? (
                        <CircleAlert size={17} />
                      ) : (
                        <Check size={17} />
                      )}
                      <strong>{phases[data.activity.phase]}</strong>
                      <span>{data.activity.version}</span>
                    </header>
                    {data.activity.phase === "updating_nodes" && (
                      <div className={styles.nodeProgress}>
                        <span>
                          {data.activity.nodeName}
                          {nodeProgress !== undefined &&
                            ` · ${completedNodes}/${totalNodes}`}
                        </span>
                        {nodeProgress !== undefined && (
                          <Progress value={nodeProgress} size={3} />
                        )}
                      </div>
                    )}
                    {data.activity.error && (
                      <ErrorMessage error={new Error(data.activity.error)} />
                    )}
                    {retryVersion && data.canApply && (
                      <Button
                        size="xs"
                        disabled={!actionable}
                        onClick={confirm}
                      >
                        继续更新 {retryVersion}
                      </Button>
                    )}
                  </section>
                )}
                {latest && (
                  <section className={styles.release}>
                    <header>
                      <h2>{latest.name || latest.version}</h2>
                      <time dateTime={latest.publishedAt}>
                        {dateTime(latest.publishedAt)}
                      </time>
                    </header>
                    <ReleaseNotes notes={latest.notes} />
                  </section>
                )}
              </>
            )
          )}
        </div>
      </Drawer>
      <Modal
        opened={Boolean(decision)}
        onClose={() => !apply.isPending && setDecision(undefined)}
        title={"更新到 " + (decision?.to ?? "")}
        centered
      >
        <p>服务将短暂重启。已运行的资产和数据保持不变。</p>
        {decision && (!matches || !actionable) && !apply.isPending && (
          <p role="alert" className={styles.changed}>
            版本或更新状态已变化。请取消后重新核对。
          </p>
        )}
        <ErrorMessage error={apply.error} />
        <div className={styles.confirm}>
          <Button
            variant="default"
            disabled={apply.isPending}
            onClick={() => setDecision(undefined)}
          >
            取消
          </Button>
          <Button
            loading={apply.isPending}
            disabled={!matches || !actionable}
            onClick={() => {
              if (decision && matches && actionable && !apply.isPending)
                apply.mutate(decision.to);
            }}
          >
            开始更新
          </Button>
        </div>
      </Modal>
    </>
  );
}

const ReleaseNotes = memo(function ReleaseNotes({ notes }: { notes: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [outline, setOutline] = useState<string[]>([]);
  useEffect(() => {
    const headings = host.current?.querySelectorAll("h1,h2,h3");
    setOutline(
      headings && headings.length > 1 && notes.length > 480
        ? Array.from(headings, (h) => h.textContent ?? "")
        : [],
    );
  }, [notes]);
  function jump(index: number) {
    const target =
      host.current?.querySelectorAll<HTMLElement>("h1,h2,h3")[index];
    if (!target) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <>
      {outline.length > 0 && (
        <div className={styles.outline} role="group" aria-label="发布说明目录">
          {outline.map(
            (title, index) =>
              title && (
                <button key={index} type="button" onClick={() => jump(index)}>
                  {title}
                </button>
              ),
          )}
        </div>
      )}
      <div className={styles.notes} ref={host}>
        <Markdown
          components={{
            a: ({ children, ...props }) => (
              <a {...props} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ),
            img: ({ alt }) => <span>{alt}</span>,
          }}
        >
          {notes}
        </Markdown>
      </div>
    </>
  );
});
