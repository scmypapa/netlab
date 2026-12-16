import { useEffect, useState } from "react";

type Mode = "flat" | "space" | "room";
type Room = typeof import("./room/RoomView").default;

// Keep the WebGL renderer out of the initial workspace and traffic bundles.
export function useCanvasMode() {
  const [mode, setMode] = useState<Mode>("flat");
  const [Room, setRoom] = useState<Room>();
  const [failed, setFailed] = useState(false);
  const loading = mode === "room" && !Room && !failed;
  useEffect(() => {
    if (!loading) return;
    let active = true;
    import("./room/RoomView").then(
      (module) => {
        if (active) setRoom(() => module.default);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [loading]);
  return {
    mode,
    loading,
    Room: mode === "room" ? Room : undefined,
    failed,
    choose(next: Mode) {
      setFailed(false);
      setMode(next);
    },
  };
}
export type CanvasMode = ReturnType<typeof useCanvasMode>;
