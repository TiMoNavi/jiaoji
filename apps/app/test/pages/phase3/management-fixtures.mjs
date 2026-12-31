// 仅给本机主办台页面使用。六种时间线来自同一份活动服务样例，配置与读取共用状态。
import assert from "node:assert/strict";
import {
  ActivityPresetStatus,
  AssistantConfig,
  CAPABILITIES,
  ContentReportPage,
  EventAssistants,
  EventReport,
  MyEvents,
  OwnedEvent,
  PhaseSchedule,
  PublicEvent,
  SaveAssistant,
  SavePhaseSchedule,
  SwitchEventPhase,
  Uuid,
} from "@jiaoji/schema";
import { sampleEvent } from "../../../../api/test/member-home-samples.ts";
import { activityId, members, owned, requestId } from "../fixtures.mjs";
import { eventFor } from "./events.mjs";
import { fixtureFor } from "./backend.mjs";

export const themes = {
  academic: ["学术会议", "河谷生态研讨会", "共同梳理河流保护的实地观察和研究方法。"],
  custom: ["自定义活动", "沿河慢行日", "沿河步行两公里，在终点交换手绘的步道地图。"],
  forum: ["企业论坛", "低碳出行论坛", "一起讨论街区慢行、交通接驳与公共空间。"],
  hackathon: ["黑客松", "智能硬件黑客松", "组队做出一个能在现场操作的硬件原型。"],
  academy: ["学院活动", "河岸设计学院开放日", "报到后分组体验造桥课程，课后分享作品与心得。"],
  casual: ["休闲局", "纸桥漫游会", "两人一组，试试不同的折法哪种桥面更稳。"],
};
export const replacementCode = "QRD728";
const emptyReports = ContentReportPage.parse({ items: [], next_cursor: null });
const draft = (template) => ["academic", "custom", "forum"].includes(template);

function managed(template, sample, id) {
  const [, title, description] = themes[template];
  const missing = template === "academic";
  const info = {
    ...sample.info,
    title,
    description: missing ? "" : description,
    location: missing ? "" : "河岸中心 · 一楼大厅",
    organizer_name: template === "academy" ? "河岸设计学院" : "河岸创作社",
    fee: "免费",
    capacity: 48,
    notes: [],
  };
  return OwnedEvent.parse({
    ...owned,
    id,
    info,
    audience: "",
    kind: template === "academy" ? "custom" : template,
    status: draft(template) ? "draft" : "published",
    code: draft(template) ? null : "RVR826",
    member_count: draft(template) ? 0 : 18,
    pending_count: 0,
    is_owner: template !== "custom",
    settings: { ...owned.settings, plaza: { enabled: template !== "custom", posting: "members" } },
    announcement: "",
  });
}

function schedule(event, sample) {
  const { template_id, time_zone, phases } = sample;
  const live = event.status === "published";
  return PhaseSchedule.parse({
    event_id: event.id,
    template_id,
    time_zone,
    phases,
    revision: 2,
    profile_version: 1,
    legacy: false,
    current_phase: live ? phases[1].id : null,
    manual_phase: null,
    next_at: live ? phases[1].until : null,
    in_gap: false,
    ended: false,
  });
}

function assistants(event) {
  const names = ["event.info", "activity.teams", "people.introduce"];
  const capabilities = CAPABILITIES.filter((item) => names.includes(item.name)).map((item) => ({
    ...item,
    available: item.name !== "activity.teams" || event.kind === "hackathon",
  }));
  return EventAssistants.parse({
    event_id: event.id,
    capabilities,
    assistants: [
      {
        version: 0,
        preset: "people",
        audience: "member",
        enabled: true,
        name: "活动小助手",
        instructions: "",
        capabilities: ["event.info"],
      },
    ],
  });
}

function session(event, phase) {
  return {
    id: requestId,
    title: phase.label,
    starts_at: event.info.starts_at,
    ends_at: phase.until,
    location: event.info.location,
    track: "",
    speaker: "",
    description: phase.goal,
  };
}

