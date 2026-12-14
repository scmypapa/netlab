import {
  Button,
  PasswordInput,
  TextInput,
  useComputedColorScheme,
  useMantineColorScheme,
} from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigation } from "./Navigation";
import { lazy, Suspense, useEffect, useState, useRef } from "react";
import { Route, Routes, useMatch } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { ErrorMessage, Loading } from "../foundation/Feedback";
import { CatalogSymbols, EntryIllustration } from "../foundation/CatalogMark";
import { EnvironmentsPage } from "../features/environments/EnvironmentsPage";
import { PasswordDialog } from "../features/access/PasswordDialog";
const TemplatesPage = lazy(() =>
  import("../features/templates/TemplatesPage").then((module) => ({
    default: module.TemplatesPage,
  })),
);
const NodesPage = lazy(() =>
  import("../features/nodes/NodesPage").then((module) => ({
    default: module.NodesPage,
  })),
);
const WorkbenchPage = lazy(() =>
  import("../features/workbench/WorkbenchPage").then((module) => ({
    default: module.WorkbenchPage,
  })),
);
const ConsolePage = lazy(() => import("../features/workbench/ConsolePage"));
const AccountsPage = lazy(() =>
  import("../features/access/AccountsPage").then((module) => ({
    default: module.AccountsPage,
  })),
);
const UpdatePanel = lazy(() =>
  import("../features/system/UpdatePanel").then((module) => ({
    default: module.UpdatePanel,
  })),
);

export function App() {
  const consoleRoute = useMatch("/environments/:id/console/:assetId/:kind");
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const identity = useQuery({ queryKey: ["identity"], queryFn: api.identity });
  const scheme = useComputedColorScheme("light");
  const { setColorScheme } = useMantineColorScheme();
  const client = useQueryClient();
  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      client.clear();
      void identity.refetch();
    },
  });
  if (identity.isPending) return <Loading />;
  if (identity.error instanceof ApiError && identity.error.status === 401)
    return <Login />;
  if (identity.error)
    return (
      <div className="login-shell">
        <ErrorMessage error={identity.error} />
        <Button variant="default" onClick={() => void identity.refetch()}>
          重新连接
        </Button>
      </div>
    );
  if (consoleRoute)
    return (
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route
            path="/environments/:id/console/:assetId/:kind"
            element={<ConsolePage />}
          />
        </Routes>
      </Suspense>
    );
  return (
    <div className="app-shell">
      <CatalogSymbols />
      <Navigation
        name={identity.data?.name ?? ""}
        administrator={!!identity.data?.administrator}
        dark={scheme === "dark"}
        onToggleTheme={() =>
          setColorScheme(scheme === "dark" ? "light" : "dark")
        }
        onPassword={() => setPasswordOpen(true)}
        onUpdates={() => setUpdatesOpen(true)}
        onLogout={() => logout.mutate()}
      />
      <Suspense fallback={null}>
        {passwordOpen && (
          <PasswordDialog onClose={() => setPasswordOpen(false)} />
        )}
        {identity.data?.administrator && updatesOpen && (
          <UpdatePanel onClose={() => setUpdatesOpen(false)} />
        )}
      </Suspense>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/environments/:id" element={<WorkbenchPage />} />
          <Route path="/templates" element={<TemplatesPage />} />
          <Route path="/resources" element={<NodesPage />} />
          <Route path="/resources/storage" element={<NodesPage />} />
          <Route path="/resources/performance" element={<NodesPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="*" element={<EnvironmentsPage />} />
        </Routes>
      </Suspense>
    </div>
  );
}

function Login() {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [caps, setCaps] = useState(false);
  const [visible, setVisible] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const watchCaps = (event: React.KeyboardEvent) =>
    setCaps(event.getModifierState("CapsLock"));
  const client = useQueryClient();
  useEffect(() => {
    const business = {
      predicate: (query: { queryKey: readonly unknown[] }) =>
        query.queryKey[0] !== "identity",
    };
    void client.cancelQueries(business);
    client.removeQueries(business);
  }, [client]);
  const login = useMutation({
    mutationFn: () => api.login(name, password),
    onError: () => {
      window.requestAnimationFrame(() => input.current?.focus());
    },
    onSuccess: async (identity) => {
      await client.cancelQueries();
      client.removeQueries({
        predicate: (query) => query.queryKey[0] !== "identity",
      });
      client.setQueryData(["identity"], identity);
    },
  });
  return (
    <main className="login-shell">
      <CatalogSymbols />
      <EntryIllustration />
      <form
        className="login-form"
        aria-busy={login.isPending}
        onSubmit={(event) => {
          event.preventDefault();
          if (login.isPending) return;
          setVisible(false);
          login.mutate();
        }}
      >
        <div className="login-brand">
          <img src="/netlab-icon.png" alt="" width={44} height={44} />
          <h1>登录 Netlab</h1>
        </div>
        <TextInput
          label="账号"
          autoComplete="username"
          value={name}
          readOnly={login.isPending}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            if (login.isError) login.reset();
            setName(event.currentTarget.value);
          }}
          required
        />
        <PasswordInput
          label="密码"
          ref={input}
          visible={visible}
          onVisibilityChange={setVisible}
          visibilityToggleButtonProps={{
            "aria-label": visible ? "隐藏密码" : "显示密码",
            tabIndex: 0,
            disabled: login.isPending,
            onKeyDown: (event: React.KeyboardEvent) => {
              // Mantine handles Space, but not Enter, on this icon.
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (!event.repeat) setVisible((value) => !value);
            },
          }}
          readOnly={login.isPending}
          description={caps ? "大写锁定已开启" : undefined}
          onKeyDown={watchCaps}
          onKeyUp={watchCaps}
          onBlur={() => setCaps(false)}
          autoComplete="current-password"
          value={password}
          onChange={(event) => {
            if (login.isError) login.reset();
            setPassword(event.currentTarget.value);
          }}
          required
        />
        <ErrorMessage error={login.error} />
        <Button fullWidth type="submit" loading={login.isPending}>
          登录
        </Button>
      </form>
    </main>
  );
}
