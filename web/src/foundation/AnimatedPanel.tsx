import { useMediaQuery, useReducedMotion } from "@mantine/hooks";
import { motion, useIsPresent } from "motion/react";
import type { ReactNode } from "react";
import styles from "./AnimatedPanel.module.css";

export const workspaceMotionDuration = 180;

/** Presence owns exit timing; business selection remains the only open/close state. */
export function AnimatedPanel({
  children,
  className,
  label,
  docked = false,
}: {
  children: ReactNode;
  className: string;
  label: string;
  docked?: boolean;
}) {
  const present = useIsPresent();
  const stacked = useMediaQuery("(max-width: 760px)", false, {
    getInitialValueInEffect: false,
  });
  const dimension = stacked ? "height" : "width";
  const reducedMotion = useReducedMotion(false, {
    getInitialValueInEffect: false,
  });
  const transition = {
    duration: reducedMotion
      ? 0
      : present
        ? workspaceMotionDuration / 1000
        : 0.16,
    ease: "easeOut" as const,
  };
  // A desktop canvas fits its new bounds once; changing the panel width every
  // frame would relayout both spatial and flat topologies during the slide.
  const slide =
    useMediaQuery("(min-width: 1050px)", false, {
      getInitialValueInEffect: false,
    }) && docked;
  const panel = (
    <aside
      className={className}
      aria-label={label}
      aria-hidden={!present}
      inert={!present}
    >
      {children}
    </aside>
  );
  if (slide)
    return (
      <motion.div
        className={styles.slot}
        style={
          present
            ? undefined
            : { position: "absolute", right: 0, top: 0, bottom: 0 }
        }
        initial={reducedMotion ? false : { opacity: 0, x: 32 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 32 }}
        transition={{
          duration: reducedMotion ? 0 : present ? 0.38 : 0.28,
          ease: [0.22, 0.7, 0.23, 1],
        }}
      >
        <div className={styles.spacing}>{panel}</div>
      </motion.div>
    );
  return (
    <motion.div
      className={styles.slot}
      initial={reducedMotion ? false : { opacity: 0, [dimension]: 0 }}
      animate={{ opacity: 1, width: stacked ? "100%" : "auto", height: "auto" }}
      exit={{ opacity: 0, [dimension]: 0 }}
      transition={{
        ...transition,
        [dimension]: { duration: reducedMotion ? 0 : 0.1, ease: "easeOut" },
      }}
    >
      <motion.div
        className={styles.spacing}
        initial={reducedMotion ? false : { x: 8 }}
        animate={{ x: 0 }}
        exit={{ x: reducedMotion ? 0 : 8 }}
        transition={transition}
      >
        {panel}
      </motion.div>
    </motion.div>
  );
}
