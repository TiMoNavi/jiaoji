import { randomUUID } from "node:crypto";
import type { ProfileCandidate } from "@jiaoji/schema";
import { vi } from "vitest";
import { createScopedMatch } from "../../src/dialogue";
import { createDiscovery, type DiscoveryOptions } from "../../src/discovery";
import { decideExposure, InMemoryExposure } from "../../src/exposure";
import { createMatchData } from "../../src/member-data";
import type { ChatFn } from "../../src/models";
import { MemorySessions } from "../../src/service";
import { fact, needs } from "./evidence-input";
import { recorded } from "./recorded";

type Room = ReturnType<typeof recorded>;
type Role = ProfileCandidate["cite"][number]["role"];

function roster({ s, policy }: Room) {
  const { sources } = policy;
  const names = new Map<string, string>();
  const page = sources.profiles.matchPage;
  sources.profiles.matchPage = async (query) => {
    const data = await page(query);
    data.page!.owner.displayName = names.get(query.user_id) ?? "本场成员";
    return data;
  };
  const read = sources.events.gates;
  sources.events.gates = async (input) => {
    const response = await read(input);
    return {
      events: response.events.map((gate) => ({ ...gate, people_visibility: "members" as const })),
    };
  };
  s.members.splice(1);
  s.people.splice(1);
  s.needs.clear();
  function add(name: string, text: string, role: Role = "evidence") {
    const id = randomUUID();
    const line = fact(text, role);
    if (role === "identity" || role === "now") line.block = "about";
    const person = { user_id: id, pub_no: 1, rank: [line, fact("评分专用材料")], cite: [line] };
    s.members.push({ id, admission_id: randomUUID(), role: "member" });
    s.people.push(person);
    s.needs.set(id, needs("不可转发的活动计划", true));
    names.set(id, name);
    return person;
  }
  return { names, add };
}

function limits({ s, policy, claim, journal }: Room) {
  const ledger = new InMemoryExposure(+s.at);
  const skipped = new Set<string>();
  const allowed = (id: string) => !decideExposure(id, ledger);
  vi.mocked(journal.excluded).mockResolvedValue(skipped);
  claim.mockImplementation(async (input) => ({
    ids: input.candidates
      .map((row) => row.userId)
      .filter(allowed)
      .slice(0, input.limit),
    unavailable: false,
  }));
  const options: DiscoveryOptions = {
    ...policy,
    reviewExposure: async (ids) => new Set(ids.filter(allowed)),
  };
  return { ledger, skipped, options };
}

// 观察真正写给批量评估的资料，模型替身不做语义判断。仅在指定原话时回一条可核验的选择。
interface Assessment {
  criterion?: string;
  claim?: string;
  quote?: string;
}

function observedModel(question: string, select?: string, assessment?: Assessment) {
  const prompts: string[] = [];
  const seen: string[] = [];
  const chat: ChatFn = async ({ user, label }) => {
    prompts.push(user);
    if (label === "意图理解")
      return { content: JSON.stringify({ status: "ok", intent: { goal: question } }) };
    if (label === "需求推理") {
      const text = assessment?.criterion;
      const criteria = [{ id: "c1", text, importance: "must" }];
      return { content: JSON.stringify(text ? [{ label: "相关人士", criteria }] : []) };
    }
    if (label !== "批量评估") return { content: "{}" };
    const candidates = [...user.matchAll(/<candidate id="(c\d+)">([\s\S]*?)<\/candidate>/gu)];
    const rows = [];
    for (const [, candidate, body] of candidates) {
      const first = /<fact id="(r\d+)"[^>]*>([^<]+)<\/fact>/u.exec(body!);
      if (!first) throw new Error("候选缺少经授权的原话");
      const [, id, quote] = first;
      seen.push(quote!);
      if (quote !== select) continue;
      const fit = {
        criterion: "c1",
        level: 2,
        facts: [id],
        quote: assessment?.quote ?? quote,
        claim: assessment?.claim,
      };
      rows.push({ candidate, fits: [fit] });
    }
    return { content: JSON.stringify(rows) };
  };
  return { chat, prompts, seen };
}

export function candidateRoom(question: string, select?: string, assessment?: Assessment) {
  const room = recorded();
  const { s, claim } = room;
  const { add, names } = roster(room);
  const { ledger, skipped, options } = limits(room);
  const { chat, prompts, seen } = observedModel(question, select, assessment);
  const { sources } = options;
  const activities = {
    pool: async () => ({ ids: [...names.keys()] }),
    projects: async () => ({ items: [] }),
  };
  const owner = { userId: s.actor, eventId: s.eventId, conversationId: randomUUID() };
  s.needs.set(s.actor, needs(question));
  const discovery = createDiscovery({ ...options, chat });
  const active = createScopedMatch(
    {
      chat,
      sessions: new MemorySessions(),
      resolveEvent: async () => s.eventId,
      data: createMatchData({ ...sources, activities }),
      now: () => +s.at,
      exposure: () => ledger,
      random: () => 0,
    },
    options,
  );
  const swipe = async () => {
    const feed = await discovery.discover(s.actor, s.eventId, {});
    return feed.items.flatMap((item) => (item.kind === "person" ? [item.person] : []));
  };
  const planet = () => discovery.planet(s.actor, s.eventId);
  const find = () => active.service.find(owner, { query: question });
  return { s, add, names, ledger, skipped, prompts, seen, claim, swipe, planet, find };
}