function attendance(event) {
  const present = members.slice(0, Math.min(event.member_count, 3)).map(({ user_id }) => ({
    user_id,
    at: event.info.starts_at,
    by: "scan",
    source: "scan",
  }));
  return { expected: event.member_count, present, checked_in_at: null };
}

function activities(event, template, phases) {
  if (template === "custom") return [];
  const base = { version: 1, open: true, links: {} };
  const items = [
    {
      ...base,
      id: activityId,
      kind: "checkin",
      title: "入口签到",
      config: { item_id: null },
      data: attendance(event),
    },
  ];
  if (template !== "casual" && event.info.location)
    items.push({
      ...base,
      id: "e6ad1563-9d26-4226-a23a-10a3cbea10f5",
      kind: "schedule",
      title: "日程",
      config: { items: [session(event, phases[1])] },
      data: { favorites: [], conflicts: [] },
    });
  if (template === "hackathon")
    items.push({
      ...base,
      id: "716ebec9-8b6e-4273-a71a-f40fd1152ae2",
      kind: "team",
      title: "找队友",
      config: { max_size: 5, closes_at: phases[1].until },
      data: { teams: [], my_team_id: null, applied: [] },
    });
  return items;
}

function summary(event) {
  const size = String(event.member_count);
  const feedback = event.member_count
    ? { title: "见面与分享反馈", metrics: [{ label: "分档人数", value: "少于 5" }] }
    : {
        title: "见面反馈",
        metrics: [
          { label: "签到人数", value: "0" },
          { label: "未回答", value: "0" },
        ],
      };
  return EventReport.parse({
    sections: [
      {
        title: "报名",
        metrics: [
          { label: "已入场", value: size },
          { label: "待审批", value: "0" },
        ],
      },
      feedback,
      ...(event.kind === "custom"
        ? [{ title: "部分统计暂时不可用", metrics: [{ label: "更新数据", value: "请稍后重试" }] }]
        : []),
    ],
    tables: ["报名表", "签到"],
  });
}

function connect(state) {
  const { event, plan, test, base, report, helper, items, setup } = state;
  const role = event.is_owner ? "organizer" : "member";
  const row = { ...event, ...event.info, role, state: "active" };
  const list = event.is_owner ? { organized: [row], joined: [] } : { organized: [], joined: [row] };
  Object.assign(test.member, {
    "/api/events": MyEvents.parse(list),
    [base]: event,
    [base + "/updates"]: null,
    [base + "/setup"]: setup,
    [base + "/phases"]: plan,
    [base + "/members"]: { items: members.slice(0, event.member_count) },
    [base + "/activities"]: { role, participant: !event.is_owner, onsite: true, items },
    [base + "/activities/" + activityId + "/people"]: {
      items: members.slice(0, event.member_count),
    },
    [base + "/roster/form"]: { form: null },
    [base + "/roster"]: {
      admits: true,
      methods: ["email"],
      entries: [],
      total: 0,
      claimed: 0,
      awaiting: 0,
    },
    [base + "/content-reports"]: emptyReports,
    [base + "/activities/content-reports"]: emptyReports,
    [report]: summary(event),
    [helper]: state.settings,
  });
}

export async function managementCase(template) {
  const test = fixtureFor(await eventFor(draft(template) ? 0 : 1, template === "casual"), "simple");
  const sample = sampleEvent(template);
  const id = test.event.home.event_id;
  const event = managed(template, sample, id);
  const plan = schedule(event, sample);
  const items = activities(event, template, plan.phases);
  const setup = {
    ...ActivityPresetStatus.parse({ created: true, activities: items, issues: [] }),
    state: "ready",
    template_id: template,
  };
  const state = {
    test,
    event,
    items,
    setup,
    plan,
    template,
    settings: assistants(event),
    base: "/api/events/" + id,
    report: "/api/reports/events/" + id,
    helper: "/api/assistants/events/" + id,
    codes: [],
    writes: [],
    copies: [],
  };
  connect(state);
  return state;
}

