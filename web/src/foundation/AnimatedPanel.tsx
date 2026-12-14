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
}: {
  children: ReactNode;
  className: string;
  label: string;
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
        <aside
          className={className}
          aria-label={label}
          aria-hidden={!present}
          inert={!present}
        >
          {children}
        </aside>
      </motion.div>
    </motion.div>
  );
}
