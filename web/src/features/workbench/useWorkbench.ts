import { randomUUID } from "../../foundation/id";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  api,
  ApiError,
  type EnvironmentSpec,
  type Schema,
} from "../../api/client";
import { useDebouncedValue } from "@mantine/hooks";
import { useCursorList } from "../../foundation/useCursorList";

export function useWorkbench(id: string) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [observing, setObserving] = useState<string>();
  const [spec, setSpec] = useState<EnvironmentSpec>({
    assets: [],
    networks: [],
  });
  const [templateSearch, setTemplateSearch] = useState("");
  const [search] = useDebouncedValue(templateSearch, 250);
  const environment = useQuery({
    queryKey: ["environment", id],
    queryFn: ({ signal }) => api.environment(id, signal),
  });
  const state = useQuery({
    queryKey: ["state", id],
    queryFn: ({ signal }) => api.state(id, signal),
    // Event streams are a refresh signal, not a prerequisite for the first read.
    enabled: observing === id || Boolean(environment.data?.appliedSpec),
    refetchInterval: ({ state: { data, error } }) => {
      if (error instanceof ApiError && [401, 403, 404].includes(error.status))
        return false;
      const op = data?.operation;
      if (
        data?.id !== id ||
        !op ||
        (op.environmentId && op.environmentId !== id)
      )
        return false;
      // A 202 can precede planning. There is deliberately no stopProgress in
      // that window, and the event stream can be disconnected. Read only this
      // environment; never turn a stale response into another control request.
      if (
        (op.kind === "stop" || op.kind === "change") &&
        (op.state === "queued" || op.state === "running")
      )
        return 2500;
      return op.kind === "stop" &&
        op.id === data.stopProgress?.operationId &&
        data.stopProgress.pendingAssetIds.length
        ? 15000
        : false;
    },
  });
  const services = useQuery({
    queryKey: ["services", id],
    queryFn: ({ signal }) => api.services(id, signal),
    enabled: Boolean(environment.data?.appliedSpec),
  });
  const catalog = useCursorList(
    ["templates", "picker", { search }],
    (page) => api.templates({ ...page, search }),
    {
      refetchInterval: (items) =>
        items.some((template) => template.state === "importing") ? 2500 : false,
    },
  );
  const currentSpec = editing
    ? spec
    : (environment.data?.appliedSpec ?? environment.data?.spec);
  const ids = [
    ...new Set(currentSpec?.assets.map((asset) => asset.templateId) ?? []),
  ].sort();
  const usedTemplates = useCursorList(
    ["templates", "used", ids],
    (page) => api.templates({ ...page, ids }),
    { enabled: ids.length > 0 },
  );
  useEffect(() => {
    if (
      usedTemplates.hasNextPage &&
      !usedTemplates.isFetchingNextPage &&
      !usedTemplates.isFetchNextPageError
    )
      void usedTemplates.fetchNextPage();
  }, [
    usedTemplates.hasNextPage,
    usedTemplates.isFetchingNextPage,
    usedTemplates.isFetchNextPageError,
    usedTemplates.fetchNextPage,
  ]);
  const templateData = useMemo(
    () => [
      ...new Map(
        [...(catalog.data ?? []), ...(usedTemplates.data ?? [])].map((item) => [
          item.id,
          item,
        ]),
      ).values(),
    ],
    [catalog.data, usedTemplates.data],
  );
  const templates = {
    ...catalog,
    data: templateData,
    error: usedTemplates.error ?? catalog.error,
  };
  const operations = useCursorList(["operations", id], (page) =>
    api.operations(id, page),
  );
  useEffect(() => {
    const events = api.events(id);
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    let operationChanged = false;
    let resourcesChanged = false;
    const refreshState = (event?: Event) => {
      if (event?.type.startsWith("operation.")) {
        operationChanged = true;
        const phase =
          event instanceof MessageEvent && event.data
            ? (JSON.parse(event.data) as { phase?: string }).phase
            : undefined;
        resourcesChanged ||=
          event.type !== "operation.progress" ||
          phase === "complete" ||
          phase === "rolled-back";
      }
      scheduled ??= setTimeout(() => {
        scheduled = undefined;
        void client.invalidateQueries({ queryKey: ["state", id] });
        if (operationChanged) {
          operationChanged = false;
          void client.invalidateQueries({ queryKey: ["operations", id] });
        }
        if (resourcesChanged) {
          resourcesChanged = false;
          void client.invalidateQueries({ queryKey: ["services", id] });
          void client.invalidateQueries({ queryKey: ["vpn-access", id] });
          void client.invalidateQueries({ queryKey: ["recovery-points", id] });
          void client.invalidateQueries({ queryKey: ["environments"] });
        }
      }, 100);
    };
    events.onopen = () => {
      setObserving(id);
      refreshState();
    };
    events.onerror = () =>
      setObserving((current) => (current === id ? undefined : current));
    events.addEventListener("runtime.changed", refreshState);
    events.addEventListener("security.changed", () => {
      void client.invalidateQueries({ queryKey: ["security", id] });
    });
    for (const kind of [
      "operation.progress",
      "operation.succeeded",
      "operation.failed",
      "operation.partially_applied",
    ])
      events.addEventListener(kind, refreshState);
    return () => {
      clearTimeout(scheduled);
      events.close();
    };
  }, [client, id]);
  const [baseRevision, setBaseRevision] = useState(0);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["environment", id] });
    void client.invalidateQueries({ queryKey: ["state", id] });
    void client.invalidateQueries({ queryKey: ["operations", id] });
    void client.invalidateQueries({ queryKey: ["services", id] });
    void client.invalidateQueries({ queryKey: ["vpn-access", id] });
    void client.invalidateQueries({ queryKey: ["environments"] });
  };
  useEffect(() => {
    if (
      state.data &&
      environment.data &&
      (state.data.revision !== environment.data.revision ||
        state.data.status !== environment.data.status)
    ) {
      void client.invalidateQueries({ queryKey: ["environment", id] });
      void client.invalidateQueries({ queryKey: ["services", id] });
      void client.invalidateQueries({ queryKey: ["vpn-access", id] });
    }
  }, [
    state.data?.status,
    state.data?.revision,
    environment.data?.status,
    environment.data?.revision,
    client,
    id,
  ]);
  const beginEdit = () => {
    if (environment.data) {
      setSpec(
        structuredClone(environment.data.draft?.spec ?? environment.data.spec),
      );
      setBaseRevision(
        environment.data.draft?.baseRevision ?? environment.data.revision,
      );
      setEditing(true);
    }
  };
  const saveDraft = useMutation({
    mutationFn: () => api.saveDraft(id, { baseRevision, spec }),
    onSuccess: () => {
      setEditing(false);
      refresh();
    },
  });
  const discard = useMutation({
    mutationFn: () => api.discardDraft(id),
    onSuccess: () => {
      setEditing(false);
      refresh();
    },
  });
  const preview = useMutation({
    mutationFn: async () => {
      const result = await api.preview(id, {
        expectedRevision: baseRevision,
        spec,
        apply: false,
      });
      if (result.revision !== baseRevision)
        throw new Error("环境已更新，请先比较草稿与当前配置");
      return { ...result, spec };
    },
  });
  const apply = useMutation({
    mutationFn: async () => {
      if (
        !preview.data?.changes.length ||
        preview.data.spec !== spec ||
        baseRevision !== environment.data?.revision ||
        (state.data && state.data.revision !== baseRevision)
      )
        throw new Error("环境或草稿已更新，请重新确认");
      return api
        .apply(id, {
          expectedRevision: baseRevision,
          expectedImpactId: preview.data.impactId,
          spec: preview.data.spec,
          apply: true,
          clientRequestId: randomUUID(),
        })
        .catch((error) => {
          if (error instanceof ApiError && error.status === 409) {
            refresh();
            throw new ApiError(409, "影响范围已变化，请重新预览");
          }
          throw error;
        });
    },
    onSuccess: () => {
      setEditing(false);
      preview.reset();
      refresh();
    },
  });
  const action = useMutation({
    mutationFn: ({
      action: value,
      assetId,
      resetVolumes,
    }: {
      action: Schema<"ActionRequest">["action"];
      assetId?: string;
      resetVolumes?: boolean;
    }) => {
      const body = {
        action: value,
        resetVolumes: resetVolumes ?? false,
        expectedRevision: environment.data!.revision,
        clientRequestId: randomUUID(),
      };
      return assetId
        ? api.assetAction(id, assetId, body)
        : api.action(id, body);
    },
    onSuccess: refresh,
  });
  const saveView = useMutation({
    scope: { id: `view-${id}` },
    mutationFn: (view: Schema<"CanvasView">) => api.saveView(id, view),
    onMutate: (view) =>
      client.setQueryData(
        ["environment", id],
        (value: typeof environment.data) => value && { ...value, view },
      ),
  });
  const retry = useMutation({
    mutationFn: ({
      operationId,
      expectedAssetIds,
    }: {
      operationId: string;
      expectedAssetIds?: string[];
    }) =>
      expectedAssetIds
        ? api.retryStop(operationId, { expectedAssetIds })
        : api.retryOperation(operationId),
    onSettled: async () => {
      // Keep the retry control locked until the current scope has been read again.
      await Promise.all([
        client.invalidateQueries({ queryKey: ["state", id] }),
        client.invalidateQueries({ queryKey: ["operations", id] }),
        client.invalidateQueries({ queryKey: ["environment", id] }),
      ]);
    },
  });
  const exposeService = useMutation({
    mutationFn: ({
      assetId,
      ...body
    }: Omit<Schema<"CreateService">, "expectedRevision" | "clientRequestId"> & {
      assetId: string;
    }) =>
      api.exposeService(id, assetId, {
        ...body,
        expectedRevision: environment.data!.revision,
        clientRequestId: randomUUID(),
      }),
    onSuccess: refresh,
  });
  const revokeService = useMutation({
    mutationFn: (serviceId: string) =>
      api.revokeService(
        id,
        serviceId,
        environment.data!.revision,
        randomUUID(),
      ),
    onSuccess: refresh,
  });
  return {
    environment,
    state,
    services,
    templates,
    templateSearch,
    setTemplateSearch,
    operations,
    editing,
    setEditing,
    beginEdit,
    spec,
    setSpec,
    saveDraft,
    discard,
    preview,
    apply,
    action,
    retry,
    exposeService,
    revokeService,
    saveView,
    refresh,
  };
}