function changePhase(state, path, body) {
  const { plan } = state;
  assert.equal(body.revision, plan.revision);
  if (path.endsWith("/switch")) {
    const { phase_id } = SwitchEventPhase.parse(body);
    assert(!phase_id || plan.phases.some((item) => item.id === phase_id));
    plan.manual_phase = phase_id;
  } else {
    const input = SavePhaseSchedule.parse(body);
    assert.equal(input.template_id, state.template);
    assert.equal(input.confirm_current, plan.current_phase);
    plan.phases = input.phases;
    plan.time_zone = input.time_zone;
  }
  plan.current_phase = plan.manual_phase ?? plan.phases[1].id;
  plan.next_at = plan.manual_phase ? null : plan.phases[1].until;
  plan.revision++;
  return PhaseSchedule.parse(plan);
}

function configure(state, body) {
  const current = state.settings.assistants[0];
  const change = SaveAssistant.parse(body);
  assert.equal(current.version, change.version);
  const updated = AssistantConfig.parse({ ...current, ...change, version: current.version + 1 });
  state.settings.assistants[0] = updated;
  return updated;
}

function changeEvent(state, path) {
  const { event, plan } = state;
  assert(event.is_owner);
  if (path.endsWith("/publish")) {
    assert.equal(event.status, "draft");
    event.code = "RVR826";
    event.status = "published";
    plan.current_phase = plan.phases[0].id;
    plan.next_at = plan.phases[0].until;
  } else if (path.endsWith("/code")) {
    event.code = replacementCode;
    state.test.member["/api/invites/" + event.code] = PublicEvent.parse({
      ...event,
      registration: "open",
      full: false,
      viewer: { role: "organizer", duties: [], state: "active", event_id: event.id },
    });
  } else {
    assert.equal(path, state.base + "/end");
    event.info.ends_at = state.test.event.home.as_of;
    plan.ended = true;
    plan.current_phase = plan.phases[4].id;
    plan.next_at = null;
  }
  return OwnedEvent.parse(event);
}

function failure(state, route, status, code, message) {
  state.codes.push(status);
  return route.fulfill({ status, json: { error: { code, message } } });
}

function exportFile(state, route, url) {
  assert.equal(url.searchParams.get("table"), "签到");
  if (state.exportError)
    return failure(
      state,
      route,
      state.exportError,
      state.exportError === 410 ? "gone" : "forbidden",
      "无法导出",
    );
  const rows = ["姓名,签到时间,方式,到场状态,班级,报名答卷"];
  for (const member of members.slice(0, 3))
    rows.push(member.display_name + ",2031-09-16 09:00,扫码,已到场,设计一班,");
  return route.fulfill({
    contentType: "text/csv;charset=utf-8",
    body: "\uFEFF" + rows.join("\r\n"),
  });
}

export function managementRoute(state, route) {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  const method = request.method();
  const { base } = state;
  if (method === "GET") {
    if (state.denied && path === base)
      return failure(state, route, 404, "not_found", "活动不存在或你没有管理权限");
    if (state.unavailable && path === base + "/setup")
      return failure(state, route, 503, "unavailable", "暂时无法读取现场设置，请稍后重试");
    if (path === state.report + "/export") return exportFile(state, route, url);
    return route.fallback();
  }
  state.writes.push(method + " " + path);
  const send = (json) => route.fulfill({ json });
  if (method === "PUT" && path === state.helper + "/people")
    return send(configure(state, request.postDataJSON()));
  if (
    (method === "POST" && path === base + "/phases/switch") ||
    (method === "PUT" && path === base + "/phases")
  )
    return send(changePhase(state, path, request.postDataJSON()));
  assert.equal(method, "POST");
  if (path === base + "/duplicate") {
    state.copies.push(Uuid.parse(url.searchParams.get("request_id")));
    return failure(state, route, 503, "unavailable", "复制草稿暂时中断，请继续上次复制");
  }
  assert(["/publish", "/code", "/end"].some((item) => path === base + item));
  return send(changeEvent(state, path));
}
