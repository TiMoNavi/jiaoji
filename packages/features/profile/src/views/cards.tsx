import { Sparkles } from "lucide-react";
import { ProfilePaper } from "@jiaoji/web-kit/profile/profile-paper";
import type { MatchPersonCard } from "@jiaoji/schema";
import type { Preview } from "./projection";

type CardPreview = Extract<Preview, { tier: "brief" | "card" }>;
const fallback = "/avatars/default-circle.png";

function CardHeader({ value }: { value: CardPreview }) {
  const { avatar, tagline } = value.tier === "brief" ? value : value.card;
  return (
    <div className="pv-identity">
      <img
        src={avatar?.src || fallback}
        width={64}
        height={64}
        alt=""
        onError={(event) => {
          if (event.currentTarget.getAttribute("src") !== fallback)
            event.currentTarget.src = fallback;
        }}
      />
      <div>
        <strong>{value.name}</strong>
        {tagline && <p>{tagline}</p>}
      </div>
    </div>
  );
}

function Fields({ card }: { card: MatchPersonCard }) {
  const rows = [
    ["身份", card.identity],
    ["做过", card.work],
    ["能帮忙", card.offers],
    ["这场想找", card.needs],
  ] as const;
  return (
    <dl className="pv-fields">
      {rows.map(
        ([label, entries]) =>
          entries.length > 0 && (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {entries.map((text, index) => (
                  <p key={index}>{text}</p>
                ))}
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}

export function PreviewCard({ value }: { value: CardPreview }) {
  return (
    <article className="pv-card" aria-label={value.tier === "brief" ? "简卡预览" : "卡片预览"}>
      <CardHeader value={value} />
      {value.tier === "card" && <Fields card={value.card} />}
      <div className="pv-reason">
        <strong>
          <Sparkles size={15} aria-hidden />
          为什么推荐
        </strong>
        <p>AI 会按对方的情况说明你们互补在哪。</p>
      </div>
    </article>
  );
}

export function PreviewManual({ value }: { value: Extract<Preview, { tier: "manual" }> }) {
  return (
    <div className="pv-manual">
      <div className="pv-context">
        {value.needs.length > 0 && (
          <div>
            <strong>这场想找</strong>
            {value.needs.map((text, index) => (
              <p key={index}>{text}</p>
            ))}
          </div>
        )}
        <small>联系方式 · 双方同意交换后可见</small>
      </div>
      <ProfilePaper profile={value.profile} />
    </div>
  );
}
