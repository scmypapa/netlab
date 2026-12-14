import { ActionIcon, TextInput } from "@mantine/core";
import { Search, X } from "lucide-react";
import { useRef } from "react";

type Props = {
  label: string;
  value: string;
  onChange: (query: string) => void;
};

// Keep the existing debounced query in the page that owns it. Clearing a
// catalog should neither change the user's current section nor move focus.
export function CatalogSearch({ label, value, onChange }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange("");
    field.current?.focus({ preventScroll: true });
  };
  return (
    <TextInput
      ref={field}
      aria-label={label}
      placeholder={label}
      leftSection={<Search size={16} />}
      leftSectionPointerEvents="none"
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !value || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        clear();
      }}
      rightSection={
        value && (
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label="清空搜索"
            title="清空搜索 (Esc)"
            onClick={clear}
          >
            <X size={16} />
          </ActionIcon>
        )
      }
    />
  );
}
