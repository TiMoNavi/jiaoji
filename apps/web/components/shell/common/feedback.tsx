"use client";

import { type ReactNode, useEffect, useState } from "react";
import { Icon } from "./icons";
import { File02Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { EmptyState as EmptyStateItem } from "@/components/aui/empty-state-clean";
import { Spinner as SpinnerItem } from "@/components/aui/spinner-clean";
import { Loading as LoadingItem, Skeleton as SkeletonItem } from "@/components/aui/skeleton-clean";

/** Short confirmation at the bottom of the main area – "Saved to Reports" */
export function useToast() {
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);
  const show = (text: string) => setToast({ id: Date.now(), text });
  const node = toast ? (
    <div key={toast.id} className="ui-as-toast" role="status">
      <Icon icon={Tick02Icon} size={14} />
      <span className="ui-as-toast__text">{toast.text}</span>
    </div>
  ) : null;
  return [node, show] as const;
}

/** A section's head: a small uppercase title (with an optional count), then its tabs and tools */
export function SectionHead({
  title,
  count,
  left,
  right,
}: {
  title: string;
  count?: number;
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="ui-as-section-head" data-inline={!left || undefined}>
      <h2 className="ui-as-section-head__title">
        {title}
        {count != null && <span className="ui-as-section-head__count">{count}</span>}
      </h2>
      {(left || right) && (
        <div className="ui-as-toolbar">
          <div className="ui-as-toolbar__left">{left}</div>
          <div className="ui-as-toolbar__right">{right}</div>
        </div>
      )}
    </div>
  );
}

/** The library's Empty State. `bare`: without the frame – the page's only content, e.g. inside .ui-as-center */
export function EmptyState({
  title,
  text,
  action,
  icon = File02Icon,
  bare,
}: {
  title: string;
  text: string;
  action?: ReactNode;
  icon?: IconSvgElement;
  tall?: boolean;
  bare?: boolean;
}) {
  return (
    <EmptyStateItem
      className="ui-as-empty"
      title={title}
      text={text}
      action={action}
      icon={icon}
      bare={bare}
    />
  );
}

/* ---------- Loading: one spinner, one skeleton for every screen ---------- */

/**
 * A small spinner – the library's Spinner: an arc on a faint ring in the text color, for something that works right
 * now (a run, a check, a connect). With `label` it is announced as a status; without it stays silent next to text
 * that says what happens. `className` lets a screen size or color it in place.
 */
export function Spinner({
  size = 14,
  label,
  className,
}: {
  size?: number;
  label?: string;
  className?: string;
}) {
  return (
    <SpinnerItem
      size={size}
      label={label}
      className={["ui-as-spin", className].filter(Boolean).join(" ")}
    />
  );
}

/**
 * A gray placeholder for text or a shape while the page's data loads – the library's Skeleton; a soft sheen sweeps
 * across it. Give it the size of what it stands in for, so nothing jumps when the data lands.
 */
export function Skeleton({
  width = "100%",
  height = 12,
  radius,
  className,
}: {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
}) {
  return (
    <SkeletonItem
      width={width}
      height={height}
      radius={radius}
      className={["ui-as-skel", className].filter(Boolean).join(" ")}
    />
  );
}

/**
 * Wraps the skeletons that stand in for one area – the library's Loading: role="status", aria-busy, fades in a beat
 * late. Pass the real layout's class as `className`, so the grid or list is the same one.
 */
export function Loading({
  label = "Loading",
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <LoadingItem label={label} className={["ui-as-loading", className].filter(Boolean).join(" ")}>
      {children}
    </LoadingItem>
  );
}
