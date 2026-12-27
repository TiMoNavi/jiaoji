import { useState } from "react";
import { ChevronRight, Check, LockKeyhole, Users, X } from "lucide-react";
import { errorText } from "@jiaoji/api-client";
import type { EventNeed, NeedVisibility } from "@jiaoji/schema";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { canRecruit } from "./choices";
import type { Desk } from "./deck";
import { NeedManager } from "./editor";
import { Filters } from "./filters";
import type { InboxProps } from "./mail";
import { activeNeeds, initialNeed, saveNeed } from "./needs";
import { Permission } from "./consent";
import { QuietDialog } from "./quiet";
import { discoverLink, type Route } from "./route";

type Settings = { desk: Desk };
type Choice = { route: Route; select: (route: Route) => void };
function Mode({ route, select }: Choice) {
  const interest = route.direction === "interest";
  const setMode = (direction?: string) => select({ ...route, direction, kind: "person" });
  return (
    <section>
      <h3>按什么推荐</h3>
      <div className="jd-chips">
        <button aria-pressed={!interest} onClick={() => setMode()}>
          和我互补
        </button>
        <button aria-pressed={interest} onClick={() => setMode("interest")}>
          兴趣相同
        </button>
      </div>
    </section>
  );
}

function Only({ route, select }: Choice) {
  const toggle = (key: "checkedIn" | "unteamed") =>
    select({
      ...route,
      [key]: !route[key] || undefined,
      kind: route.via === "team" ? undefined : "person",
    });
  return (
    <section>
      <h3>只看</h3>
      <div className="jd-chips">
        <button aria-pressed={!!route.checkedIn} onClick={() => toggle("checkedIn")}>
          已签到
        </button>
        <button aria-pressed={!!route.unteamed} onClick={() => toggle("unteamed")}>
          还没组队
        </button>
      </div>
    </section>
  );
}

function NeedScope({ desk, item }: Settings & { item: EventNeed }) {
  const [busy, wait] = useState(false);
  const [error, notice] = useState("");
  const visible = item.visibility === "members";
  const active = desk.page.needs?.writable;
  async function set(visibility: NeedVisibility) {
    if (!active || item.visibility === visibility || busy) return;
    wait(true);
    notice("");
    try {
      const draft = initialNeed(visibility, item);
      await saveNeed(desk.event, { ...draft, visibility });
      await desk.refresh();
    } catch (error) {
      wait(false);
      notice(errorText(error));
    }
  }
  return (
    <div className="jd-need-row">
      <strong>{item.text}</strong>
      <div className="jd-chips">
        <button aria-pressed={visible} disabled={busy || !active} onClick={() => set("members")}>
          <Users size={14} />
          同场的人能看到
        </button>
        <button
          aria-pressed={!visible}
          disabled={busy || !active}
          onClick={() => set("recommendation_only")}
        >
          <LockKeyhole size={14} />
          只给推荐用
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Needs({ desk, edit }: Settings & { edit: () => void }) {
  const needs = desk.page.needs;
  const items = activeNeeds(needs?.items ?? []);
  return (
    <section>
      <h3>这场我想找</h3>
      {items.map((item) => (
        <NeedScope desk={desk} item={item} key={item.id} />
      ))}
      {needs ? (
        <button className="jd-link" onClick={edit}>
          {items.length ? "编辑本场需要" : "写一条需要"}
          <ChevronRight size={16} />
        </button>
      ) : (
        <button className="jd-link" onClick={desk.refresh}>
          需要读取失败，点此重试
        </button>
      )}
    </section>
  );
}

function Mail({ desk }: Settings) {
  const [tab, set] = useState<InboxProps["tab"]>();
  const { event, mail, renderInbox } = desk;
  function row(id: InboxProps["tab"], title: string) {
    const count = mail.items?.[id].size;
    const label = (
      <>
        {title}
        {!!count && <span>{count}</span>}
        <ChevronRight size={16} />
      </>
    );
    return (
      <div key={id}>
        {renderInbox ? (
          <button
            className="jd-mail-row"
            aria-expanded={tab === id}
            onClick={() => set(tab === id ? undefined : id)}
          >
            {label}
          </button>
        ) : (
          <a className="jd-mail-row" href={`/inbox?event_id=${event}&tab=${id}`}>
            {label}
          </a>
        )}
        {tab === id && renderInbox?.({ eventId: event, tab: id, onChange: mail.refresh })}
      </div>
    );
  }
  return (
    <section>
      {row("incoming", "想认识我的")}
      {row("outgoing", "我想认识的")}
    </section>
  );
}

function Overrides({ desk, mode, close }: Settings & { mode?: string; close: () => void }) {
  const { page, select, event, refresh } = desk;
  const { needs, route } = page;
  if (mode === "quiet") return <QuietDialog close={close} />;
  if (mode === "needs" && needs)
    return (
      <NeedManager
        event={event}
        needs={needs}
        refresh={refresh}
        dismiss={close}
        saved={(item) =>
          item.status !== "active" && item.id === route.direction
            ? select({ ...route, direction: undefined })
            : refresh()
        }
      />
    );
  return null;
}

function SettingsBody({
  desk,
  route,
  select,
  mode,
}: Settings & Choice & { mode: (value: string) => void }) {
  const { page, event } = desk;
  const changed = discoverLink(route) !== discoverLink(page.route);
  function refresh() {
    if (!changed) return desk.refresh();
    desk.showDrawer(false);
    desk.select(route);
  }
  return (
    <div className="jd-drawer-body">
      {!page.team && <Mode route={route} select={select} />}
      <Only route={route} select={select} />
      <section className="jd-directions">
        <Filters page={{ ...page, route }} select={select} refresh={refresh} />
        {(page.team || canRecruit(page.home)) && (
          <a
            className="jd-link"
            href={discoverLink({ event, via: page.team ? "discover" : "team" })}
          >
            <Users size={17} />
            {page.team ? "本场发现" : "队伍找人"}
            <ChevronRight size={16} />
          </a>
        )}
      </section>
      <Needs desk={desk} edit={() => mode("needs")} />
      <Mail desk={desk} />
      <Permission settings={() => mode("quiet")} />
    </div>
  );
}

export function Drawer({ desk }: Settings) {
  const [route, select] = useState(desk.page.route);
  const [mode, set] = useState<string>();
  const close = () => desk.showDrawer(false);
  function apply() {
    close();
    if (discoverLink(route) !== discoverLink(desk.page.route)) desk.select(route);
  }
  return (
    <PaperDialog className="jd-drawer" label="筛选和设置" onClose={close}>
      <header>
        <h2>筛选和设置</h2>
        <button aria-label="关闭" onClick={close}>
          <X size={19} />
        </button>
      </header>
      <SettingsBody desk={desk} route={route} select={select} mode={set} />
      <footer>
        <button className="jd-primary" onClick={apply}>
          <Check size={18} />
          好了
        </button>
      </footer>
      <Overrides desk={desk} mode={mode} close={() => set(undefined)} />
    </PaperDialog>
  );
}
