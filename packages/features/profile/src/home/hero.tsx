import type { MyHome } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { Badge } from "@jiaoji/web-kit/components/aui/badge-clean";
import { Face } from "@jiaoji/web-kit/components/flow/shell";

type HeroProps = {
  home: MyHome;
  role: string;
  tags: string[];
  percent: number;
  contactCount: number;
  eventCount: number | null;
  onEdit: () => void;
};

function useSharing(home: MyHome) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const shareUrl =
    home.public_page && home.profile_published_at && home.share_path && origin
      ? `${origin}${home.share_path}`
      : "";
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      window.prompt("长按复制主页链接", shareUrl);
    }
    setTimeout(() => setCopied(false), 1600);
  }
  return { shareUrl, canShare, copied, copy };
}

function ProfileSummary({ home, role, tags }: Pick<HeroProps, "home" | "role" | "tags">) {
  return (
    <div className="mp-who">
      <h1>
        {home.display_name}
        <Badge tone={home.profile_published_at ? "success" : "neutral"} dot size="md">
          {home.profile_published_at ? "主页已发布" : "主页未发布"}
        </Badge>
      </h1>
      <p className="mp-role">{role || "在画像对话里写一句自我介绍"}</p>
      {home.public_page && home.profile_published_at && home.share_path && (
        <p className="mp-handle">公开主页 · {home.share_path}</p>
      )}
      {home.profile_published_at && !home.public_page && (
        <p className="mp-handle">主页未对场外访客公开</p>
      )}
      {tags.length > 0 && (
        <p className="mp-tags">
          {tags.slice(0, 5).map((tag) => (
            <Badge key={tag} tone="purple" size="md">
              {tag}
            </Badge>
          ))}
        </p>
      )}
    </div>
  );
}

type ProfileActionsProps = Pick<HeroProps, "home" | "onEdit"> & {
  sharing: ReturnType<typeof useSharing>;
};

function ProfileActions({ home, onEdit, sharing }: ProfileActionsProps) {
  const { shareUrl, canShare, copied, copy } = sharing;
  return (
    <div className="mp-actions">
      <Button size="lg" onClick={onEdit}>
        编辑资料
      </Button>
      {shareUrl && (
        <Button size="lg" variant="secondary" onClick={() => void copy()}>
          {copied ? "已复制" : "复制主页链接"}
        </Button>
      )}
      {shareUrl && canShare && (
        <Button
          size="lg"
          variant="secondary"
          onClick={() =>
            void navigator
              .share({ title: `${home.display_name} 的主页`, url: shareUrl })
              .catch(() => null)
          }
        >
          分享
        </Button>
      )}
    </div>
  );
}

function ProfileStats({
  eventCount,
  percent,
  contactCount,
}: Pick<HeroProps, "eventCount" | "percent" | "contactCount">) {
  return (
    <dl className="mp-stats">
      <div>
        <dd>{eventCount ?? "—"}</dd>
        <dt>参加的活动</dt>
      </div>
      <div>
        <dd>{percent}%</dd>
        <dt>主页内容填写</dt>
      </div>
      <div>
        <dd>{contactCount}</dd>
        <dt>联系方式</dt>
      </div>
    </dl>
  );
}

export function Hero(props: HeroProps) {
  const { home, onEdit } = props;
  const sharing = useSharing(home);
  return (
    <header className="mp-hero">
      <div className="mp-cover" aria-hidden="true">
        <i className="mp-orb mp-orb-1" />
        <i className="mp-orb mp-orb-2" />
        <i className="mp-orb mp-orb-3" />
      </div>
      <div className="mp-hero-body">
        <button type="button" className="mp-avatar" onClick={onEdit} aria-label="修改头像和昵称">
          <span className="mp-avatar-img">
            <Face name={home.display_name} handle={home.handle} size={112} />
          </span>
          <span className="mp-avatar-badge" aria-hidden="true">
            ✎
          </span>
        </button>
        <ProfileSummary home={home} role={props.role} tags={props.tags} />
        <ProfileActions home={home} onEdit={onEdit} sharing={sharing} />
      </div>
      <ProfileStats
        eventCount={props.eventCount}
        percent={props.percent}
        contactCount={props.contactCount}
      />
    </header>
  );
}
