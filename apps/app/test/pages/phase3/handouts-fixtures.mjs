// 仅用于本机页面走查。活动和资料均为虚构样例，授权与下载接口不连接真实存储。
import assert from "node:assert/strict";
import {
  ActivityAction,
  ActivityHome,
  EntryFileList,
  PublicEvent,
  ScheduleConfig,
  ScheduleHandouts,
  StartFileUpload,
  UpdateActivity,
  UploadTicket,
  resolveEventSettings,
} from "@jiaoji/schema";
import { field, read, scene } from "../../../../api/test/member-home-samples.ts";
import { eventId, invite } from "../fixtures.mjs";
import { fixtureFor } from "./backend.mjs";
import { accounts, advance, eventPath, getPageData, key, site } from "./scenes/stage.mjs";

export const root = eventPath + "/activities";
export const agendaPath = root + "/" + key(90);
export const report = {
  id: key(91),
  title: "雨后样方记录",
  speaker: "陈沅",
  track: "溪流厅",
  location: "二楼东侧",
  description: "在同一处溪流重复观察，比较雨前和雨后的水位、流速与底质。",
  starts_at: "2031-09-16T05:00:00.000Z",
  ends_at: "2031-09-16T06:00:00.000Z",
};
export const second = {
  ...report,
  id: key(92),
  title: "林下样线调查",
  speaker: "苏榆",
  track: "森林厅",
  location: "二楼西侧",
  description: "沿等高线标注样点，用同一套记录规则复查林下的幼苗。",
};
export function paper(revision) {
  return {
    name: revision === 1 ? "雨后观察记录表.txt" : "溪流观测笔记.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("虚构田野记录 · 样点 A1，雨后溪水上升 4 厘米。第 " + revision + " 版"),
  };
}

function conferenceData(index) {
  const { event, member, sources } = scene("academic");
  const ended = index === 4;
  const phase = event.phases[index];
  const as_of = ended ? "2031-09-16T10:15:00.000Z" : "2031-09-16T05:20:00.000Z";
  const info = {
    ...event.info,
    notes: [],
    title: "田野方法会",
    location: "溪谷自然中心",
    organizer_name: "河岸观察社",
    description: "在溪流和森林两个会场，交流可复查的田野观察记录。",
  };
  const settings = resolveEventSettings({});
  Object.assign(event, {
    id: eventId,
    info,
    settings,
    ended,
    as_of,
    current_phase: phase.id,
    next_phase_at: phase.until ?? null,
    phase_version: index + 1,
  });
  member.event_id = eventId;
  sources.contacts.pending = async () => ({ count: 0 });
  sources.notifications.summary = async () => ({ unread_count: 0, items: [] });
  return { sources, info, settings, as_of, ended };
}

function homeReport(item, favorite) {
  const { title, track, location, speaker, starts_at, ends_at } = item;
  return {
    title,
    track,
    location,
    speaker,
    starts_at,
    ends_at,
    activity_id: key(90),
    target_id: item.id,
    favorite,
  };
}

function syncHome(state) {
  const { items } = state.board.config;
  const item = items.find((item) => item.id === report.id) ?? items[0];
  if (!item) return;
  for (const { home } of [state.events[2], state.events[4]]) {
    const schedule = home.slots.find((slot) => slot.kind === "schedule").activity;
    schedule.total = items.length;
    schedule.favorites = state.favorites.length;
    const key = home.ended ? "previous" : "current";
    home.schedule[key] = homeReport(item, state.favorites.includes(item.id));
  }
}

async function conference(index) {
  const { sources, info, settings, as_of, ended } = conferenceData(index);
  const current = homeReport(report, false);
  const schedule = {
    current: ended ? null : current,
    previous: ended ? current : null,
    next: null,
    upcoming: [],
  };
  const scheduling = {
    ...field("schedule", ended ? "readonly" : "available"),
    title: "分会场报告",
    activity_id: key(90),
    total: 2,
    favorites: 0,
  };
  sources.activities.home = async () =>
    ActivityHome.parse({
      event_id: eventId,
      as_of,
      ended,
      schedule,
      modules: [scheduling],
    });
  const home = await read(sources, "", eventId);
  const visitor = PublicEvent.parse({ ...invite, info, settings, announcement: "", viewer: null });
  const viewer = { role: "member", duties: [], state: "active", event_id: eventId };
  return {
    home,
    visitor,
    member: PublicEvent.parse({ ...visitor, viewer }),
    route: "/e/" + invite.code,
  };
}

