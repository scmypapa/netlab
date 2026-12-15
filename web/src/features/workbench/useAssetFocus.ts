import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "@mantine/hooks";
import type { Asset } from "../../api/client";

type Anchor = { x: number; y: number; scale: number };
type Session = {
  id: string;
  // Keep the first entry point even when paging through other assets.
  trigger: SVGGraphicsElement;
  origin?: Anchor;
  previous?: string | null;
  folded: boolean;
  closing: boolean;
};
export const returnTime = 420;
export function anchorOf(group: SVGGraphicsElement): Anchor | undefined {
  const m = group.querySelector<SVGGElement>("[data-housing]")?.getScreenCTM();
  if (!m || !m.a) return;
  const { x, y } = new DOMPoint(0, -20).matrixTransform(m);
  return { x, y, scale: Math.hypot(m.a, m.b) };
}

// Selection, permission checks and the existing inspector still belong to the
// workbench. This hook only owns the reversible trip from the graph to a detail
// view. Explicit navigation (e.g. switch to flat) keeps the current selection.
export function useAssetFocus(
  picked: string | null | undefined,
  select: (id: string | null | undefined) => void,
  assets: Asset[],
  active: boolean,
) {
  const reduced = useReducedMotion(false, { getInitialValueInEffect: false });
  const [session, setSession] = useState<Session>();
  const restore = useRef<SVGGraphicsElement | null>(null);
  const available =
    session && active && assets.some((a) => a.id === session.id);
  const current = available ? session : undefined;
  useLayoutEffect(() => {
    if (session && !available) {
      setSession(undefined);
      select(session.previous);
    } else if (!session && restore.current) {
      if (restore.current.isConnected)
        restore.current.focus({ preventScroll: true });
      restore.current = null;
    }
  }, [session, available, select]);
  useEffect(() => {
    if (!current?.closing) return;
    const done = () => {
      restore.current = current.trigger;
      select(current.previous);
      setSession(undefined);
    };
    if (reduced) {
      done();
      return;
    }
    const timer = window.setTimeout(done, returnTime);
    return () => clearTimeout(timer);
  }, [current, reduced, select]);
  return {
    current,
    assets,
    open: (id: string, trigger: SVGGraphicsElement) => {
      if (!active || session || !assets.some((a) => a.id === id)) return;
      setSession({
        id,
        trigger,
        origin: anchorOf(trigger),
        previous: picked,
        folded: false,
        closing: false,
      });
      select(id);
    },
    choose: (id: string) => {
      if (
        !current ||
        current.closing ||
        current.id === id ||
        !assets.some((a) => a.id === id)
      )
        return;
      select(id);
      setSession({ ...current, id });
    },
    close: () =>
      setSession((s) => (s && !s.closing ? { ...s, closing: true } : s)),
    fold: () =>
      setSession((s) => (s && !s.closing ? { ...s, folded: !s.folded } : s)),
    leave: () => setSession(undefined),
  };
}

export type AssetFocus = ReturnType<typeof useAssetFocus>;
