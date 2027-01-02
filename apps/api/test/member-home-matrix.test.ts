import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import {
  type ActivityKind,
  type EventTemplateId,
  type ActivityHomeModule,
  type MemberHome,
  type PhaseGuide,
} from "@jiaoji/schema";
import { field, read } from "./member-home-samples";
import { historicalScene } from "./member-home-historical";
import { eventWalk } from "./member-home-walk";

type Status = ActivityHomeModule["status"];
// 这张历史对照表的七列有固定顺序。新引擎不应给旧活动增加未配置的占位。
const historicalKinds = [
  "schedule",
  "checkin",
  "team",
  "board",
  "contest",
  "tasks",
  "lottery",
] as const satisfies readonly ActivityKind[];
type Example = [button: string, focus: PhaseGuide["focus"][number], states: Status[]];
const upcoming = "upcoming",
  available = "available",
  completed = "completed",
  readonly = "readonly",
  closed = "closed";
const noCompetition: Status[] = [closed, closed, closed, closed, closed];
const samples = {
  hackathon: {
    signup: [
      "去做画像",
      "schedule",
      [available, upcoming, available, upcoming, upcoming, upcoming, upcoming],
    ],
    team: [
      "去组队",
      "team",
      [available, completed, available, upcoming, upcoming, available, upcoming],
    ],
    build: [
      "提交作品",
      "board",
      [available, completed, completed, available, upcoming, available, upcoming],
    ],
    demo: [
      "去投票",
      "contest",
      [available, completed, completed, completed, available, available, upcoming],
    ],
    after: [
      "看收件箱",
      "plaza",
      [readonly, completed, completed, readonly, readonly, completed, readonly],
    ],
  },
  academy: {
    pre: ["去做画像", "schedule", [available, upcoming, ...noCompetition]],
    checkin: ["去签到", "checkin", [available, available, ...noCompetition]],
    during: ["看课堂安排", "schedule", [available, completed, ...noCompetition]],
    wrap: ["查签到记录", "checkin", [available, completed, ...noCompetition]],
    after: ["填写反馈", "schedule", [readonly, completed, ...noCompetition]],
  },
  academic: {
    pre: ["去做画像", "schedule", [available, upcoming, ...noCompetition]],
    checkin: ["选场次", "schedule", [available, available, ...noCompetition]],
    session: ["查看报告", "schedule", [available, completed, ...noCompetition]],
    break: ["看交流地点", "schedule", [available, completed, ...noCompetition]],
    after: ["看会后资料", "schedule", [readonly, completed, ...noCompetition]],
  },
  forum: {
    pre: ["去做画像", "schedule", [available, upcoming, ...noCompetition]],
    talk: ["查看演讲", "schedule", [available, completed, ...noCompetition]],
    panel: ["找圆桌", "schedule", [available, completed, ...noCompetition]],
    expo: ["看展位图", "plaza", [available, completed, ...noCompetition]],
    after: ["查看案例", "plaza", [readonly, completed, ...noCompetition]],
  },
  casual: {
    checkin: ["去做画像", "plaza", [closed, upcoming, closed, closed, closed, upcoming, upcoming]],
    icebreak: [
      "玩破冰问答",
      "checkin",
      [closed, available, closed, closed, closed, upcoming, upcoming],
    ],
    group: ["去打卡", "tasks", [closed, completed, closed, closed, closed, available, upcoming]],
    free: [
      "看抽奖资格",
      "lottery",
      [closed, completed, closed, closed, closed, completed, available],
    ],
    after: ["打开相册", "plaza", [closed, completed, closed, closed, closed, completed, readonly]],
  },
  custom: {
    pre: ["去做画像", "plaza", Array<Status>(7).fill(closed)],
    checkin: ["看集合点", "plaza", Array<Status>(7).fill(closed)],
    during: ["打开路线图", "plaza", Array<Status>(7).fill(closed)],
    wrap: ["分享观察", "plaza", Array<Status>(7).fill(closed)],
    after: ["看路线回顾", "plaza", Array<Status>(7).fill(closed)],
  },
} satisfies Partial<Record<EventTemplateId, Record<string, Example>>>;
type OriginalTemplate = keyof typeof samples;
const originals = Object.keys(samples) as OriginalTemplate[];
const walk: Record<OriginalTemplate, Record<string, Example>> = samples;

function checkLocked(home: MemberHome, goal: string) {
  expect(home.profile).toMatchObject({ title: "我的画像", state: "empty", action: "start" });
  expect(home.recommend).toMatchObject({
    title: "帮我找人",
    state: "locked",
    action: "start",
    goal,
  });
  expect(home.recommend.return_to).toEqual({ event_id: home.event_id, via: home.recommend.via });
  expect(home.notifications?.items).toHaveLength(2);
  expect(home.notifications?.unread_count).toBe(3);
}

