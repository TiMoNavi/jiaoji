import { createSignupModule } from "@jiaoji/signup";
import { createSignupApi } from "@jiaoji/signup/public";
import { createRosterModule } from "@jiaoji/roster";
import { createRosterApi, createRosterService, eligibleUsers } from "@jiaoji/roster/public";
import { createActivityModule } from "@jiaoji/activity";
import { createActivityApi, removeInstanceFeedback } from "@jiaoji/activity/public";
import { removeInstancePosts } from "../plaza/create";
import { createShareModule } from "@jiaoji/share";
import { createNotifyModule } from "@jiaoji/notify";
import { targetResolver } from "@jiaoji/notify/compose";
import { memoryRateLimiter } from "@jiaoji/service-kit";
import type { Transaction } from "../service/types";
import { eq } from "drizzle-orm";
import { events as eventRows } from "../db";
import { gateOf } from "../service/presentation";
import { UpdateFeed } from "../updates/feed";
import { createEventModule } from "../index";
import { createEventApi, createEventChatApi, eventAccess, eventHosts } from "../public";
import type { Clients, EventServiceOptions } from "./clients";

export const ATTEMPTS = { limit: 10, windowMs: 3600_000 };

// 先装配无回调的读取函数，再装配写入和页面。跨模块事务只经公开函数传递，只返回本人所需的资格。
function participants(options: EventServiceOptions, clients: Clients) {
  const { db, origin, clock, attempts = memoryRateLimiter(ATTEMPTS) } = options;
  const { identity, onboarding, cards, session, files } = clients;
  const access = eventAccess(db, cards);
  const signup = createSignupModule(db, session, origin, {
    clock,
    cards,
    events: access,
    rosters: { eligibleUsers },
  });
  const signups = createSignupApi(signup.service);
  const common = { events: access, signups, clock };
  const rosters = createRosterApi(db, common);
  const directory = createRosterService(db, { ...common, identity, onboarding, attempts });
  const roster = createRosterModule(directory, session, origin);
  const activity = createActivityModule(db, session, origin, {
    events: {
      gates: access.gates,
      lockedGate: access.lockedGate,
      widgetEntries: access.widgetEntries,
      hosts: eventHosts(db, cards, signups),
    },
    files,
    cards,
    clock,
    signups,
  });
  const activities = createActivityApi(db, signups, activity.report, access, clock);
  return { signup, signups, roster, rosters, activity, activities };
}

async function removeWidget(tx: Transaction, eventId: string, instanceId: string) {
  await removeInstanceFeedback(tx, eventId, instanceId);
  return removeInstancePosts(tx, eventId, instanceId);
}

function signupJobs({ service }: ReturnType<typeof createSignupModule>) {
  return {
    finishReviews: service.finishReviews,
    eraseParticipant: service.eraseParticipant,
    resumeWaitlist: (tx: Transaction, eventId: string, key: string) =>
      service.resumeWaitlist(tx, eventId, key, async () => {
        const [row] = await tx.select().from(eventRows).where(eq(eventRows.id, eventId));
        return row && gateOf(row);
      }),
  };
}

function notifyTarget(
  events: ReturnType<typeof createEventApi>,
  activities: ReturnType<typeof createActivityApi>,
) {
  return targetResolver({
    event: events.notificationTarget,
    activity: activities.notificationTarget,
  });
}

export function modules(options: EventServiceOptions, clients: Clients) {
  const { db, clock, origin, drafts, drafter, objects, introductionWindowMs } = options;
  const updates = new UpdateFeed();
  const setup = { clock, drafts, drafter, objects, updates };
  const { cards, session, identity } = clients;
  const { signup, signups, roster, rosters, activity, activities } = participants(options, clients);
  const event = createEventModule(db, session, origin, {
    ...setup,
    cards,
    signups,
    rosters,
    activities: { ...activities, removeWidget },
  });
  const events = createEventApi(event.service, event.plaza);
  const share = createShareModule(session, origin, { events, signups, objects });
  const sources = {
    identity,
    events,
    signups,
    clock,
    introductionWindowMs,
    notificationTarget: notifyTarget(events, activities),
  };
  const notify = createNotifyModule(db, session, origin, sources);
  return {
    updates,
    ...signupJobs(signup),
    routes: [share, signup, roster, activity, notify, event].map((module) => module.register),
    tools: [...event.tools, ...activity.tools],
    events: { ...events, ...createEventChatApi(event.service) },
    signups,
    rosters,
    activities,
    sources,
    notificationApi: notify.internal,
    notifications: notify.service,
  };
}
export type Modules = ReturnType<typeof modules>;
