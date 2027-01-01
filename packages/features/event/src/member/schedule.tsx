import { blockDefinition, type ActivityHomeSession, type MemberHome } from "@jiaoji/schema";
import { CloudState } from "@jiaoji/web-kit/sky";
import { slotId } from "./entries";
import type { HomeProps } from "./types";
import { localTime } from "./time";

type Schedule = MemberHome["schedule"];
const titles: Record<Schedule["mode"], string> = {
  current: "正在进行",
  upcoming: "接下来",
  break: "休息时间",
  recap: "活动回顾",
  basic: "活动安排",
  empty: "活动安排",
  unavailable: "活动安排",
};

function Session({ item, zone, now }: { item: ActivityHomeSession; zone: string; now?: boolean }) {
  const start = localTime(item.starts_at, zone);
  const time = item.ends_at ? `${start}–${localTime(item.ends_at, zone)}` : start;
  const notes = [now ? time : "", item.track, item.location, item.speaker].filter(Boolean);
  return (
    <li className="mh-row">
      <time dateTime={item.starts_at} data-now={!!now}>
        {now ? "现在" : start}
      </time>
      <div>
        <b>{item.title}</b>
        {item.favorite && <span aria-label="已收藏"> ★</span>}
        {notes.length > 0 && <p>{notes.join(" · ")}</p>}
      </div>
    </li>
  );
}

function EmptySchedule({ text }: { text: string }) {
  return (
    <li>
      <CloudState compact>{text}</CloudState>
    </li>
  );
}

function Timeline({ mode, zone }: { mode: Schedule; zone: string }) {
  switch (mode.mode) {
    case "current":
      return (
        <>
          <Session item={mode.current} zone={zone} now />
          {mode.next && <Session item={mode.next} zone={zone} />}
        </>
      );
    case "upcoming":
      return mode.upcoming.map((item) => <Session key={item.target_id} item={item} zone={zone} />);
    case "break":
      return mode.next ? (
        <Session item={mode.next} zone={zone} />
      ) : (
        <EmptySchedule text="暂时没有后续环节" />
      );
    case "recap":
    case "basic":
      if (mode.mode === "recap" && mode.previous)
        return <Session item={mode.previous} zone={zone} />;
      return mode.agenda.length ? (
        mode.agenda.slice(0, 2).map(({ title, time }, i) => (
          <li key={i} className="mh-row">
            <time>{time}</time>
            <b>{title}</b>
          </li>
        ))
      ) : (
        <EmptySchedule text="没有更多安排" />
      );
    default:
      return <EmptySchedule text={mode.message} />;
  }
}

export function ScheduleCard({ home, open }: HomeProps) {
  const mode = home.schedule;
  const current =
    mode.mode === "current"
      ? mode.current
      : mode.mode === "upcoming"
        ? mode.upcoming[0]
        : mode.mode === "break"
          ? mode.next
          : mode.mode === "recap"
            ? mode.previous
            : null;
  const full = home.slots.find(
    (slot) =>
      slot.activity &&
      blockDefinition(slot.kind).provides.includes("sessions") &&
      (!current || slotId(slot) === current.activity_id),
  );
  const retry = mode.mode === "unavailable";
  return (
    <section className="mh-card mh-agenda">
      <div className="mh-heading">
        <h2>{titles[mode.mode]}</h2>
        <button
          type="button"
          onClick={() => open(retry ? "retry" : (full?.kind ?? "intro"), full && slotId(full))}
        >
          {retry ? "重试" : full ? "全部" : "活动详情"}
        </button>
      </div>
      <ol>
        <Timeline mode={mode} zone={home.time_zone} />
      </ol>
    </section>
  );
}