function checkRecorded(home: MemberHome, template: OriginalTemplate, phase: string) {
  const [label, focus, sample] = walk[template][phase]!;
  const expected = [...sample];
  // 联测本人交件、比赛公布且抽中画册，回顾时仍可核对本人完成状态。
  if (phase === "after" && template === "hackathon") {
    expected[3] = expected[4] = expected[6] = completed;
    expect(home.slots[4]?.detail).toBe("看结果");
  }
  if (phase === "after" && template === "casual") expected[6] = completed;
  if (phase === "after" && expected[6] === completed) expect(home.slots[6]?.detail).toBe("看结果");
  expect(
    home.slots.map((slot) => slot.status),
    phase,
  ).toEqual([...expected, available]);
  expect(
    home.slots.filter((slot) => slot.focus).map((slot) => slot.kind),
    phase,
  ).toEqual([focus]);
  const custom: Record<string, string> = { during: "查看活动安排", after: "看活动回顾" };
  const button = template === "custom" ? (custom[phase] ?? label) : label;
  expect(home.main.button.label, phase).toBe(button);
  if (expected[0] === available) expect(home.slots[0]?.activity?.actions).toContain("favorite");
  if (template === "hackathon" && phase !== "signup") {
    const tasks: Record<string, string> = {
      team: "2 / 6",
      build: "4 / 6",
      demo: "5 / 6",
      after: "6 / 6",
    };
    expect(home.slots[5]?.detail).toBe(tasks[phase]);
  }
  for (const slot of home.slots) {
    if (slot.status === "closed") expect(slot.activity).toBeNull();
    if (slot.status === "upcoming") {
      expect(slot.activity?.opens_at).toBeTruthy();
      expect(slot.activity?.actions.filter((action) => action !== "view")).toEqual([]);
    }
  }
}

describe("按真实模板接线和时钟，逐段对照本人现场操作后的八格", () => {
  let memory: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    memory = await createTestDb();
  }, 60_000);
  afterAll(async () => memory?.pg.close());

  test.each(originals)(
    "%s 从会前到结束",
    async (template) => {
      const day = await eventWalk(memory.db as unknown as Db, template);
      expect((await day.status()).issues).toEqual([]);
      for (const [index, phase] of day.event.phases.entries()) {
        await day.enterPhase(index);
        const locked = await day.visit("empty");
        expect(locked.issues).toEqual([]);
        expect(locked.event_id).toBe(day.event.id);
        expect(locked.as_of).toBe(day.event.as_of);
        expect(locked.current_phase).toBe(phase.id);
        checkLocked(locked, phase.goal);
        checkRecorded(locked, template, phase.id);
        const unlocked = await day.visit("published");
        expect(unlocked.slots).toEqual(locked.slots);
        expect(unlocked.recommend.action).toBe(locked.recommend.via);
        await day.leavePhase(index);
      }
    },
    30_000,
  );
});

for (const template of originals) {
  const { event } = historicalScene(template);
  for (const phase of event.phases) {
    test(`${template}/${phase.id}·一条主线、八个状态和本段找人方向`, async () => {
      const [button, focus, states] = walk[template][phase.id]!;
      const { event, activity, sources } = historicalScene(template);
      event.current_phase = phase.id;
      event.ended = activity.ended = phase.id === "after";
      event.next_phase_at = phase.until ?? null;
      event.as_of = activity.as_of = phase.starts_at ?? "2031-09-15T23:00:00.000Z";
      const guide = event.phases.find((item) => item.id === phase.id)!.guide!;
      // 本场自定义了散步主题，验证主办方改的按钮不会被模板覆盖。
      if (template === "custom") guide.button.label = button;
      activity.modules = historicalKinds.map((kind, index) => field(kind, states[index])).reverse();
      const home = await read(sources);
      expect(home.current_phase).toBe(phase.id);
      expect(home.phases.map((item) => item.id)).toEqual(event.phases.map((item) => item.id));
      expect(home.main).toMatchObject({
        skippable: true,
        headline: guide.headline,
        button: { label: button },
      });
      expect(home.main.steps.map((step) => step.label)).toEqual(
        guide.steps.map((step) => step.label),
      );
      expect(home.slots.map((slot) => slot.kind)).toEqual([...historicalKinds, "plaza"]);
      expect(home.slots.map((slot) => slot.status)).toEqual([...states, available]);
      expect(home.slots.filter((slot) => slot.focus).map((slot) => slot.kind)).toEqual([focus]);
      checkLocked(home, phase.goal);
      sources.profiles.home = async () => ({ state: "published" });
      const published = await read(sources);
      expect(published.slots).toEqual(home.slots);
      expect(published.recommend).toMatchObject({ action: home.recommend.via, return_to: null });
      expect(published.main.button.label).toBe(
        guide.button.target === "profile" ? "查看我的画像" : button,
      );
    });
  }
}
