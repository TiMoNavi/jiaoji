import type { PersonBrief } from "@jiaoji/schema";

export interface PeopleActions {
  introduce?: (person: PersonBrief) => void;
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
