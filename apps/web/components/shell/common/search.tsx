"use client";

import { useControlled } from "./tabs";
import { TextField } from "@/components/aui/text-field-clean";
import { Icon } from "./icons";
import { Search01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { Popover as PopoverItem } from "@/components/aui/popover-clean";

export function SearchField({
  placeholder,
  width = 175,
  value,
  onChange,
}: {
  placeholder: string;
  width?: number;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const [text, setText] = useControlled(value, "", onChange);
  return (
    // The library's Text Field: a search icon in front, × and Esc to clear
    <span className="ui-as-search" style={{ width }}>
      <TextField
        type="search"
        size="sm"
        prefix={<Icon icon={Search01Icon} size={15} />}
        placeholder={placeholder}
        aria-label={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        clearable
        onClear={() => setText("")}
      />
    </span>
  );
}

/**
 * Small floating panel attached to its trigger – the library's Popover, unstyled: the class you pass draws it
 * (ui-as-menu for a menu card, the Filter Menu its own). It sits in the top layer, flips to stay on screen, closes on a
 * click outside, Escape or tabbing out and hands the focus back. `ui-as-popover` stays on it as a marker.
 */
export function Popover({
  open,
  onClose,
  children,
  align = "start",
  side = "bottom",
  className,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: "start" | "end";
  side?: "bottom" | "top" | "right";
  className?: string;
}) {
  return (
    <PopoverItem
      open={open}
      onClose={onClose}
      unstyled
      // To the right, its bottom edge lines up with the trigger's – as the shell's own did
      side={side}
      align={side === "right" ? "end" : align}
      offset={side === "right" ? 12 : 6}
      className={["ui-as-popover", className].filter(Boolean).join(" ")}
    >
      {children}
    </PopoverItem>
  );
}
