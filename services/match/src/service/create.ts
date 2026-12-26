import { createMatchRuntime, type MatchRuntime } from "./runtime";
import { browse, eventInfo, findPeople } from "./find";
import { cards, getPerson } from "./details";
import { clip } from "./text";
import type { MatchServiceOptions, Owner } from "./types";
import type { CompareTable } from "@jiaoji/schema";
import { sessionKey } from "./sessions";
import { MatchError } from "./results";
import { need, shortlist } from "./preferences";
import { askAbout } from "./questions";
import { feedback, introduce } from "./feedback";

function discovery(runtime: MatchRuntime) {
  return {
    eventInfo: eventInfo.bind(null, runtime),
    find: findPeople.bind(null, runtime),
    browse: browse.bind(null, runtime),
  };
}

function details(runtime: MatchRuntime) {
  const { sessions } = runtime;
  return {
    getPerson: getPerson.bind(null, runtime),
    cards: cards.bind(null, runtime),
    /** 并排对比表：行是判断标准（取各人在最近一次找人里的逐条对照的并集），没评过的格子为 null */
    async compareTable(owner: Owner, ids: string[], focus?: string): Promise<CompareTable> {
      const state = await sessions.get(sessionKey(owner));
      const people = await this.cards(owner, ids);
      if (people.length < 2) throw new MatchError("至少需要两位本场成员才能对比");
      const rows = new Map<string, CompareTable["rows"][number]>();
      for (const [column, person] of people.entries()) {
        const rec = state.runs.flatMap((r) => r.people.filter((p) => p.id === person.id))[0];
        for (const c of rec?.coverage ?? []) {
          const row = rows.get(c.text) ?? {
            text: clip(c.text, 80),
            importance: c.importance,
            cells: people.map(() => null),
          };
          row.cells[column] = { level: c.level, ...(c.quote ? { quote: clip(c.quote, 200) } : {}) };
          rows.set(c.text, row);
        }
      }
      return {
        ...(focus ? { focus: clip(focus, 100) } : {}),
        people: people.slice(0, 4),
        rows: [...rows.values()].slice(0, 8),
      };
    },
  };
}

function questions(runtime: MatchRuntime) {
  const { sessions } = runtime;
  return {
    need: need.bind(null, runtime),
    shortlist: shortlist.bind(null, runtime),
    askAbout: askAbout.bind(null, runtime),
    async compare(owner: Owner, ids: string[], focus?: string) {
      const state = await sessions.get(sessionKey(owner));
      const need = state.runs[0]?.query;
      const by = focus ?? (need ? `用户这次想找的：${need}` : "整体情况");
      return this.askAbout(
        owner,
        ids,
        `按「${by}」把这几位做个简短对比，并建议用户先聊谁（让用户自己拿主意）。`,
      );
    },
  };
}

function feedbackActions(runtime: MatchRuntime) {
  return {
    feedback: feedback.bind(null, runtime),
    introduce: introduce.bind(null, runtime),
  };
}

function expose(runtime: MatchRuntime) {
  return {
    ...discovery(runtime),
    ...details(runtime),
    ...questions(runtime),
    ...feedbackActions(runtime),
  };
}

export type MatchService = ReturnType<typeof createMatchService>;

export type FindOutput = Awaited<ReturnType<MatchService["find"]>>;

export function createMatchService(options: MatchServiceOptions) {
  return expose(createMatchRuntime(options));
}
