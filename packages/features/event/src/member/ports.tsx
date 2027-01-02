import { Cloud, SkyNav } from "@jiaoji/web-kit/sky";
import { moduleFor } from "./entries";
export { Tools } from "./tools";
import type { HomeProps } from "./types";
import { Icon } from "./visuals";
import { assistantOpen, earlyReview, profileOpen, peopleOpen } from "./access";

const profileCopy = {
  empty: ["交资料，做个人说明书", "开始"],
  draft: ["还没发布，接着完善", "继续"],
  published: ["已发布，可以分享", "查看"],
  unavailable: ["暂时没读到画像", "重试"],
} as const;

const matching: Readonly<Record<string, readonly [string, string]>> = {
  discover: ["按你的画像找互补的人", "看看是谁"],
  talk: ["先刷卡片，也能问 AI", "看看是谁"],
  history: ["回看已经认识的人", "看记录"],
} as const;

function ConnectionHistory({ open }: Pick<HomeProps, "open">) {
  return (
    <button
      type="button"
      className="mh-find mh-connections sky-press"
      onClick={() => open("connections")}
    >
      <strong>本场联系人</strong>
      <small>结束后可看推荐历史</small>
      <Cloud pose="find" />
      <em>看记录</em>
    </button>
  );
}

function Find({ home, open }: HomeProps) {
  if (earlyReview(home)) return <ConnectionHistory open={open} />;
  const { state, via, goal, title } = home.recommend;
  const locked = state === "locked";
  const failed = state === "unavailable";
  const [intro, action] = moduleFor(via)?.recommendation ?? matching[via] ?? matching.discover!;
  return (
    <button
      type="button"
      className={locked ? "mh-find mh-locked sky-press" : "mh-find sky-press"}
      onClick={() => open("recommend")}
    >
      <strong>{title}</strong>
      <Cloud pose="find" />
      {locked ? (
        <>
          <small>AI 按你的画像，推荐现场值得认识的人</small>
          <em>
            <Icon name="lock" size={20} />
            {profileOpen(home) ? "发布画像后打开" : "去“我的”发布画像"}
          </em>
        </>
      ) : failed ? (
        <>
          <small>暂时无法查看，点这里再试一次</small>
          <em>重试</em>
        </>
      ) : (
        <>
          <small className="mh-goal">{goal || intro}</small>
          {goal && goal !== intro && <small className="mh-why">{intro}</small>}
          <em>{action}</em>
        </>
      )}
    </button>
  );
}

function ActivityAssistant({ home, open }: HomeProps) {
  const people =
    peopleOpen(home) && home.assistants?.people && home.recommend.state === "available";
  const locked =
    peopleOpen(home) && home.assistants?.people_enabled && home.recommend.state === "locked";
  const activity = home.assistants?.activity;
  const intro = people
    ? home.recommend.goal || "按你的画像，找这场值得认识的人"
    : locked
      ? "活动安排现在就能问，发布画像后还能找人和看人"
      : "问问本场的活动安排";
  return (
    <button type="button" className="mh-find sky-press" onClick={() => open("ask")}>
      <strong>活动助手</strong>
      <small className="mh-goal">{intro}</small>
      <Cloud pose="find" />
      <em>{people ? (activity ? "问活动、找人" : "找人") : "问活动"}</em>
    </button>
  );
}

export function Features({ home, open }: HomeProps) {
  const [text, action] = profileCopy[home.profile.state];
  const assistant = assistantOpen(home);
  const profile = profileOpen(home);
  const people = peopleOpen(home);
  if (!profile && !assistant && !people) return null;
  return (
    <section className="mh-features" aria-label={profile && people ? "画像和推荐" : "特色功能"}>
      {profile && (
        <button type="button" className="mh-profile sky-press" onClick={() => open("profile")}>
          <strong>{home.profile.title}</strong>
          <small>{text}</small>
          <Cloud pose="card" />
          <em>{action}</em>
        </button>
      )}
      {assistant ? (
        <ActivityAssistant home={home} open={open} />
      ) : (
        people && <Find home={home} open={open} />
      )}
      {assistant && earlyReview(home) && <ConnectionHistory open={open} />}
    </section>
  );
}

export function Tabs({
  open,
  home,
  onHome,
  back,
}: HomeProps & { onHome: boolean; back: () => void }) {
  const eventId = home.event_id;
  const people = peopleOpen(home);
  return (
    <SkyNav className="mh-tabs" aria-label="主导航">
      <button type="button" aria-current={onHome ? "page" : undefined} onClick={back}>
        <Icon name="home" />
        主页
      </button>
      {people && (
        <button type="button" onClick={() => open("recommend")}>
          <Icon name="find" />
          找人
        </button>
      )}
      <a href={`/inbox?event_id=${eventId}`}>
        <Icon name="inbox" />
        消息
      </a>
      <a className="mh-account" href={profileOpen(home) ? `/me?event=${eventId}` : "/me"}>
        <Icon name="me" />
        我的
      </a>
    </SkyNav>
  );
}
