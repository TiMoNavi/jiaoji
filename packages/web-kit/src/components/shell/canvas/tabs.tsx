"use client";

import type { OpenTab, WorkArea, WorkAreaState } from "./types";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Skeleton } from "../common/feedback";
import { Icon } from "../common/icons";
import { fileOutline } from "./glyphs";
import {
  Cancel01Icon,
  DashboardSquare02Icon,
  Globe02Icon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { shortCount } from "../layout/limits";
import { rove } from "../common/tabs";

/** What a tab shows: its glyph, name and count */
const tabFace = (
  s: WorkAreaState,
  t: OpenTab,
): { title: string; label?: ReactNode; glyph: ReactNode; count?: number } => {
  if (t.artifact !== undefined)
    return s.loading
      ? {
          title: "Loading",
          label: <Skeleton width={72} height={8} />,
          glyph: <Skeleton width={14} height={14} radius={4} />,
        }
      : { title: t.artifact, glyph: <Icon icon={fileOutline(t.artifact)} size={14} /> };
  if (t.page !== undefined) {
    const p = s.page(t.page);
    return {
      title: p?.title ?? t.page,
      label: p?.label,
      glyph: <Icon icon={p?.icon ?? DashboardSquare02Icon} size={14} />,
      count: p?.count,
    };
  }
  return { title: "New tab", glyph: <Icon icon={Globe02Icon} size={14} /> };
};

function useTabControls(ws: WorkArea) {
  const s = ws.state;
  const list = useRef<HTMLDivElement>(null);
  const keys = s.tabs.map((t) => t.key);
  const active = s.active ?? "";
  const focus = (key: string) =>
    window.setTimeout(() =>
      list.current
        ?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(key)}"]`)
        ?.focus({ preventScroll: true }),
    );
  const close = (key: string, refocus: boolean) => {
    const at = keys.indexOf(key);
    const rest = keys.filter((k) => k !== key);
    const next = key === active ? rest[Math.min(at, rest.length - 1)] : active;
    s.close(key);
    // The focus goes to the tab that comes to the front; with none left the shell moves it to its open button
    if (refocus && next) focus(next);
  };
  return { s, list, keys, active, focus, close };
}

type TabControls = ReturnType<typeof useTabControls>;

function useScrollTabs({ list, active, keys }: TabControls) {
  // A newly opened tab scrolls into sight in the strip – never the page
  useEffect(() => {
    const strip = list.current;
    const tab = strip?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(active)}"]`);
    if (!strip || !tab) return;
    const box = (tab.closest<HTMLElement>(".ui-asw-ptab-wrap") ?? tab).getBoundingClientRect();
    const view = strip.getBoundingClientRect();
    if (box.left < view.left) strip.scrollLeft -= view.left - box.left + 8;
    else if (box.right > view.right - 16) strip.scrollLeft += box.right - view.right + 24;
  }, [active, keys.length]);
  // The end of the strip fades out only while more tabs wait behind it
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const strip = list.current;
    if (!strip) return;
    const measure = () => setMore(strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(strip);
    strip.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      strip.removeEventListener("scroll", measure);
    };
  }, [keys.length]);
  return more;
}

function renderTab({ s, active, close }: TabControls, t: OpenTab, i: number) {
  const face = tabFace(s, t);
  const on = t.key === active;
  return (
    <span key={t.key} className="ui-asw-ptab-wrap" data-on={on || undefined}>
      <button
        type="button"
        role="tab"
        id={`${s.uid}-tab-${i}`}
        aria-controls={on ? `${s.uid}-pane-${i}` : undefined}
        className="ui-asw-ptab"
        data-tab={t.key}
        aria-selected={on}
        aria-keyshortcuts="Delete"
        tabIndex={on ? 0 : -1}
        title={face.title}
        onClick={() => s.select(t.key)}
      >
        {face.glyph}
        <span className="ui-asw-ptab__name" dir="auto">
          {face.label ?? face.title}
        </span>
        {!!face.count && <span className="ui-asw-ptab__count">{shortCount(face.count)}</span>}
      </button>
      <button
        type="button"
        className="ui-asw-ptab__close"
        tabIndex={-1}
        aria-label={`Close ${face.title}`}
        onClick={() => close(t.key, false)}
      >
        <Icon icon={Cancel01Icon} size={10} stroke={2.2} />
      </button>
    </span>
  );
}

function renderNewTab({ s, focus }: TabControls) {
  if (s.newTab === false) return null;
  return (
    <button
      type="button"
      className="ui-asw-ptab-new"
      aria-label="New tab"
      title="New tab"
      onClick={(e) => {
        const key = s.openNew();
        // From the keyboard the focus follows to the new tab; a click leaves it where it is
        if (e.detail === 0) focus(key);
      }}
    >
      <Icon icon={PlusSignIcon} size={14} />
    </button>
  );
}

export function WorkAreaTabs({ ws, label }: { ws: WorkArea; label: string }) {
  const controls = useTabControls(ws);
  const more = useScrollTabs(controls);
  const { list, s, keys, active, focus, close } = controls;
  return (
    <div className="ui-asw-bar">
      <div
        ref={list}
        className="ui-asw-ptabs"
        role="tablist"
        aria-label={label}
        data-more={more || undefined}
        onKeyDown={(e) => {
          const at = (document.activeElement as HTMLElement | null)?.dataset.tab ?? active;
          if (e.key === "Delete" || e.key === "Backspace") {
            e.preventDefault();
            return close(at, true);
          }
          rove(e, keys, at, (key) => {
            s.select(key);
            focus(key);
          });
        }}
      >
        {s.tabs.map((tab, index) => renderTab(controls, tab, index))}
      </div>
      {renderNewTab(controls)}
    </div>
  );
}
