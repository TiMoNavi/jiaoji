import { randomUUID } from "node:crypto";
import type { EventContext } from "@jiaoji/schema";
import type { ChatFn } from "../../src/models";
import { createMatchService, MemorySessions, type MatchData } from "../../src/service";
import { sessionKey } from "../../src/service/sessions";
import type { MatchCard } from "../../src/types";
import { eventId, happening, recordedChat, scenes, support, team, viewerId } from "./match-context";

export const owner = { userId: viewerId, conversationId: randomUUID() };
export const browseArgs = { limit: 8, offset: 0 };
export const findArgs = { query: "想认识做室内导览的人" };

export function dialogueState() {
  const candidate = support();
  return {
    event: happening(scenes[2]!) as EventContext | null,
    cards: [candidate],
    profiles: new Map([
      [candidate.userId, { id: candidate.userId, name: "段小槐", tagline: "室内导览" }],
    ]),
    viewer: { ...team(), userId: viewerId } as MatchCard | null,
    unavailable: false,
    memberReads: 0,
    eventReads: 0,
    pool: undefined as string[] | null | undefined,
  };
}

type State = ReturnType<typeof dialogueState>;

function liveData(state: State): MatchData {
  return {
    async members() {
      state.memberReads += 1;
      return structuredClone(state.cards);
    },
    async ownCard() {
      return structuredClone(state.viewer);
    },
    async card(_event, _user, target) {
      return structuredClone(state.cards.find((card) => card.userId === target) ?? null);
    },
    async profile(_event, _user, target) {
      return structuredClone(state.profiles.get(target) ?? null);
    },
    async pool() {
      return state.pool === undefined ? state.cards.map((card) => card.userId) : state.pool;
    },
  };
}

export function dialogue(state = dialogueState(), includeEvent = true) {
  const sessions = new MemorySessions();
  const recorder = recordedChat();
  const chat: ChatFn = async (request) => {
    if (state.unavailable) throw new Error("假模型不可用");
    return recorder.chat(request);
  };
  const data = liveData(state);
  const service = createMatchService({
    chat,
    data,
    sessions,
    eventContext: includeEvent
      ? async () => {
          state.eventReads += 1;
          return structuredClone(state.event);
        }
      : undefined,
    resolveEvent: async () => eventId,
    now: () => Date.parse("2026-12-27T09:00:00Z"),
    random: () => 0,
  });
  return { state, service, data, sent: recorder.sent, sessions, key: sessionKey(owner) };
}
