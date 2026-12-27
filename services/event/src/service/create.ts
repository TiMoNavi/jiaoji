import { readSchedule } from "../phases/read";
import { retentionDue } from "../retention";
import { editSchedule } from "../phases/manage";
import { createEventRuntime, type EventRuntime } from "./runtime";
import { create, get, update } from "./draft";
import { chat } from "./conversation";
import { readPoster, setPoster } from "./poster";
import { memberHome } from "./member-home";
import { duplicate, setup, resume } from "../setup/service";
import { endNow, publish, remove, resetCode } from "./lifecycle";
import { brief, context, gates, hosts, invite, mine } from "./views";
import { beginJoin, finishJoin } from "./join-checks";
import { beginRosterChange, finishRosterChange } from "./enrollment";
import type { EventSignups, EventRosters, EventActivities } from "./types";
import type { EventRead } from "@jiaoji/schema";
import { memberOf } from "./members";
import type { Db } from "@jiaoji/db";
import type { CardReader, Conversations, ObjectStore } from "@jiaoji/server";

function expose(runtime: EventRuntime) {
  const { chats } = runtime;
  return {
    create: create.bind(null, runtime),
    phases: readSchedule.bind(null, runtime),
    editPhases: editSchedule.bind(null, runtime),
    get: get.bind(null, runtime),
    update: update.bind(null, runtime),
    async openChat(userId: string, eventId: string) {
      await this.get(userId, eventId);
      return chats.create(userId, "event", eventId);
    },
    chat: chat.bind(null, runtime),
    async posterOf(userId: string, eventId: string): Promise<string | null> {
      return (await this.get(userId, eventId)).settings.poster_id ?? null;
    },
    memberHome: memberHome.bind(null, runtime),
    retentionDue: retentionDue.bind(null, runtime),
    readPoster: readPoster.bind(null, runtime),
    setPoster: setPoster.bind(null, runtime),
    publish: publish.bind(null, runtime),
    resetCode: resetCode.bind(null, runtime),
    setup: setup.bind(null, runtime),
    resume: resume.bind(null, runtime),
    duplicate: duplicate.bind(null, runtime),
    remove: remove.bind(null, runtime),
    endNow: endNow.bind(null, runtime),
    mine: mine.bind(null, runtime),
    invite: invite.bind(null, runtime),
    hosts: hosts.bind(null, runtime),
    brief: brief.bind(null, runtime),
    beginJoin: beginJoin.bind(null, runtime),
    finishJoin: finishJoin.bind(null, runtime),
    beginRosterChange: beginRosterChange.bind(null, runtime),
    finishRosterChange: finishRosterChange.bind(null, runtime),
    gates: gates.bind(null, runtime),
    context: context.bind(null, runtime),
  };
}

export type EventService = ReturnType<typeof createEventService>;

export function createEventRead(signups: EventSignups, service: EventService): EventRead {
  return {
    context: (eventId) => service.context(eventId),
    async isMember(eventId, userId) {
      return (await memberOf(signups, eventId, userId))?.state === "active";
    },
    async lensOf(eventId) {
      return (await service.context(eventId))?.profile.lens.lens ?? null;
    },
  };
}

export function createEventService(
  db: Db,
  clock = () => new Date(),
  objects: ObjectStore | undefined,
  chats: Conversations,
  signups: EventSignups,
  cardsOf: CardReader,
  rosters: EventRosters,
  activities?: EventActivities,
) {
  return expose(
    createEventRuntime(db, clock, objects, chats, signups, cardsOf, rosters, activities),
  );
}
