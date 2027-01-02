import { openDraft, type DraftStorage } from "../src/create-event/storage";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, vi } from "vitest";
import {
  DEFAULT_EVENT_SETTINGS,
  PublishPreview,
  RegistrationFormChange,
  RosterImport,
  startingTemplates,
  type JoinPolicy,
  type OwnedEvent,
  type RosterOverview,
} from "@jiaoji/schema";
import { blank, eventInfo, pickTemplate, selected, type Form } from "../src/create-event/model";

export const owner = randomUUID();
export const eventId = randomUUID();
export const target = "/api/events/" + eventId;
let draft: DraftStorage;
export function action(storage = draft) {
  return {
    owner,
    signal: new AbortController().signal,
    assertCurrent: storage.assertCurrent,
    storage,
    warn: vi.fn(),
  };
}

export function memory() {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  };
}
beforeEach(() => {
  vi.stubGlobal("document", {});
  vi.stubGlobal("localStorage", memory());
  vi.stubGlobal("sessionStorage", memory());
  draft = openDraft(owner);
});
afterEach(() => vi.unstubAllGlobals());

export function example(join: JoinPolicy = "open", template = startingTemplates[0]): Form {
  return {
    ...blank(),
    ...pickTemplate(template),
    join,
    title: "竹林纸桥",
    location: "地点待定",
    step: 3,
    mode: "pending",
    capacity: "18",
    idea: "活动原话",
    questions: ["reason", "skills"],
    roster: "木叶 学号 AB0021\n小星 13700000001",
    informed: true,
  };
}

function activity(form: Form): OwnedEvent {
  return {
    status: "draft",
    id: eventId,
    code: null,
    kind: selected(form)!.kind,
    template_id: form.template,
    join_policy: form.join!,
    is_owner: true,
    audience: "",
    announcement: "",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    info: eventInfo(form),
    settings: DEFAULT_EVENT_SETTINGS,
    member_count: 0,
    pending_count: 0,
  };
}

export function roster(): RosterOverview {
  const common = { duties: [], status: "unclaimed" as const, claimant: null, applications: [] };
  return {
    admits: true,
    methods: ["phone", "student"],
    total: 2,
    claimed: 0,
    awaiting: 0,
    entries: [
      { ...common, id: randomUUID(), name: "木叶", student_id: "AB0021", phone_tail: null },
      { ...common, id: randomUUID(), name: "小星", student_id: null, phone_tail: "0001" },
    ],
  };
}

type Call = { method: string; path: string; body: unknown };

function imported(previous: number, receipt: string) {
  return {
    added: 2 - previous,
    updated: previous,
    skipped: 0,
    issues: [],
    roster_receipt: receipt,
  };
}

function serviceState(form: Form) {
  return {
    event: activity(form),
    account: owner,
    receipt: randomUUID(),
    form: null as unknown,
    roster: { ...roster(), total: 0, methods: [], entries: [] } as RosterOverview,
  };
}

function service(form: Form) {
  const calls: Call[] = [];
  const state = serviceState(form);
  function handle(call: Call) {
    const { method, path, body } = call;
    if (path === "/api/account/me") return { id: state.account };
    if (path === "/api/events" && method === "POST") return state.event;
    if (path === target && method === "GET") return state.event;
    if (path === target + "/roster/form") {
      if (method === "PUT") {
        const { enabled, questions } = RegistrationFormChange.parse(body);
        state.form = { enabled, questions, event_id: eventId, version: 1 };
      }
      return { form: state.form };
    }
    if (path === target + "/roster") {
      if (state.event.status === "published" && state.roster.total)
        return { ...state.roster, roster_receipt: state.receipt };
      return state.roster;
    }
    if (path === target + "/roster/import") {
      RosterImport.parse(body);
      const previous = state.roster.total;
      state.roster = roster();
      return imported(previous, state.receipt);
    }
    if (path === target + "/publish") {
      PublishPreview.parse(body);
      state.event = { ...state.event, status: "published", code: "MAP234" };
      return state.event;
    }
    throw new Error("意外请求 " + path);
  }
  return { calls, state, handle };
}

export type Mock = ReturnType<typeof service>;
type Override = (call: Call, mock: Mock) => unknown;
export function install(form: Form, override?: Override) {
  const mock = service(form);
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const call = { path, method: init.method!, body };
    mock.calls.push(call);
    const result = override?.(call, mock) ?? mock.handle(call);
    return result instanceof Response ? result : Response.json(result);
  });
  return mock;
}
