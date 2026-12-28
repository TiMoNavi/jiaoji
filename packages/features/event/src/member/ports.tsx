import type { MemberHomeSlot } from "@jiaoji/schema";
import type { HomeProps } from "./types";
import { Icon } from "./visuals";
import { assistantOpen, earlyReview } from "./access";
import { openingTime } from "./time";

const profileCopy = {
  empty: ["交资料，做个人说明书", "开始"],
  draft: ["还没发布，接着完善", "继续"],
  published: ["已发布，可以分享", "查看"],
  unavailable: ["暂时没读到画像", "重试"],
} as const;

const matching = {
  team: ["帮队伍找缺的人", "找队友"],
  discover: ["按你的画像找互补的人", "看看是谁"],
  talk: ["先刷卡片，也能问 AI", "看看是谁"],
  history: ["回看已经认识的人", "看记录"],
} as const;

function ConnectionHistory({ open }: Pick<HomeProps, "open">) {
  return (
    <button type="button" className="mh-find mh-connections" onClick={() => open("connections")}>
      <strong>本场联系人</strong>
      <small>结束后可看推荐历史</small>
      <em>看记录</em>
    </button>
  );
}

function Find({ home, open }: HomeProps) {
  if (earlyReview(home)) return <ConnectionHistory open={open} />;
  const { state, via, goal, title } = home.recommend;
  const locked = state === "locked";
  const failed = state === "unavailable";
  const [intro, action] = matching[via];
  return (
    <button
      type="button"
      className={locked ? "mh-find mh-locked" : "mh-find"}
      onClick={() => open("recommend")}
    >
      <strong>{title}</strong>
      {locked ? (
        <>
          <small>AI 按你的画像，推荐现场值得认识的人</small>
          <em>
            <Icon name="lock" size={20} />
            发布画像后打开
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
  const people = home.assistants?.people && home.recommend.state === "available";
  const locked = home.assistants?.people_enabled && home.recommend.state === "locked";
  const activity = home.assistants?.activity;
  const intro = people
    ? home.recommend.goal || "按你的画像，找这场值得认识的人"
    : locked
      ? "活动安排现在就能问，发布画像后还能找人和看人"
      : "问问本场的活动安排";
  return (
    <button type="button" className="mh-find" onClick={() => open("ask")}>
      <strong>活动助手</strong>
      <small className="mh-goal">{intro}</small>
      <em>{people ? (activity ? "问活动、找人" : "找人") : "问活动"}</em>
    </button>
  );
}

export function Features({ home, open }: HomeProps) {
  const [text, action] = profileCopy[home.profile.state];
  const assistant = assistantOpen(home);
  return (
    <section className="mh-features" aria-label="画像和推荐">
      <button type="button" className="mh-profile" onClick={() => open("profile")}>
        <strong>{home.profile.title}</strong>
        <small>{text}</small>
        <img src="/avatars/default-rect.png" alt="" />
        <em>{action}</em>
      </button>
      {assistant ? <ActivityAssistant home={home} open={open} /> : <Find home={home} open={open} />}
      {assistant && earlyReview(home) && <ConnectionHistory open={open} />}
    </section>
  );
}

function slotState({ status, focus }: MemberHomeSlot) {
  if (status === "upcoming" || status === "blocked" || status === "readonly") return "mh-later";
  return focus ? "mh-hot" : "";
}

export function Tools({ home, open }: HomeProps) {
  const enabled = home.slots.filter(
    (item) => item.status !== "closed" && item.status !== "unavailable",
  );
  if (!enabled.length) return null;
  return (
    <nav className="mh-tools mh-card" aria-label="活动入口" data-count={enabled.length}>
      {enabled.map((slot) => (
        <button
          type="button"
          key={slot.kind}
          data-kind={slot.kind}
          data-status={slot.status}
          title={slot.status === "upcoming" ? slot.detail : undefined}
          aria-label={slot.status === "upcoming" ? slot.label + "，" + slot.detail : undefined}
          className={`mh-slot ${slotState(slot)}`}
          onClick={() => open(slot.kind)}
        >
          <i>
            <Icon name={slot.kind} />
          </i>
          <b>{slot.label}</b>
          <span>
            {slot.status === "upcoming" ? openingTime(slot.activity?.opens_at, home) : slot.detail}
          </span>
        </button>
      ))}
    </nav>
  );
}

export function Tabs({
  open,
  eventId,
  onHome,
  back,
}: Pick<HomeProps, "open"> & { eventId: string; onHome: boolean; back: () => void }) {
  return (
    <nav className="mh-tabs" aria-label="主导航">
      <button type="button" aria-current={onHome ? "page" : undefined} onClick={back}>
        <Icon name="home" />
        主页
      </button>
      <button type="button" onClick={() => open("recommend")}>
        <Icon name="find" />
        找人
      </button>
      <a href={`/inbox?event_id=${eventId}`}>
        <Icon name="inbox" />
        消息
      </a>
      <a href={`/me?event=${eventId}`}>
        <Icon name="me" />
        我的
      </a>
    </nav>
  );
}
