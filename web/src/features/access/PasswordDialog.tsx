import { Button, Modal, PasswordInput } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api/client";
import { ErrorMessage } from "../../foundation/Feedback";

export function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [shown, setShown] = useState<"current" | "new">();
  function reveal(field: "current" | "new", label: string) {
    return {
      visible: shown === field,
      onVisibilityChange: (next: boolean) => setShown(next ? field : undefined),
      visibilityToggleButtonProps: {
        "aria-label": label,
        tabIndex: 0,
        disabled: save.isPending,
        onKeyDown: (event: React.KeyboardEvent) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (!event.repeat) setShown(shown === field ? undefined : field);
        },
      },
    };
  }
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => api.changePassword({ currentPassword, newPassword }),
    onSuccess: () => {
      client.clear();
      window.location.reload();
    },
  });
  return (
    <Modal opened onClose={onClose} title="修改密码" centered size="sm">
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          setShown(undefined);
          save.mutate();
        }}
      >
        <PasswordInput
          label="当前密码"
          readOnly={save.isPending}
          {...reveal("current", "切换当前密码可见性")}
          autoComplete="current-password"
          required
          autoFocus
          value={currentPassword}
          onChange={(event) => setCurrent(event.currentTarget.value)}
        />
        <PasswordInput
          label="新密码"
          description="至少 8 个字符，不超过 72 字节"
          readOnly={save.isPending}
          {...reveal("new", "切换新密码可见性")}
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={72}
          value={newPassword}
          onChange={(event) => setNew(event.currentTarget.value)}
        />
        <ErrorMessage error={save.error} />
        <div className="dialog-actions">
          <Button variant="default" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" loading={save.isPending}>
            保存并重新登录
          </Button>
        </div>
      </form>
    </Modal>
  );
}
