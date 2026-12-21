"use client";

/**
 * 对话里的找人界面（任务 43）：人物简卡、详情、对比表、“我理解的需求”、候选夹。
 * 都是展示组件：数据来自 SSE 的 ui.directive（见 packages/schema 的 UiDirective），内容全部由服务端按读者的权限生成。
 * 简卡按用户 ID 打开详情和介绍草稿，只有用户确认才会提交介绍请求。
 * 产品页没有 Tailwind，样式在 people.css（pp- 前缀）。
 */
import { useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import type {
  CompareTable,
  NeedView,
  PersonBrief,
  PersonDetail,
  ShortlistView,
} from "@jiaoji/schema";
import { PaperDialog, ProfileOverlay } from "@/components/flow/profile-overlay";
import "./people.css";
import { api } from "@/src/modules/event/api";
import { ProfilePaper, usePublishedProfile } from "@/src/modules/profile/profile-paper";

const LEVEL_MARK = ["✗", "△", "○", "✓"] as const;
const LEVEL_TEXT = ["没写到", "只沾边或自述", "写了内容", "具体、可核对"] as const;
const IMPORTANCE_TEXT = { must: "必须", important: "重要", nice: "加分" } as const;

export interface PeopleActions {
  introduce: (person: PersonBrief) => void;
  /** 打开某个人的详情 */
  open: (person: PersonBrief) => void;
}

const initial = (name: string) => [...name].at(-1) ?? "?";

type Page = NonNullable<PersonBrief["page"]>;

function aboutText(profile?: Page) {
  if (!profile) return "";
  const facts = new Map(profile.facts.map((f) => [f.id, f]));
  const visible = (type: "about" | "cover") =>
    profile.layout.blocks
      .filter((b) => b.type === type && !b.hidden)
      .flatMap((b) => b.factIds.flatMap((id) => facts.get(id) ?? []));
  const about = visible("about");
  const bios = about.filter((f) => f.data.kind === "bio" && f.data.text);
  const text = (bios.length ? bios : about)
    .map((f) => {
      const d = f.data;
      if (d.kind === "bio") return d.text;
      if (d.kind === "now")
        return [d.position, ...(Array.isArray(d.paragraphs) ? d.paragraphs : [])]
          .filter(Boolean)
          .join(" ");
      if (d.kind === "info") return [d.label, d.value].filter(Boolean).join("：");
      if (d.kind === "tags" && Array.isArray(d.tags)) return d.tags.join(" · ");
      if (d.kind === "motto") return d.motto;
      return f.text;
    })
    .filter(Boolean)
    .join(" ");
  const cover = visible("cover")[0];
  return text || (typeof cover?.data.intro === "string" && cover.data.intro) || cover?.text || "";
}

function Identity({
  name,
  profile,
  angle,
}: {
  name: string;
  profile: Page | undefined;
  angle?: string | undefined;
}) {
  const portrait = profile?.layout.blocks.find((b) => b.type === "about" && !b.hidden)?.props
    .portrait;
  const avatar = profile?.owner.avatar;
  const src =
    (portrait &&
    typeof portrait === "object" &&
    "src" in portrait &&
    typeof portrait.src === "string"
      ? portrait.src
      : "") ||
    avatar?.src ||
    (avatar?.mediaId && profile?.owner.handle
      ? "/api/avatars/" + encodeURIComponent(profile.owner.handle)
      : "/avatars/default-circle.png");
  return (
    <div className="pp-identity">
      <img
        className="pp-tile-avatar"
        src={src}
        alt=""
        onError={(e) => {
          if (e.currentTarget.getAttribute("src") !== "/avatars/default-circle.png")
            e.currentTarget.src = "/avatars/default-circle.png";
        }}
      />
      <strong>{name}</strong>
      {angle && <span>{angle}</span>}
    </div>
  );
}

function Face({ name, onClick }: { name: string; onClick?: () => void }) {
  if (onClick) {
    return (
      <button
        type="button"
        className="pp-face pp-face-button"
        aria-label={`查看${name}的用户画像`}
        onClick={onClick}
      >
        {initial(name)}
      </button>
    );
  }
  return (
    <span className="pp-face" aria-hidden>
      {initial(name)}
    </span>
  );
}

function PersonBriefCard({
  person,
  index,
  actions,
}: {
  person: PersonBrief;
  index: number;
  actions: PeopleActions;
}) {
  const label = `第 ${index + 1} 位 ${person.name}`;
  return (
    <article className="pp-profile-tile" aria-label={label}>
      <Identity name={person.name} profile={person.page} angle={person.angle} />
      <div className="pp-profile-tile-about">
        <span>关于我</span>
        <p>{aboutText(person.page) || person.tagline || "还没有填写关于我"}</p>
      </div>
      <div className="pp-profile-tile-actions">
        <button
          type="button"
          className="pp-btn"
          aria-label={`看${label}的详情`}
          onClick={() => actions.open(person)}
        >
          看详情 <ChevronRight aria-hidden />
        </button>
        <button
          type="button"
          className="pp-btn pp-btn-primary"
          aria-label={`我想认识${label}`}
          onClick={() => actions.introduce(person)}
        >
          想认识 TA <ArrowRight aria-hidden />
        </button>
      </div>
    </article>
  );
}

export function PeopleStrip({
  title,
  people,
  actions,
}: {
  title?: string;
  people: readonly PersonBrief[];
  actions: PeopleActions;
}) {
  const [track, setTrack] = useState<HTMLOListElement | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = track;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1,
        right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [track, people.length]);
  function slide(direction: number) {
    const el = track;
    if (!el || el.children.length < 2) return;
    const step =
      el.children[1]!.getBoundingClientRect().left - el.children[0]!.getBoundingClientRect().left;
    el.scrollBy({ left: direction * step });
  }
  const scrollable = people.length > 1 && (edges.left || edges.right);
  return (
    <section className="pp pp-strip" aria-label={title ?? "推荐的人"}>
      {(title || scrollable) && (
        <div className="pp-strip-bar">
          <h2 className="pp-title">{title || `推荐 ${people.length} 人`}</h2>
          {scrollable && (
            <div>
              <button
                type="button"
                aria-label="上一位"
                disabled={!edges.left}
                onClick={() => slide(-1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                aria-label="下一位"
                disabled={!edges.right}
                onClick={() => slide(1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
      )}
      <ol
        ref={setTrack}
        className="pp-track"
        tabIndex={scrollable ? 0 : undefined}
        onKeyDown={(e) => {
          if (scrollable && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
            e.preventDefault();
            slide(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      >
        {people.map((person, index) => (
          <li key={person.id}>
            <PersonBriefCard person={person} index={index} actions={actions} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 详情优先展示发布的画像，逐条对照折叠在文末 */
export function PersonDetailDialog({
  person,
  focus,
  introDraft,
  load,
  onClose,
  actions,
}: {
  person: PersonBrief;
  focus?: string;
  /** 起草好的介绍（用户确认后才发出，发送由 24 实现） */
  introDraft?: { draft_id: string; note: string };
  load: (id: string) => Promise<PersonDetail>;
  onClose: () => void;
  actions: Pick<PeopleActions, "introduce">;
}) {
  const [expanded, setExpanded] = useState<Page>();
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ok"; detail: PersonDetail }
  >({ status: "loading" });
  const [introNote, setIntroNote] = useState(introDraft?.note ?? "");
  const [sendState, setSendState] = useState<"idle" | "confirm" | "sending" | "sent" | "error">(
    "idle",
  );
  const [sendError, setSendError] = useState("");
  const [myHandle, setMyHandle] = useState<string | null>();
  const ownProfile = usePublishedProfile(myHandle);
  const id = person.id;
  const introducing = !!introDraft;
  const [homeError, setHomeError] = useState(false);

  useEffect(() => {
    if (!introducing) return;
    let alive = true;
    void api<{ handle: string | null }>("/me").then(
      (home) => alive && setMyHandle(home.handle),
      () => alive && setHomeError(true),
    );
    return () => {
      alive = false;
    };
  }, [introducing]);

  useEffect(() => {
    setIntroNote(introDraft?.note ?? "");
    setSendState("idle");
    setSendError("");
  }, [id, introDraft?.draft_id, introDraft?.note]);

  async function sendIntroduction() {
    if (sendState === "sending" || sendState === "sent") return;
    if (sendState === "idle" || sendState === "error") {
      setSendError("");
      setSendState("confirm");
      return;
    }
    setSendState("sending");
    setSendError("");
    try {
      const response = await fetch("/api/contacts/requests", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_id: person.id, message: introNote }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!response.ok) throw new Error(result.error?.message ?? "发送失败，请稍后重试");
      setSendState("sent");
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "发送失败，请稍后重试");
      setSendState("error");
    }
  }

  useEffect(() => {
    if (!id) return;
    let alive = true;
    setState({ status: "loading" });
    load(id).then(
      (detail) => alive && setState({ status: "ok", detail }),
      (error: unknown) =>
        alive &&
        setState({ status: "error", message: error instanceof Error ? error.message : "打不开" }),
    );
    return () => {
      alive = false;
    };
  }, [id, load]);

  const detail = state.status === "ok" ? state.detail : undefined;
  const groups = new Map<string, PersonDetail["facts"]>();
  for (const fact of detail?.facts ?? []) {
    groups.set(fact.block, [...(groups.get(fact.block) ?? []), fact]);
  }
  const brief = detail?.brief;
  const mine = ownProfile.page.status === "ready" ? ownProfile.page.profile : undefined;
  function preview(title: string, profile: Page) {
    return (
      <button
        type="button"
        className="pp-preview"
        onClick={() => setExpanded(profile)}
        aria-label={`查看${title}`}
      >
        <Identity name={profile.owner.displayName} profile={profile} angle={title} />
        <span>{aboutText(profile) || "还没有填写关于我"}</span>
        <small>
          完整画像 <ChevronRight size={14} />
        </small>
      </button>
    );
  }
  const fallback = [...groups].map(([block, facts]) => (
    <section key={block} className="pp-block">
      <strong>{block}</strong>
      <ul className="pp-facts">
        {facts.map((f) => (
          <li key={f.id} data-focus={f.id === focus ? "" : undefined}>
            {f.text}
          </li>
        ))}
      </ul>
    </section>
  ));
  return (
    <>
      <PaperDialog
        className={introDraft ? "pp intro-sheet" : "pp paper-drawer"}
        label={introDraft ? `向${person.name}发送介绍请求` : `${person.name}的资料`}
        onClose={onClose}
      >
        <header className="paper-bar">
          <strong>{introDraft ? "发送介绍请求" : person.name + "的画像"}</strong>
          <button type="button" aria-label="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="paper-scroll" key={introDraft?.draft_id ?? "detail"}>
          {state.status === "loading" && (
            <p className="paper-state" role="status">
              正在打开…
            </p>
          )}
          {state.status === "error" && (
            <p className="paper-state pp-error" role="alert">
              {state.message}
            </p>
          )}
          {detail &&
            brief &&
            (introDraft ? (
              <div className="pp-compose">
                <div className="pp-intro-profiles">
                  {mine ? (
                    preview("我的画像", mine)
                  ) : (
                    <div className="pp-block">
                      我的画像
                      {homeError ? (
                        "读取失败"
                      ) : ownProfile.page.status === "error" ? (
                        <button onClick={ownProfile.retry}>重试</button>
                      ) : myHandle === undefined || ownProfile.page.status === "loading" ? (
                        "加载中…"
                      ) : (
                        "暂未发布"
                      )}
                    </div>
                  )}
                  {detail.page ? (
                    preview("对方的画像", detail.page)
                  ) : (
                    <div className="pp-block">
                      {person.name}
                      {fallback}
                    </div>
                  )}
                </div>
                <label className="pp-note-label">
                  介绍语 <span>{introNote.length} / 500</span>
                  <textarea
                    className="pp-draft"
                    rows={3}
                    maxLength={500}
                    placeholder={`跟${person.name}打个招呼吧`}
                    value={introNote}
                    disabled={
                      sendState === "sending" || sendState === "sent" || sendState === "confirm"
                    }
                    onChange={(e) => setIntroNote(e.target.value)}
                  />
                </label>
                {sendState === "confirm" ? (
                  <p role="status" className="pp-confirm-note">
                    确认后会把这段留言发给 {person.name}。
                  </p>
                ) : sendState === "sent" ? (
                  <p role="status">介绍请求已发送。对方同意后就可以交换联系方式。</p>
                ) : (
                  <p className="pp-small">对方同意后，双方才能看到彼此授权的联系方式。</p>
                )}
                {sendError && (
                  <p role="alert" className="pp-error">
                    {sendError}
                  </p>
                )}
              </div>
            ) : (
              <>
                {detail.page ? (
                  <ProfilePaper profile={detail.page} />
                ) : (
                  <div className="pp-compose">{fallback}</div>
                )}
                {brief.reason ||
                brief.evidence ||
                brief.note ||
                brief.opener ||
                brief.tags.length > 0 ||
                detail.coverage?.length ? (
                  <details className="pp-explanation">
                    <summary>为什么推荐 {brief.name}</summary>
                    {brief.reason && <p>{brief.reason}</p>}
                    {brief.evidence && <p>{brief.evidence}</p>}
                    {brief.note && <p>{brief.note}</p>}
                    {brief.tags.length > 0 && <p>{brief.tags.join(" · ")}</p>}
                    {brief.opener && <p>可以这样开场「{brief.opener}」</p>}
                    {detail?.coverage && detail.coverage.length > 0 && (
                      <section className="pp-block" aria-label="对照你的要求">
                        <h3>对照你要的几点</h3>
                        <ul className="pp-cover">
                          {detail.coverage.map((item) => (
                            <li key={item.text}>
                              <span aria-hidden className="pp-level">
                                {LEVEL_MARK[item.level]}
                              </span>
                              <span className="sr-only">{LEVEL_TEXT[item.level]}：</span>
                              {item.text}
                              <span className="pp-small">
                                {" "}
                                · {IMPORTANCE_TEXT[item.importance]}
                              </span>
                              {item.quote && <div className="pp-small">「{item.quote}」</div>}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </details>
                ) : null}
              </>
            ))}
        </div>
        <footer className="paper-actions">
          {sendState === "confirm" ? (
            <button type="button" className="pp-btn" onClick={() => setSendState("idle")}>
              返回修改
            </button>
          ) : (
            <button type="button" className="pp-btn" onClick={onClose}>
              回到对话
            </button>
          )}
          {detail &&
            (introDraft ? (
              <button
                type="button"
                className="pp-btn pp-btn-primary"
                disabled={sendState === "sending" || sendState === "sent" || !introNote.trim()}
                onClick={sendIntroduction}
              >
                {sendState === "sending"
                  ? "正在发送…"
                  : sendState === "sent"
                    ? "已发送"
                    : sendState === "confirm"
                      ? "确认发送"
                      : "检查留言并继续"}
              </button>
            ) : (
              <button
                type="button"
                className="pp-btn pp-btn-primary"
                onClick={() => actions.introduce(person)}
              >
                想认识 TA <ArrowRight />
              </button>
            ))}
        </footer>
      </PaperDialog>
      {expanded && (
        <ProfileOverlay
          name={expanded.owner.displayName}
          published={expanded}
          onClose={() => setExpanded(undefined)}
        />
      )}
    </>
  );
}

/** 并排对比：行是这次的判断标准，列是被比较的人；没评过的格子留空 */
export function CompareTableView({ table }: { table: CompareTable }) {
  return (
    <section className="pp" aria-label="并排对比">
      <h2 className="pp-title">{table.focus ? `按「${table.focus}」对比` : "并排对比"}</h2>
      <div className="pp-scroll">
        <table className="pp-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">判断标准</span>
              </th>
              {table.people.map((person) => (
                <th key={person.id} scope="col">
                  {person.name}
                  {person.tagline && <span className="pp-cell-quote">{person.tagline}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.text}>
                <th scope="row">
                  {row.text}
                  <span className="pp-cell-quote">{IMPORTANCE_TEXT[row.importance]}</span>
                </th>
                {row.cells.map((cell, i) => (
                  <td key={table.people[i]?.id ?? i}>
                    {cell ? (
                      <>
                        <span aria-hidden className="pp-level">
                          {LEVEL_MARK[cell.level]}
                        </span>
                        <span className="sr-only">{LEVEL_TEXT[cell.level]}</span>
                        {cell.quote && <span className="pp-cell-quote">「{cell.quote}」</span>}
                      </>
                    ) : (
                      <span className="pp-cell-none">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type Importance = keyof typeof IMPORTANCE_TEXT;
type Draft = { id: string; text: string; importance: Importance }[];

/** “我理解的需求”：用户可以改重要程度、删掉不要的、加自己的条件，再“按这些条件再找” */
export function NeedCard({ need, say }: { need: NeedView; say: (text: string) => void }) {
  const [angles, setAngles] = useState(
    need.angles.map((a) => ({ ...a, criteria: a.criteria.map((c) => ({ ...c })) as Draft })),
  );
  const [extra, setExtra] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [sent, setSent] = useState(false);

  const update = (a: string, c: string, change: (item: Draft[number]) => Draft[number] | null) =>
    setAngles((now) =>
      now.map((angle) =>
        angle.id === a
          ? {
              ...angle,
              criteria: angle.criteria.flatMap((item) =>
                item.id === c ? (change(item) ? [change(item)!] : []) : [item],
              ),
            }
          : angle,
      ),
    );
  const submit = () => {
    const lines = angles.flatMap((angle) => {
      const part = (level: Importance) =>
        angle.criteria.filter((c) => c.importance === level).map((c) => c.text);
      const text = (["must", "important", "nice"] as const)
        .map((level) =>
          part(level).length ? `${IMPORTANCE_TEXT[level]}：${part(level).join("；")}` : "",
        )
        .filter(Boolean)
        .join("，");
      return text ? [`${angle.label}（${text}）`] : [];
    });
    const more = extra.length ? `另外：${extra.join("；")}` : "";
    setSent(true);
    say(`按这些条件再找：${need.goal}。${[...lines, more].filter(Boolean).join("；")}`);
  };
  return (
    <section className="pp pp-need" aria-label="我理解的需求">
      <h3>我理解的需求</h3>
      <p className="pp-need-goal">{need.goal}</p>
      {angles.map((angle) => (
        <div key={angle.id} className="pp-angle">
          <p className="pp-angle-name">{angle.label}</p>
          <ul className="pp-crit">
            {angle.criteria.map((c) => (
              <li key={c.id}>
                <span>{c.text}</span>
                <select
                  aria-label={`${c.text}的重要程度`}
                  value={c.importance}
                  disabled={sent}
                  onChange={(e) =>
                    update(angle.id, c.id, (item) => ({
                      ...item,
                      importance: e.target.value as Importance,
                    }))
                  }
                >
                  {(Object.keys(IMPORTANCE_TEXT) as Importance[]).map((level) => (
                    <option key={level} value={level}>
                      {IMPORTANCE_TEXT[level]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`去掉“${c.text}”`}
                  disabled={sent}
                  onClick={() => update(angle.id, c.id, () => null)}
                >
                  <X aria-hidden size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {extra.length > 0 && (
        <ul className="pp-crit" aria-label="你加的条件">
          {extra.map((text) => (
            <li key={text}>
              <span>{text}</span>
              <button
                type="button"
                aria-label={`去掉“${text}”`}
                onClick={() => setExtra((e) => e.filter((x) => x !== text))}
              >
                <X aria-hidden size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!sent && (
        <form
          className="pp-add"
          onSubmit={(event) => {
            event.preventDefault();
            const text = own.trim();
            if (text && !extra.includes(text)) setExtra((e) => [...e, text]);
            setOwn("");
          }}
        >
          <input
            value={own}
            onChange={(e) => setOwn(e.target.value)}
            placeholder="再加一个条件…"
            aria-label="再加一个条件"
          />
          <button type="submit" className="pp-btn" aria-label="加上这个条件" disabled={!own.trim()}>
            <Plus aria-hidden />
          </button>
        </form>
      )}
      <div className="pp-actions">
        <button type="button" className="pp-btn pp-btn-primary" disabled={sent} onClick={submit}>
          {sent ? "已按这些条件再找" : "按这些条件再找"}
        </button>
      </div>
    </section>
  );
}

/** 候选夹：想认识的人和起草过的介绍 */
export function ShortlistCard({ view, actions }: { view: ShortlistView; actions: PeopleActions }) {
  if (view.people.length === 0) {
    return (
      <p className="pp pp-small" role="status">
        还没有标记“想认识”的人。
      </p>
    );
  }
  return (
    <section className="pp" aria-label="候选夹">
      <h2 className="pp-title">你想认识的人（{view.people.length}）</h2>
      <ul className="pp-list">
        {view.people.map((person) => {
          const draft = view.drafts.find((d) => d.person_id === person.id);
          return (
            <li key={person.id}>
              <article className="pp-card" aria-label={person.name}>
                <div className="pp-shortlist-head">
                  <Face name={person.name} onClick={() => actions.open(person)} />
                  <div className="pp-who">
                    <h3 className="pp-name">{person.name}</h3>
                    {person.tagline && <p className="pp-tagline">{person.tagline}</p>}
                  </div>
                </div>
                {draft ? (
                  <p className="pp-draft">
                    <span className="pp-small">介绍草稿（还没发出）：</span>
                    {draft.note}
                  </p>
                ) : (
                  <p className="pp-small">还没有起草介绍。</p>
                )}
                <div className="pp-actions">
                  <button type="button" className="pp-btn" onClick={() => actions.open(person)}>
                    看详情
                  </button>
                </div>
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
