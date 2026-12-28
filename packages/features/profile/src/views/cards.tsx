import { PersonSheet, PersonSlip } from "@jiaoji/blocks";
import { ProfilePaper } from "@jiaoji/web-kit/profile/profile-paper";
import type { Preview } from "./projection";

type CardPreview = Extract<Preview, { tier: "brief" | "card" }>;

export function PreviewCard({ value, onOpen }: { value: CardPreview; onOpen: () => void }) {
  const brief = value.tier === "brief";
  return (
    <article
      className="pv-card"
      data-tier={value.tier}
      aria-label={brief ? "简卡预览" : "卡片预览"}
    >
      <button type="button" aria-label="点开完整画像预览" onClick={onOpen}>
        {brief ? (
          <PersonSlip
            name={value.name}
            avatar={value.avatar?.src}
            tagline={value.tagline}
            tags={value.tags}
          />
        ) : (
          <div className="pv-fields">
            <PersonSheet
              name={value.name}
              avatar={value.card.avatar?.src}
              card={value.card}
              reason="这里会根据对方的需要和你允许展示的内容，说明为什么推荐你。"
            />
          </div>
        )}
      </button>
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
