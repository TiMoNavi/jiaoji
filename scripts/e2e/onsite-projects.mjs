import { randomUUID } from "node:crypto";
import { send } from "./registration-client.mjs";
import { act, create, edit, verify, view } from "./onsite-client.mjs";

const recruitment = { name: "折线队", recruiting: "寻找布展搭档", gaps: ["纸样设计", "定位校准"] };
const secondTeam = { name: "拱桥队", recruiting: "一起做试验", gaps: ["材料选择"] };
const exhibit = { title: "晨光桥", summary: "试验纸桥承重", url: "", gaps: ["展台布置"] };

async function apply(person, board, team_id) {
  const result = await act(person, board, "apply", { team_id, note: "我想帮忙" });
  const own = result.teams.find((team) => team.id === team_id)?.my_application;
  verify(
    own?.id && own.status === "pending" && result.applied.includes(team_id),
    "申请未进入待处理",
  );
  return { team_id, user_id: person.id, application_id: own.id };
}

async function resolveApplications({ leader, first, second }, board, team_id) {
  const withdrawn = await apply(first, board, team_id);
  await act(first, board, "withdraw", { team_id });
  await act(leader, board, "accept", withdrawn, 409);
  const next = await apply(first, board, team_id);
  verify(next.application_id !== withdrawn.application_id, "重新申请沿用了旧编号");
  await act(leader, board, "accept", withdrawn, 409);
  await act(second, board, "reject", next, 403);
  await act(leader, board, "reject", next);
  const { teams, applied } = await view(first, board);
  const [team] = teams;
  verify(
    team.my_application?.status === "rejected" && !applied.includes(team_id),
    "拒绝结果未送回申请人",
  );
  verify(
    team.members.length === 1 && team.remaining === 1 && team.recruitment_open,
    "撤回和拒绝不应占位",
  );
  verify(
    team.gaps.join() === recruitment.gaps.join() && !team.applicants,
    "招募缺口或申请人可见范围不符",
  );
}

async function race({ leader, first, second }, board, team_id) {
  const people = [first, second];
  const applications = [];
  for (const person of people) applications.push(await apply(person, board, team_id));
  const [team] = (await view(leader, board)).teams;
  verify(
    team.applicants?.length === 2 &&
      applications.every((input) =>
        team.applicants.some(
          (row) => row.application_id === input.application_id && row.user_id === input.user_id,
        ),
      ),
    "队长没能收到两份独立申请",
  );
  // 并发结果不预设获准人选，同一请求只发一次。
  const responses = await Promise.all(
    applications.map((input) =>
      leader.request(board.path + "/actions", {
        method: "POST",
        body: { action: "accept", input, request_id: randomUUID() },
      }),
    ),
  );
  const states = responses.map((result) => result.status);
  verify(states.includes(200) && states.includes(409), "最后一席必须刚好同意一人");
  return { partner: people[states.indexOf(200)], rival: people[states.indexOf(409)] };
}

async function fullTeam({ leader }, { board, team_id, partner, rival }) {
  const [team] = (await view(rival, board)).teams;
  verify(
    team.members.length === 2 && team.members.some((person) => person.user_id === partner.id),
    "最终队员与审批结果不一致",
  );
  verify(team.remaining === 0 && !team.recruitment_open && !team.gaps.length, "满员后仍在招募");
  verify((await view(leader, board)).teams[0].gaps.length === 2, "满员后队长丢失原缺口");
  verify((await view(partner, board)).my_team_id === team_id, "获准成员未加入");
  await act(rival, board, "apply", { team_id, note: "希望加入" }, 409);
}

export async function verifyTeams(room) {
  const board = await create(room, "team", { config: { max_size: 2, closes_at: null } });
  const { my_team_id: team_id } = await act(room.leader, board, "create", recruitment);
  verify(team_id, "队长未能取得自己的队伍");
  await resolveApplications(room, board, team_id);
  const teams = { board, team_id, ...(await race(room, board, team_id)) };
  await fullTeam(room, teams);
  await edit(room.admin, board, { open: false });
  await act(teams.rival, board, "create", secondTeam, 409);
  await edit(room.admin, board, { open: true });
  return teams;
}

function startUpload(person, board, entryId, status) {
  return send(person, board.path + "/entries/" + entryId + "/files", "POST", status, {
    name: "纸桥说明.txt",
    size: 1024,
  });
}

async function attachments({ leader, staff }, board, entry) {
  await startUpload(staff, board, entry, 403);
  // 两张上传凭证都不提交字节，只核对占位、重试和未就绪不可见。
  const original = await startUpload(leader, board, entry, 201);
  const retry = await startUpload(leader, board, entry, 201);
  verify(
    original.id && retry.id && original.id !== retry.id && retry.url && retry.fields,
    "没有取得单独的重试凭证",
  );
  for (const person of [leader, staff]) {
    const { files } = await send(person, board.path + "/files");
    verify(files.length === 0, "未上传的附件已经出现在列表里");
    await send(person, board.path + "/files/" + retry.id, "GET", 404);
  }
}

async function personalBoard(room) {
  const board = await create(room, "board");
  const original = await act(room.leader, board, "submit", exhibit);
  const revised = await act(room.leader, board, "submit", { ...exhibit, title: "纸桥笔记" });
  const [entry] = revised.entries;
  verify(
    !revised.by_team &&
      revised.entries.length === 1 &&
      !entry.team_id &&
      entry.id === original.entries[0].id &&
      entry.title === "纸桥笔记",
    "个人改稿未保留一份作品",
  );
  await attachments(room, board, entry.id);
  await edit(room.admin, board, {
    config: { closes_at: new Date(Date.now() - 60_000).toISOString() },
  });
  await startUpload(room.leader, board, entry.id, 409);
  await act(room.leader, board, "submit", exhibit, 409);
}

async function teamSubmission({ leader }, { partner, rival, team_id }, board) {
  await act(rival, board, "submit", exhibit, 409);
  const submitted = await Promise.all(
    [leader, partner].map((person) => act(person, board, "submit", exhibit)),
  );
  const { entries, by_team } = await view(rival, board);
  const [one] = entries;
  verify(by_team && entries.length === 1 && one.team_id === team_id, "按队交件未合为一份");
  verify(
    submitted.every((data) => data.entries[0].id === one.id),
    "同队提交返回不同作品编号",
  );
  verify(
    [leader, partner].every((person) => one.members.some((member) => member.user_id === person.id)),
    "按队交件缺少队员",
  );
  verify(one.gaps.join() === exhibit.gaps.join(), "项目缺口未能回读");
  return one.id;
}

export async function verifyProjects(room, teams) {
  await personalBoard(room);
  const board = await create(room, "board", { links: { teams: teams.board.id } });
  const one = await teamSubmission(room, teams, board);
  const request = randomUUID();
  const { my_team_id } = await act(teams.rival, teams.board, "create", secondTeam, 200, request);
  const result = await act(teams.rival, board, "submit", { ...exhibit, title: "拱形廊桥" });
  const two = result.entries.find((entry) => entry.team_id === my_team_id && entry.mine)?.id;
  verify(two && two !== one && result.entries.length === 2, "另一支队伍没有独立作品");
  const verifyClosed = () => act(teams.rival, teams.board, "create", secondTeam, 409, request);
  return { board, one, two, rivalId: my_team_id, verifyClosed };
}
