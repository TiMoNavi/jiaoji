/**
 * 单进程部署时的活动与报名装配：对话、画像发布状态、账号名片没传的就用同一个库里的实现。
 * 独立部署的服务（services/event、services/signup）没有这些默认值，只能传远程客户端。
 */
import { createConversations } from "@jiaoji/agent/public";
import type { Db } from "@jiaoji/db";
import { createEventModule as createModule } from "@jiaoji/event";
import { createPlazaService as createPlaza } from "@jiaoji/event/plaza";
import { createEventApi as createApi } from "@jiaoji/event/public";
import { createEventService as createService } from "@jiaoji/event/service";
import { createEventTools as createTools } from "@jiaoji/event/tools";
import { createPublicationReader } from "@jiaoji/profile/public";
import { createRosterApi } from "@jiaoji/roster/public";
import { createShareModule } from "@jiaoji/share";
import { createSignupModule } from "@jiaoji/signup";
import {
  createSignupApi as createSignupHandlers,
  createSignupService,
} from "@jiaoji/signup/public";
import { createActivityApi } from "./activity";
import { localCards } from "./identity";

export type { EventAuthentication } from "@jiaoji/event";

const publicationsOf = (db: Db) => ({
  async publishedUserIds({ ids }: { ids: string[] }) {
    return createPublicationReader(db).publicationList(ids);
  },
});

type ServiceArgs = Parameters<typeof createService>;
type SignupDeps = Parameters<typeof createSignupService>[1];

/** 活动只在问它的时候才建服务，免得活动和报名两个服务互相等对方先建好 */
const gatesOf = (db: Db, clock?: () => Date): SignupDeps["events"] => ({
  beginJoin: ({ invite_code }) => createEventService(db, clock).beginJoin(invite_code),
  finishJoin: ({ token }) => createEventService(db, clock).finishJoin(token),
  gates: async (input) => ({
    events: await createEventService(db, clock).gates(input),
  }),
});

function signupDeps(
  db: Db,
  clock?: () => Date,
  publications: SignupDeps["publications"] = publicationsOf(db),
  cards: SignupDeps["cards"] = localCards(db),
): SignupDeps {
  return { clock, events: gatesOf(db, clock), publications, cards, rosters: createRosterApi(db) };
}

export function createSignupApi(db: Db, clock?: () => Date) {
  return createSignupHandlers(createSignupService(db, signupDeps(db, clock)));
}

/** 给别的模块用的报名接口 */
export const localSignups = createSignupApi;

function localRosters(db: Db, clock?: ServiceArgs[1]) {
  return createRosterApi(db, {
    events: { brief: (input) => createEventApi(db).brief(input) },
    signups: { membership: (input) => localSignups(db, clock).membership(input) },
  });
}

function eventActivities(db: Db, clock?: ServiceArgs[1]): NonNullable<ServiceArgs[7]> {
  const boards = () => createActivityApi(db, localSignups(db, clock));
  return {
    presetStatus: (input) => boards().presetStatus(input),
    applyPreset: (input) => boards().applyPreset(input),
    copyConfiguration: (input) => boards().copyConfiguration(input),
  };
}

export function createEventService(
  db: Db,
  clock?: ServiceArgs[1],
  objects?: ServiceArgs[2],
  conversations: ServiceArgs[3] = createConversations(db),
  signups?: ServiceArgs[4],
  cards: ServiceArgs[5] = localCards(db),
): ReturnType<typeof createService> {
  return createService(
    db,
    clock,
    objects,
    conversations,
    signups ?? localSignups(db, clock),
    cards,
    localRosters(db, clock),
    eventActivities(db, clock),
  );
}

export function createEventTools(
  db: Db,
  service: Parameters<typeof createTools>[1],
  clock?: Parameters<typeof createTools>[2],
  conversations: Parameters<typeof createTools>[3] = createConversations(db),
) {
  return createTools(db, service, clock, conversations);
}

type ModuleOptions = Parameters<typeof createModule>[3];
type Optional = "conversations" | "signups" | "cards" | "rosters";

/** 活动和报名两个服务的路由装在一起；service 上两边的方法都有 */
export function createEventModule(
  db: Db,
  authenticate: Parameters<typeof createModule>[1],
  origin: string,
  options: Omit<ModuleOptions, Optional> &
    Partial<Pick<ModuleOptions, Optional>> & { publications?: SignupDeps["publications"] } = {},
) {
  const { publications, ...rest } = options;
  const cards = options.cards ?? localCards(db);
  const signup = createSignupModule(
    db,
    authenticate,
    origin,
    signupDeps(db, options.clock, publications, cards),
  );
  const event = createModule(db, authenticate, origin, {
    ...rest,
    conversations: options.conversations ?? createConversations(db),
    rosters: options.rosters ?? localRosters(db, options.clock),
    activities: options.activities ?? eventActivities(db, options.clock),
    signups: options.signups ?? createSignupHandlers(signup.service),
    cards,
  });
  const share = createShareModule(authenticate, origin, {
    events: createApi(event.service, event.plaza),
    signups: createSignupHandlers(signup.service),
    objects: options.objects,
  });
  const register: typeof event.register = (api) => {
    share.register(api);
    signup.register(api);
    event.register(api);
  };
  return { ...event, register, service: combinedService(event, signup, share) };
}

function combinedService(
  event: ReturnType<typeof createModule>,
  signup: ReturnType<typeof createSignupModule>,
  share: ReturnType<typeof createShareModule>,
) {
  const { join, leave, members, setMember, setDuties, people, admit } = signup.service;
  const { currentEventId, matchEventId } = signup.service;
  const { publicByCode, replacePoster, poster } = share.service;
  return Object.assign({}, event.service, {
    publicByCode,
    replacePoster,
    poster,
    join,
    leave,
    members,
    setMember,
    setDuties,
    people,
    admit,
    currentEventId,
    matchEventId,
  });
}

type PlazaOptions = Parameters<typeof createPlaza>[1];
type PlazaOptional = "cards" | "signups";

export function createPlazaService(
  db: Db,
  options: Omit<PlazaOptions, PlazaOptional> & Partial<Pick<PlazaOptions, PlazaOptional>> = {},
) {
  return createPlaza(db, {
    ...options,
    cards: options.cards ?? localCards(db),
    signups: options.signups ?? localSignups(db, options.clock),
  });
}

export function createEventApi(
  db: Db,
  service: Parameters<typeof createApi>[0] = createEventService(db),
) {
  return createApi(service, {
    notificationAvailable: (input) =>
      createEventModule(db, async () => null, "http://localhost").plaza.notificationAvailable(
        input,
      ),
  });
}
