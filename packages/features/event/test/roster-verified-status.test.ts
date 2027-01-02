import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createElement } from "react";
import { jsxDEV } from "react/jsx-dev-runtime";
import { jsx } from "react/jsx-runtime";
import type * as ReactServer from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { OwnedEvent, RosterApplication, RosterEntry, RosterOverview } from "@jiaoji/schema";
import { useRoster, type RosterState } from "../src/roster-data";
import { RosterManager } from "../src/roster-manage";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
vi.mock("react/jsx-runtime", { spy: true });
vi.mock("react/jsx-dev-runtime", { spy: true });

const event = { id: randomUUID(), join_policy: "roster", code: "MAP234" } as OwnedEvent;
const pending: RosterApplication = {
  id: randomUUID(),
  claimant: "同名学员",
  submitted_at: "2027-01-01T00:00:00Z",
  reference: "ABCD-1234-EF56",
};
const verified = {
  ...pending,
  id: randomUUID(),
  reference: "ABCD-9876-5432",
  verified_pending_form: true,
};
const entry: RosterEntry = {
  id: randomUUID(),
  name: "名单原名",
  student_id: "X2027",
  phone_tail: null,
  duties: [],
  status: "awaiting",
  claimant: null,
  applications: [verified],
};

function render(
  entries: RosterEntry[],
  awaiting: number,
  ended = false,
  changes?: Partial<RosterState>,
) {
  const overview: RosterOverview = {
    admits: true,
    methods: ["student"],
    total: entries.length,
    claimed: 0,
    awaiting,
    entries,
  };
  function Probe() {
    const roster = { ...useRoster(event.id), overview, ...changes };
    return createElement(RosterManager, { event, roster, ended });
  }
  return renderToStaticMarkup(createElement(Probe));
}

function group(html: string, application: RosterApplication) {
  const marker = `aria-label="${application.claimant}，核对号 ${application.reference}"`;
  expect(html).toContain(marker);
  return html.split(marker)[1].split("</div>")[0];
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("已核验待补答或确认入场的申请仍可撤销，不算待核对或已认领", () => {
  const html = render([entry], 0);
  expect(html).toContain("共 1 人，已认领 0");
  expect(html).toContain("<td>已核验，待本人补答或确认入场</td>");
  expect(html).toContain("不能再用这行名单预填资料");
  expect(html).not.toMatch(/待核对|未核对|是本人|确认身份后/);
  const row = group(html, verified);
  expect(row).toContain("已核验，待本人补答或确认入场");
  expect(row).toContain(">拒绝并撤销核验</button>");
  expect(row).not.toContain("disabled");
});

const mixed = { ...entry, applications: [pending, verified] };

it("同一行有人已核验，其余申请只能拒绝。同名、先后顺序均不影响各自的状态", () => {
  for (const applications of [
    [pending, verified],
    [verified, pending],
  ]) {
    const html = render([{ ...entry, applications }], 1);
    expect(html).toContain("共 1 人，已认领 0，待核对 1 份申请");
    expect(html).toContain("另有 1 份待核对");
    expect(html).not.toContain("是本人");
    const other = group(html, pending);
    expect(other).toContain("待核对");
    expect(other).toContain(">拒绝申请</button>");
    expect(other).not.toMatch(/已核验|撤销核验|disabled/);
    const checked = group(html, verified);
    expect(checked).toContain("已核验，待本人补答或确认入场");
    expect(checked).not.toMatch(/待核对|拒绝申请|disabled/);
    for (const item of [entry, pending, verified]) expect(html).not.toContain(item.id);
  }
});

it("其他名单行仍可核对，撤销后同一行的其他申请恢复确认入口", () => {
  const other = { ...entry, id: randomUUID(), applications: [pending] };
  for (const entries of [[entry, other], [{ ...mixed, applications: [pending] }]]) {
    const html = render(entries, 1);
    expect(html.match(/>是本人<\/button>/g)).toHaveLength(1);
    expect(group(html, pending)).toContain('class="ap-link">是本人</button>');
  }
});

it("活动结束后保留拒绝，不推断是否交卷，读取失败和请求中不能处理", () => {
  const ended = render([mixed], 1, true);
  expect(ended).toContain("活动已结束，不能再确认身份");
  expect(ended).not.toMatch(/待本人补答|未补答|是本人/);
  expect(group(ended, verified)).toContain("已核验，未完成认领");
  expect(group(ended, pending)).toContain("未核对");
  for (const item of [verified, pending]) expect(group(ended, item)).not.toContain("disabled");
  for (const changes of [{ busy: true }, { readError: "超时" }]) {
    const html = render([mixed], 1, false, changes);
    expect(html.match(/disabled="">拒绝/g)).toHaveLength(2);
  }
});

it("缺少申请、缺少编号或仍用旧行号时整行只能刷新", () => {
  for (const applications of [
    [],
    [{ ...verified, id: entry.id }],
    [verified, { ...pending, id: "" }],
  ]) {
    const old = render([{ ...entry, applications }], 1);
    expect(old).toContain("缺少申请编号");
    expect(old).toContain("刷新名单");
    expect(old).not.toMatch(/拒绝并撤销核验|拒绝申请|是本人|同名学员/);
  }
});

it.each([
  ["拒绝并撤销核验", verified.id],
  ["拒绝申请", pending.id],
])("点击“%s”只提交对应的申请号，随后重读一次名单", async (label, id) => {
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    requests.push(init.method + " " + url);
    return new Response(null, { status: 204 });
  });
  render([mixed], 1);
  // 静态渲染不触发事件，从渲染出来的按钮取回真实点击处理函数。
  const calls = [...vi.mocked(jsx).mock.calls, ...vi.mocked(jsxDEV).mock.calls];
  const button = calls.find(
    ([type, props]) => type === "button" && (props as { children: string }).children === label,
  );
  expect(button).toBeDefined();
  (button![1] as { onClick: () => void }).onClick();
  const path = `/api/events/${event.id}/roster`;
  await vi.waitFor(() => {
    expect(requests).toEqual([`POST ${path}/entries/${id}/reject`, `GET ${path}`]);
  });
});
