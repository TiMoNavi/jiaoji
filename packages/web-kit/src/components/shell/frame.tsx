"use client";

import type { AppShellProps } from "./contracts";
import { useShellState } from "./state";
import { renderFrame } from "./layout/frame";

export function AppShell(props: AppShellProps) {
  const shell = useShellState(props);
  return renderFrame(shell);
}
