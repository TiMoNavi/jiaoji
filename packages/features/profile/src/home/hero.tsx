import type { MyHome } from "@jiaoji/schema";
import { homeRelease } from "../publication";
import { useSharing } from "../sharing";
import type { ShareFeedback } from "../sharing-feedback";
import { FeedbackLink } from "../sharing-panel";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { Badge } from "@jiaoji/web-kit/components/aui/badge-clean";
import { Face } from "@jiaoji/web-kit/components/flow/shell";

type HeroProps = {
  home: MyHome;
  role: string;
  tags: string[];
  percent: number;
  contactCount: number | null;
  feedback: ShareFeedback;
  eventCount: number | null;
  onEdit: () => void;
  onRead: () => void;
};

function ProfileSummary({
  home,
  role,
  tags,
  feedback,
}: Pick<HeroProps, "home" | "role" | "tags" | "feedback">) {
  return (
    <div className="mp-who">
      <h1>
        {home.display_name}
        <Badge tone={home.profile_published_at ? "success" : "neutral"} dot size="md">
          {home.profile_published_at ? "主页已发布" : "主页未发布"}
        </Badge>
      </h1>
      <p className="mp-role">{role || "在画像对话里写一句自我介绍"}</p>
      {home.profile_published_at && (
        <p className="mp-handle">
          {homeRelease(home) ? "公开主页 · " + home.share_path : "主页未对场外访客公开"}
          <button type="button" aria-label="管理公开与分享" onClick={feedback.show}>
            管理
          </button>
        </p>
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

function ProfileActions({ home, onRead, onEdit, feedback }: HeroProps) {
  return (
    <div className="mp-actions">
      {home.profile_published_at && (
        <Button size="lg" onClick={onRead}>
          查看说明书
        </Button>
      )}
      <Button
        size="lg"
        variant={home.profile_published_at ? "secondary" : "primary"}
        onClick={onEdit}
      >
        编辑资料
      </Button>
      <ShareButtons home={home} feedback={feedback} />
    </div>
  );
}

function ShareButtons({ home, feedback }: Pick<HeroProps, "home" | "feedback">) {
  const source = homeRelease(home);
  const { busy, done, notice, send, paper } = useSharing(source, feedback);
  const share = source && done !== "expired";
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <>
      {share && (
        <Button size="lg" variant="secondary" disabled={busy} onClick={() => void send("copy")}>
          {done === "copied" ? "已复制" : "复制主页链接"}
        </Button>
      )}
      {share && canShare && (
        <Button size="lg" variant="secondary" disabled={busy} onClick={() => void send("share")}>
          分享主页链接
        </Button>
      )}
      {share && (
        <Button size="lg" variant="secondary" disabled={busy} onClick={() => void send("save")}>
          分享长图
        </Button>
      )}
      {paper}
      {notice && (
        <p className="share-message" role="status">
          {notice}
          {(done === "copied" || done === "native" || done === "saved") && (
            <FeedbackLink feedback={feedback} saved={done === "saved"} />
          )}
        </p>
      )}
    </>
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
        <dd>{contactCount ?? "—"}</dd>
        <dt>联系方式</dt>
      </div>
    </dl>
  );
}

export function Hero(props: HeroProps) {
  const { home, onEdit } = props;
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
        <ProfileSummary home={home} role={props.role} tags={props.tags} feedback={props.feedback} />
        <ProfileActions {...props} />
      </div>
      <ProfileStats
        eventCount={props.eventCount}
        percent={props.percent}
        contactCount={props.contactCount}
      />
    </header>
  );
}