export async function handoutsCase() {
  const event = await conference(2);
  const state = {
    event,
    events: { 0: event, 2: event, 4: await conference(4) },
    api: fixtureFor(event, "simple"),
    membership: "active",
    manual: null,
    actors: [],
    calls: [],
    changes: [],
    joinedAt: event.member.info.starts_at,
    board: {
      id: key(90),
      title: "分会场报告",
      kind: "schedule",
      version: 1,
      open: true,
      links: {},
      config: ScheduleConfig.parse({ items: [report, second] }),
    },
    favorites: [],
    serial: 0,
    files: [],
    downloads: [],
  };
  state.activities = (role) => [
    {
      ...state.board,
      data: {
        favorites: role === "member" ? state.favorites : [],
        conflicts: [],
        ...(state.entry ? { handouts: { [report.id]: state.entry } } : {}),
      },
    },
  ];
  state.respond = (call) => respond(state, call);
  advance(state, 2);
  return state;
}

function change(state, role, body) {
  const { action, input } = ActivityAction.parse(body);
  if (action === "favorite") {
    assert.equal(role, "member");
    assert.deepEqual(input, { item_id: report.id, on: true });
    state.favorites = [report.id];
    syncHome(state);
  } else {
    assert.equal(role, "host");
    assert.equal(action, "handouts");
    const { item_id, on } = ScheduleHandouts.parse(input);
    assert.equal(item_id, report.id);
    assert.equal(!!state.entry, !on);
    if (on) assert(!state.event.home.ended && state.board.open);
    state.entry = on ? key(100 + ++state.serial) : null;
  }
  state.changes.push(action);
  return { json: state.activities(role)[0] };
}

function edit(state, role, body) {
  assert.equal(role, "host");
  const { version, config } = UpdateActivity.parse(body);
  assert.equal(version, state.board.version);
  state.board.version++;
  const next = ScheduleConfig.parse(config);
  const selected = (config) => config.items.find((item) => item.id === report.id);
  const before = selected(state.board.config);
  const after = selected(next);
  if (!after || after.title !== before.title || after.speaker !== before.speaker)
    state.entry = null;
  state.board.config = next;
  syncHome(state);
  state.changes.push("schedule");
  return { json: state.activities(role)[0] };
}

function upload(state, { role, method, path, body, request }) {
  assert.equal(role, "host");
  assert(!state.event.home.ended && state.entry);
  assert.equal(method, "POST");
  const file = paper(state.serial);
  const id = key(200 + state.serial);
  const route = "/handouts-demo/" + id;
  if (path === agendaPath + "/entries/" + state.entry + "/files") {
    assert.deepEqual(StartFileUpload.parse(body), { name: file.name, size: file.buffer.length });
    state.transfer = "reserved";
    return { json: UploadTicket.parse({ id, url: site + "/api" + route, fields: {} }) };
  }
  if (path === route) {
    assert.equal(state.transfer, "reserved");
    assert.match(request.headers()["content-type"], /^multipart\/form-data/);
    state.transfer = "uploaded";
    return { status: 204 };
  }
  assert.equal(path, agendaPath + "/files/" + id + "/complete");
  assert.equal(state.transfer, "uploaded");
  state.transfer = "complete";
  state.files.push({
    id,
    entry_id: state.entry,
    name: file.name,
    size: file.buffer.length,
    uploader_name: accounts.host.display_name,
    team_name: null,
    created_at: state.event.home.as_of,
    superseded: false,
    revision: state.serial,
  });
  return { status: 204 };
}

function receive(state, { role, path, method }) {
  const files = state.files.filter((file) => file.entry_id === state.entry && !file.removed);
  if (path === agendaPath + "/files") {
    assert.equal(method, "GET");
    return {
      json: EntryFileList.parse({
        files: files.map((file) => ({ ...file, removable: role === "host" })),
      }),
    };
  }
  const file = files.find(
    ({ id }) =>
      path === agendaPath + "/files/" + id || path === agendaPath + "/files/" + id + "/download",
  );
  if (!file)
    return {
      status: 404,
      json: { error: { code: "not_found", message: "附件已撤下，请刷新日程。" } },
    };
  if (method === "DELETE") {
    assert.equal(role, "host");
    file.removed = true;
    return { status: 204 };
  }
  assert.equal(method, "GET");
  if (!path.endsWith("/download")) return { json: { url: "/api" + path + "/download" } };
  state.downloads.push(file.id);
  return {
    contentType: "text/plain",
    headers: {
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
    },
    body: paper(file.revision).buffer,
  };
}

function respond(state, call) {
  const { role, method, path, body } = call;
  if (role === "host" && (path === eventPath || path === eventPath + "/setup")) {
    const event = getPageData(state, role, path);
    const fields =
      path === eventPath
        ? { kind: "academic", audience: "对自然观察有兴趣的同行" }
        : { template_id: "academic" };
    return { json: { ...event, ...fields } };
  }
  if (path === agendaPath + "/actions" && method === "POST") return change(state, role, body);
  if (path === agendaPath && method === "PATCH") return edit(state, role, body);
  if (path.startsWith(agendaPath + "/") || path.startsWith("/handouts-demo/"))
    return method === "POST" ? upload(state, call) : receive(state, call);
}
