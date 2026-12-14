import { ActionIcon, Avatar, Drawer, Menu } from "@mantine/core";
import { useMediaQuery, useReducedMotion } from "@mantine/hooks";
import {
  Boxes,
  Download,
  KeyRound,
  Layers3,
  LogOut,
  Menu as MenuIcon,
  Moon,
  Server,
  Sun,
  UsersRound,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

type Props = {
  name: string;
  administrator: boolean;
  dark: boolean;
  onToggleTheme: () => void;
  onPassword: () => void;
  onUpdates: () => void;
  onLogout: () => void;
};
const destinations = [
  { path: "/environments", label: "环境", title: "环境", icon: Layers3 },
  { path: "/templates", label: "模板", title: "模板", icon: Boxes },
  {
    path: "/resources",
    label: "资源",
    title: "资源",
    icon: Server,
    admin: true,
  },
  {
    path: "/accounts",
    label: "访问",
    title: "访问管理",
    icon: UsersRound,
    admin: true,
  },
] as const;

// The desktop rail and the phone drawer never mount two navigation trees.
// Only section links belong here. The active workspace owns its local views.
export function Navigation({
  name,
  administrator,
  dark,
  onToggleTheme,
  onPassword,
  onUpdates,
  onLogout,
}: Props) {
  const compact = useMediaQuery("(max-width: 760px)", false, {
    getInitialValueInEffect: false,
  });
  const reduced = useReducedMotion(false, { getInitialValueInEffect: false });
  const [open, setOpen] = useState(false);
  const { pathname, key } = useLocation();
  const region = useId();
  const primary = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = destinations.filter(
    (item) => !("admin" in item) || administrator,
  );
  const current = items.findIndex(
    (item) => pathname === item.path || pathname.startsWith(item.path + "/"),
  );
  const index = current < 0 ? (pathname === "/" ? 0 : -1) : current;
  useEffect(() => setOpen(false), [key]);
  useEffect(() => {
    if (!open || compact) return;
    setOpen(false);
    const rail = primary.current;
    (
      rail?.querySelector<HTMLAnchorElement>('a[aria-current="page"]') ??
      rail?.querySelector<HTMLAnchorElement>("a")
    )?.focus({ preventScroll: true });
  }, [open, compact]);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!compact || !open) return;
    // Close only this layer, even if the sheet has not taken focus yet or
    // reduced motion lets it unmount before the event reaches the workspace.
    function dismiss(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented)
        return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    window.addEventListener("keydown", dismiss, true);
    return () => window.removeEventListener("keydown", dismiss, true);
  }, [open, compact]);
  const navigation = (
    <nav id={region} className="primary-nav" ref={primary} aria-label="主导航">
      {items.map(({ path, label, title, icon: Icon }, i) => (
        <Link
          key={path}
          to={path}
          aria-label={title}
          title={title}
          data-autofocus={index === i ? "true" : undefined}
          aria-current={index === i ? "page" : undefined}
          onClick={(e) => {
            if (compact && !e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey)
              close();
          }}
        >
          <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
          <span>{compact ? title : label}</span>
        </Link>
      ))}
    </nav>
  );
  return (
    <header className="global-header">
      {compact && (
        <button
          ref={trigger}
          className="navigation-trigger"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-controls={open ? region : undefined}
          aria-expanded={open}
          aria-label="打开主导航"
        >
          <MenuIcon size={21} aria-hidden="true" />
        </button>
      )}
      <Link
        to="/environments"
        className="brand"
        aria-label="Netlab 首页"
        title="Netlab"
      >
        <img
          className="brand-mark"
          src="/netlab-icon.png"
          alt=""
          width={34}
          height={34}
        />
        {compact && <span>netlab.</span>}
      </Link>
      {compact ? (
        <Drawer
          position="left"
          size="min(82vw, 288px)"
          opened={open}
          onClose={close}
          title="Netlab"
          classNames={{
            content: "navigation-sheet",
            header: "navigation-title",
            body: "navigation-links",
          }}
          closeButtonProps={{ "aria-label": "关闭主导航" }}
          transitionProps={{ duration: reduced ? 0 : 170 }}
          closeOnEscape={false}
        >
          {navigation}
        </Drawer>
      ) : (
        navigation
      )}
      <div className="global-tools">
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={dark ? "切换日间主题" : "切换夜间主题"}
          onClick={onToggleTheme}
        >
          {dark ? <Sun size={19} /> : <Moon size={19} />}
        </ActionIcon>
        <Menu position={compact ? "bottom-end" : "right-end"} width={204}>
          <Menu.Target>
            <button
              className="profile"
              title={name}
              aria-label={"账号菜单 · " + name}
            >
              <Avatar
                size={compact ? 30 : 34}
                radius="xl"
                bg="#304863"
                c="#eaf1fa"
                aria-hidden="true"
              >
                {Array.from(name)[0]?.toUpperCase()}
              </Avatar>
            </button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label className="profile-name">{name}</Menu.Label>
            <Menu.Item
              leftSection={<KeyRound size={15} />}
              onClick={onPassword}
            >
              修改密码
            </Menu.Item>
            {administrator && (
              <Menu.Item
                leftSection={<Download size={15} />}
                onClick={onUpdates}
              >
                系统更新
              </Menu.Item>
            )}
            {administrator && (
              <Menu.Item
                component={Link}
                to="/accounts"
                leftSection={<UsersRound size={15} />}
              >
                访问管理
              </Menu.Item>
            )}
            <Menu.Divider />
            <Menu.Item leftSection={<LogOut size={15} />} onClick={onLogout}>
              退出登录
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
    </header>
  );
}
