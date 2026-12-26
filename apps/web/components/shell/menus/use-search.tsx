"use client";

import type { shellOptions } from "../state";
import { useRef, useState } from "react";
import { defaultGroups, type CommandGroup } from "@/components/aui/command-menu-clean";
import { FolderOpenIcon } from "@hugeicons/core-free-icons";
import { Icon } from "../common/icons";

export function useShellSearch(options: ReturnType<typeof shellOptions>) {
  const { groups, nav, projects } = options;
  // The search field opens the library's Command Menu over the app; ⌘K does too while the focus is inside the app
  const [search, setSearch] = useState(false);
  const searchBtn = useRef<HTMLButtonElement>(null);
  const closeSearch = () => {
    setSearch(false);
    searchBtn.current?.focus({ preventScroll: true });
  };
  // "Go to" lists the sidebar's own pages and projects; the other groups are the menu's samples
  const goTo: CommandGroup = {
    id: "go",
    label: "Go to",
    commands: [
      ...(groups ? groups.flatMap((g) => g.items) : nav),
      ...(groups ? [] : projects.map((label) => ({ label, icon: FolderOpenIcon }))),
    ].map((item, i) => ({
      id: `go:${i}:${item.label}`,
      label: item.label,
      icon: <Icon icon={item.icon} size={16} />,
    })),
  };
  const commandGroups = defaultGroups.map((g) => (g.id === "go" ? goTo : g));
  return { search, setSearch, searchBtn, closeSearch, commandGroups };
}
