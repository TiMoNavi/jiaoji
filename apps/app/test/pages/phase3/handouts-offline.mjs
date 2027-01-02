// 不启动浏览器和服务，先核对虚构活动、授权位置、文件路径和会后撤下。
import assert from "node:assert/strict";
import { test } from "node:test";
import { getPageData, advance, eventPath, key } from "./scenes/stage.mjs";
import { handoutsCase, agendaPath, report, paper } from "./handouts-fixtures.mjs";
import { reviewHandouts } from "./handouts-pages.mjs";

function client(state) {
  let sequence = 310;
  const call = (path, method = "GET", body, role = "host", request) =>
    state.respond({ role, method, path, body, request });
  const action = (action, on, role = "host") =>
    call(
      agendaPath + "/actions",
      "POST",
      {
        action,
        input: { item_id: report.id, on },
        request_id: key(++sequence),
      },
      role,
    );
  const add = () => {
    const { name, buffer } = paper(state.serial);
    const path = agendaPath + "/entries/" + state.entry + "/files";
    const { id, url } = call(path, "POST", { name, size: buffer.length }).json;
    call(new URL(url).pathname.slice(4), "POST", undefined, "host", {
      headers: () => ({ "content-type": "multipart/form-data" }),
    });
    call(agendaPath + "/files/" + id + "/complete", "POST");
    return agendaPath + "/files/" + id;
  };
  return { call, action, add };
}

test("学术会议模拟接口保留收藏，撤下、重开及会后移除都不能沿用旧文档地址", async () => {
  assert.equal(typeof reviewHandouts, "function");
  const state = await handoutsCase();
  const { call, action, add } = client(state);
  assert.equal(state.event.home.template_id, "academic");
  assert.equal(state.event.home.ended, false);
  assert.equal(call(eventPath + "/setup").json.template_id, "academic");
  assert.equal(state.activities("member")[0].data.handouts, undefined);
  action("favorite", true, "member");
  assert(getPageData(state, "member", eventPath + "/home").schedule.current.favorite);
  assert.throws(() => action("handouts", true, "member"));
  action("handouts", true);
  const first = add();
  assert.equal(call(first).json.url, "/api" + first + "/download");
  action("handouts", false);
  assert.equal(call(first + "/download").status, 404);
  action("handouts", true);
  assert.equal(call(first).status, 404);
  const next = add();
  assert.notEqual(state.files[0].entry_id, state.files[1].entry_id);
  advance(state, 4);
  assert(getPageData(state, "host", eventPath + "/phases").ended);
  assert(getPageData(state, "member", eventPath + "/home").schedule.previous.favorite);
  assert.deepEqual(state.activities("member")[0].data.favorites, [report.id]);
  const list = call(agendaPath + "/files", "GET", undefined, "member").json.files;
  assert.deepEqual(
    list.map(({ name, removable }) => [name, removable]),
    [[paper(2).name, false]],
  );
  assert.deepEqual(call(next + "/download").body, paper(2).buffer);
  assert.throws(add);
  call(next, "DELETE");
  assert.equal(call(next + "/download").status, 404);
  action("handouts", false);
  assert.throws(() => action("handouts", true));
});

test("改时间和场地保留授权，改讲者会撤销授权", async () => {
  const state = await handoutsCase();
  const { call, action, add } = client(state);
  const edit = (changes) =>
    call(agendaPath, "PATCH", {
      version: state.board.version,
      config: {
        items: state.board.config.items.map((item) =>
          item.id === report.id ? { ...item, ...changes } : item,
        ),
      },
    });
  action("handouts", true);
  const first = add();
  edit({ location: "二楼南侧", starts_at: "2031-09-16T05:10:00.000Z" });
  assert.equal(call(first).json.url, "/api" + first + "/download");
  assert.equal(
    getPageData(state, "member", eventPath + "/home").schedule.current.location,
    "二楼南侧",
  );
  edit({ speaker: "叶澄" });
  assert.equal(call(first).status, 404);
  assert.equal(state.entry, null);
});
