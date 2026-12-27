import type { PersonBrief } from "@jiaoji/schema";

export interface PeopleActions {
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
export function Identity({
  name,
  profile,
  angle,
}: {
  name: string;
  profile: Page | undefined;
  angle?: string | undefined;
}) {
  const src = profile?.owner.avatar?.src;
  return (
    <span className="pp-identity">
      <img
        className="pp-tile-avatar"
        src={
          src &&
          /^\/api\/(?:profiles\/[^/?#]+\/media\/[\da-f-]+|avatars\/[^/?#]+)(?:\?[^#]*)?$/iu.test(
            src,
          )
            ? src
            : "/avatars/default-circle.png"
        }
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
  if (!person.recommendation_id || !person.reason) return null;
  return (
    <span className="pp-reason">
      <strong>{reasonTitle(person.reason)}</strong>
      {person.reason}
    </span>
  );
}
