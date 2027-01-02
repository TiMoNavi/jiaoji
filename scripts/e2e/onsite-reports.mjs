import { randomUUID } from "node:crypto";
import { send } from "./registration-client.mjs";
import { act, edit, section, verify, view } from "./onsite-client.mjs";

async function report({ staff, leader, admin }, root, input) {
  const row = await send(staff, root, "POST", 201, input);
  const retry = await send(staff, root, "POST", 201, input);
  verify(
    row.id &&
      retry.id === row.id &&
      row.version === 1 &&
      row.status === "pending" &&
      !row.resolved_at &&
      row.target_id === input.target_id,
    "举报未登记或重试产生了新记录",
  );
  const path = root + "/" + row.id;
  await send(leader, path, "GET", 404);
  await send(leader, root + "?scope=manage", "GET", 403);
  const queue = await send(admin, root + "?scope=manage");
  verify(
    queue.items.some((record) => record.id === row.id),
    "管理者看不到待处理举报",
  );
  return path;
}

async function resolve(room, target_kind, target_id, decision, board) {
  const input = { target_kind, target_id, request_id: randomUUID(), reason: "advertising" };
  if (board) input.activity_id = board.id;
  const root = (board ? board.root : room.path) + "/content-reports";
  const path = await report(room, root, input);
  const result = path + "/decision";
  const body = { decision, version: 1, request_id: randomUUID() };
  await send(room.leader, result, "POST", 403, body);
  const done = await send(room.admin, result, "POST", 200, body);
  const again = await send(room.admin, result, "POST", 200, body);
  const own = await send(room.staff, path);
  const status = decision === "hide" ? "hidden" : "kept";
  for (const row of [done, again, own]) {
    verify(
      row.target_id === target_id && row.status === status && row.version === 2 && row.resolved_at,
      "举报人未收到一致的处理结果",
    );
    verify(
      !("reporter_id" in row || "resolved_by" in row || "body" in row),
      "处理记录泄露了身份或原文",
    );
  }
}

async function postReports(room, { one, two }) {
  await resolve(room, "post", two, "keep");
  await resolve(room, "post", one, "hide");
  const root = room.path + "/posts/";
  const old = root + one;
  await send(room.leader, old, "GET", 404);
  await send(room.staff, old + "/comments", "GET", 404);
  await send(room.staff, old + "/like", "POST", 404);
  verify((await send(room.staff, root + two)).id === two, "保留的帖子不可见");
}

async function projectReports(room, { board, one, two }, contest) {
  await resolve(room, "project", two, "keep", board);
  await resolve(room, "project", one, "hide", board);
  const visible = await view(room.staff, board);
  verify(visible.entries.length === 1 && visible.entries[0].id === two, "看板未按处置结果显示项目");
  const url = board.path + "/entries/" + one + "/files";
  await send(room.leader, url, "POST", 404, { name: "桥梁说明.txt", size: 32 });
  const result = await view(room.staff, contest);
  const old = result.results.find((row) => row.entry_id === one);
  verify(
    !result.entries.some((entry) => entry.id === one) &&
      old?.title === "已撤下项目" &&
      old.by === "已撤下" &&
      old.rank === 1 &&
      old.score === 8 &&
      old.votes === 1,
    "项目撤下后比赛仍显示原文或重算了已公布名次",
  );
}

async function hiddenExit({ admin, leader, staff }, { board, team_id, rival }, rivalId) {
  const request = randomUUID();
  await edit(admin, board, { open: false });
  await act(rival, board, "leave", { team_id: rivalId }, 409);
  await act(leader, board, "disband", { team_id }, 409);
  const first = await act(leader, board, "leave", { team_id }, 200, request);
  const repeat = await act(leader, board, "leave", { team_id }, 200, request);
  verify(first.my_team_id === null && repeat.my_team_id === null, "被撤下队伍的原队员无法安全退出");
  await act(staff, board, "leave", { team_id }, 409, request);
}

async function teamReports(room, teams, rivalId) {
  const { board, team_id } = teams;
  await resolve(room, "team", rivalId, "keep", board);
  await resolve(room, "team", team_id, "hide", board);
  const visible = await view(room.staff, board);
  verify(visible.teams.length === 1 && visible.teams[0].id === rivalId, "队伍列表未按举报结果显示");
  await act(room.staff, board, "apply", { team_id, note: "想加入" }, 404);
  const own = await view(room.leader, board);
  const old = own.teams.find((team) => team.id === team_id);
  verify(
    old?.hidden && !old.recruitment_open && !old.gaps.length && !old.recruiting,
    "队员还能读取已撤下的招募内容",
  );
  await hiddenExit(room, teams, rivalId);
}

export async function verifyReports(room, { posts, teams, projects, contest }) {
  await section("帖子", () => postReports(room, posts));
  await section("作品", () => projectReports(room, projects, contest));
  await section("队伍", () => teamReports(room, teams, projects.rivalId));
  await section("关闭组队后禁止回放旧建队请求", projects.verifyClosed);
}
