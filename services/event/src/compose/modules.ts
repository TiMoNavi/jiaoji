import { createSignupModule } from "@jiaoji/signup";
import { createSignupApi } from "@jiaoji/signup/public";
import { createRosterModule } from "@jiaoji/roster";
import { createRosterApi, createRosterService, eligibleUsers } from "@jiaoji/roster/public";
import { createActivityModule } from "@jiaoji/activity";
import { createActivityApi } from "@jiaoji/activity/public";
import { createShareModule } from "@jiaoji/share";
import { createNotifyModule } from "@jiaoji/notify";
import { targetResolver } from "@jiaoji/notify/compose";
import { memoryRateLimiter } from "@jiaoji/service-kit";
import { remoteConversations } from "@jiaoji/server";
import { createEventModule } from "../index";
import { createEventApi, eventAccess, eventHosts } from "../public";
import type { Clients, EventServiceOptions } from "./clients";

export const ATTEMPTS = { limit: 10, windowMs: 3600_000 };

// 先装配无回调的读取函数，再装配写入和页面。跨模块事务只经公开函数传递，只返回本人所需的资格。
function participants(options: EventServiceOptions, clients: Clients) {
  const { db, origin, clock, attempts = memoryRateLimiter(ATTEMPTS) } = options;
  const { identity, onboarding, cards, profiles, session, files } = clients;
  const access = eventAccess(db, cards);
  const signup = createSignupModule(db, session, origin, {
    clock,
    cards,
    events: access,
    publications: profiles,
    rosters: { eligibleUsers },
  });
  const signups = createSignupApi(signup.service);
  const common = { events: access, signups, clock };
  const rosters = createRosterApi(db, common);
  const directory = createRosterService(db, { ...common, identity, onboarding, attempts });
  const roster = createRosterModule(directory, session, origin);
  const activity = createActivityModule(db, session, origin, {
    events: { gates: access.gates, hosts: eventHosts(db, cards, signups) },
    files,
    cards,
    clock,
    signups,
  });
  const activities = createActivityApi(db, signups, activity.report, access, profiles, clock);
  return { signup, signups, roster, rosters, activity, activities };
}

export function modules(options: EventServiceOptions, clients: Clients) {
  const { db, clock, origin, drafts, drafter, objects, introductionWindowMs } = options;
  const setup = { clock, drafts, drafter, objects };
  const { cards, session, agent, identity, contacts } = clients;
  const { signup, signups, roster, rosters, activity, activities } = participants(options, clients);
  const event = createEventModule(db, session, origin, {
    ...setup,
    cards,
    signups,
    rosters,
    activities,
    conversations: remoteConversations(agent),
  });
  const events = createEventApi(event.service, event.plaza);
  const share = createShareModule(session, origin, { events, signups, objects });
  const sources = {
    identity,
    events,
    signups,
    clock,
    introductionWindowMs,
    availableIntroductions: contacts.availableIntroductions,
    notificationTarget: targetResolver({
      event: events.notificationTarget,
      activity: activities.notificationTarget,
      contact: contacts.notificationTarget,
    }),
  };
  const notify = createNotifyModule(db, session, origin, sources);
  return {
    routes: [share, signup, roster, activity, notify, event].map((module) => module.register),
    tools: [...event.tools, ...activity.tools],
    events,
    signups,
    rosters,
    activities,
    sources,
    notifications: notify.service,
  };
}
export type Modules = ReturnType<typeof modules>;
