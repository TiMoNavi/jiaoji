import { useEffect, useId, useRef, type ReactNode } from "react";
import { tabs, type Tab } from "./navigation";
import { awaitingApplications } from "./overview-model";
import type { Workspace } from "../manage";

const paths = {
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  people:
    "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.3-4 3-6 6.5-6s6.2 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.2.8 3.3 2.7 3.5 5.5",
  live: "M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 19a10 10 0 0 1 0-14M19 5a10 10 0 0 1 0 14",
  settings:
    "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  share: "M12 15V4M8 8l4-4 4 4M5 13v6h14v-6",
  bell: "M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10 21h4",
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12l3 3 5-6",
  calendar: "M5 6h14v14H5zM5 10h14M9 3v4M15 3v4",
  download: "M12 4v11M8 11l4 4 4-4M5 19h14",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
};
export type IconName = keyof typeof paths;

export function Icon({ name, path }: { name?: IconName; path?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={name ? paths[name] : path} />
    </svg>
  );
}

export function ConsoleHeader({ event }: Workspace) {
  return (
    <header className="console-top" id="event-top">
      <a href="/events">我的活动</a>
      <h1 title={event.info.title}>{event.info.title || "还没起名字的活动"}</h1>
      {event.code ? <a href={"/e/" + event.code}>看活动页</a> : <a href="#event-invite">看海报</a>}
    </header>
  );
}

export function ConsoleNav({ route, event, roster, ended }: Workspace) {
  const awaiting = awaitingApplications(event, roster);
  const pending = event.status === "published" ? event.pending_count : 0;
  const identityLabel = awaiting + " 份名单申请" + (ended ? "未核对" : "待核对");
  return (
    <nav className="console-tabs" aria-label="活动管理">
      {(Object.keys(tabs) as Tab[]).map((tab) => (
        <a
          key={tab}
          href={"#event-" + tabs[tab].anchor}
          aria-current={route.tab === tab ? "page" : undefined}
        >
          <Icon name={tab} />
          {tabs[tab].title}
          {tab === "people" && awaiting > 0 ? (
            <span className="roster-badges">
              {pending > 0 && (
                <em aria-label={pending + " 人待审核"} title={pending + " 人待审核"}>
                  {pending > 99 ? "99+" : pending}人<span>待审核</span>
                </em>
              )}
              <em aria-label={identityLabel} title={identityLabel}>
                {awaiting > 99 ? "99+" : awaiting}份<span>{ended ? "未核对" : "待核对"}</span>
              </em>
            </span>
          ) : (
            tab === "people" && pending > 0 && <em aria-label={pending + " 人待审核"}>{pending}</em>
          )}
        </a>
      ))}
    </nav>
  );
}

type SheetProps = { title: string; close: () => void; children: ReactNode; busy?: boolean };
export function Sheet({ title, close, children, busy = false }: SheetProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="console-sheet"
      ref={dialog}
      aria-labelledby={id}
      onCancel={(e) => {
        if (e.currentTarget !== e.target) return;
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <div className="org-stack">
        <header className="org-heading">
          <h2 id={id}>{title}</h2>
          <button className="ap-link" type="button" disabled={busy} onClick={close}>
            关闭
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Detail({ tab, children }: { tab: Tab; children: ReactNode }) {
  return (
    <div className="org-stack console-detail">
      <a className="ap-link" href={"#event-" + tabs[tab].anchor}>
        ← 返回{tabs[tab].title}
      </a>
      {children}
    </div>
  );
}

export function Item({
  label,
  value,
  action = "改",
  href,
}: {
  label: string;
  value: ReactNode;
  action?: string;
  href?: string;
}) {
  const text = (
    <>
      <span>{label}</span>
      <b>{value}</b>
      {href && <i>{action}</i>}
    </>
  );
  return href ? (
    <a className="console-item" href={href}>
      {text}
    </a>
  ) : (
    <div className="console-item">{text}</div>
  );
}

export function Group({
  title,
  hint,
  id,
  children,
}: {
  title: string;
  hint?: ReactNode;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section className="console-group" id={id}>
      <header>
        <h2>{title}</h2>
        {hint && <span>{hint}</span>}
      </header>
      <div className="console-rows">{children}</div>
    </section>
  );
}
