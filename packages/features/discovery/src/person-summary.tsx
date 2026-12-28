import { matchCardText, Uuid, type PersonBrief } from "@jiaoji/schema";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";

export interface PeopleActions {
  eventId?: string | undefined;
  introduce?: (person: PersonBrief, draft?: { draft_id: string; note: string }) => void;
  /** 打开某个人的详情 */
  open: (person: PersonBrief) => void;
}

export type Page = NonNullable<PersonBrief["page"]>;

export function aboutText(profile?: Page) {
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
export function briefText(value?: string) {
  const text = matchCardText(value);
  return hideContacts(text) === text ? text : "";
}

export function safeAvatar(profile?: Page, eventId?: string) {
  const owner = profile?.owner;
  const avatar = owner?.avatar;
  if (!owner || !avatar?.src || profile?.meta.view !== "event" || !profile.meta.publishedNo) return;
  if (profile.meta.draftVersion !== undefined) return;
  if (profile.scope !== "global" && (!eventId || profile.scope !== "event:" + eventId)) return;
  const { handle } = owner;
  if (!handle || !/^[\w-]+$/u.test(handle)) return;
  const { src, mediaId } = avatar;
  const [path, query, ...extra] = src.split("?");
  if (extra.length) return;
  if (path === "/api/avatars/" + handle && (query === undefined || /^v=\d+$/u.test(query)))
    return src;
  if (!Uuid.safeParse(mediaId).success || path !== "/api/profiles/" + handle + "/media/" + mediaId)
    return;
  const event = query?.slice("event_id=".length);
  if (
    event &&
    query === "event_id=" + event &&
    Uuid.safeParse(event).success &&
    (!eventId || eventId === event)
  )
    return src;
}

export function briefLabels(person: PersonBrief, eventId?: string) {
  if (!Uuid.safeParse(eventId).success || !Uuid.safeParse(person.recommendation_id).success)
    return [];
  return (person.tags ?? []).map(briefText).filter(Boolean);
}

export function briefAvatar(person: PersonBrief, eventId?: string) {
  if (!person.handle || person.handle !== person.page?.owner.handle) return;
  if (!Uuid.safeParse(eventId).success) return;
  return safeAvatar(person.page, eventId);
}

export function Identity({
  name,
  profile,
  eventId,
  angle,
}: {
  name: string;
  eventId?: string | undefined;
  profile: Page | undefined;
  angle?: string | undefined;
}) {
  const src = safeAvatar(profile, eventId);
  return (
    <span className="pp-identity">
      <img
        className="pp-tile-avatar"
        src={src ?? "/avatars/default-circle.png"}
        alt=""
        onError={(e) => {
          if (e.currentTarget.getAttribute("src") !== "/avatars/default-circle.png")
            e.currentTarget.src = "/avatars/default-circle.png";
        }}
      />
      <strong>{name}</strong>
      {angle && <span>{angle}</span>}
    </span>
  );
}

// 对话的简卡没有 kind，只给服务端已经明确说明的关系加标题，不根据匹配角度猜对方的需要。
function reasonTitle(reason: string) {
  if (/^(?:你提到「[^」]+」，)?对方提到「[^」]+」，可以从共同兴趣聊起。$/u.test(reason))
    return "共同兴趣";
  const help =
    /^(?:对方写道「[^」]+」，你可以就这件事向对方请教。|本场项目记录显示，对方参与了.+。可以聊聊这份作品和具体分工。)/u.exec(
      reason,
    );
  if (!help) return "推荐理由";
  const rest = reason.slice(help[0].length);
  if (!rest) return "能帮你什么";
  return /^你提到「[^」]+」，这也能帮到对方。$/u.test(rest) ? "你们互补在哪" : "推荐理由";
}

export function Reason({ person }: { person: PersonBrief }) {
  const reason = briefText(person.reason);
  if (!person.recommendation_id || !reason) return null;
  return (
    <span className="pp-reason">
      <strong>{reasonTitle(reason)}</strong>
      {reason}
    </span>
  );
}

// 已有助手正文时由对话本身解释。旧记录或仅有卡片的回合，单独展示本次已核验的原话。
export function ChatReason({ person }: { person: PersonBrief }) {
  const reason = briefText(person.reason);
  const name = briefText(person.name) || "本场成员";
  if (!person.recommendation_id || !reason) return null;
  return (
    <p className="pp-reason" aria-live="polite" aria-label={reasonTitle(reason)}>
      <b>{name}</b> · {reason}
    </p>
  );
}
