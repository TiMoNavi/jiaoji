/** 单独新建一场。所有账号按平时的假登录注册，不沿用前面场次的身份和权限。 */
import { draft, join, member, publish, send } from "./registration-client.mjs";
import { configureRole, section, verify } from "./onsite-client.mjs";
import { verifyAttendance, verifyClosure } from "./onsite-checkin.mjs";
import { verifyProjects, verifyTeams } from "./onsite-projects.mjs";
import { verifyContest } from "./onsite-contest.mjs";
import { verifyPrizes } from "./onsite-prizes.mjs";
import { verifyPlaza } from "./onsite-plaza.mjs";
import { verifyReports } from "./onsite-reports.mjs";

async function participants(register) {
  try {
    const first = await register("onsite-fold", "折纸艺人");
    const second = await register("onsite-paint", "手绘师");
    const staff = await register("onsite-crew", "现场引导员");
    const voter = await register("onsite-visitor", "看展观众");
    const admin = await register("onsite-manager", "会务管理员");
    return { first, second, staff, voter, admin };
  } catch {
    throw new Error("现场联调的虚构成员注册未完成，请检查本机模拟登录");
  }
}

async function start(host, leader, guests) {
  const workshop = await draft(host, "双厅纸桥交流日", "open");
  await send(host, workshop.path, "PATCH", 200, {
    starts_at: new Date(Date.now() - 3600_000).toISOString(),
  });
  const event = await publish(workshop);
  const { staff, admin } = guests;
  await member(event, staff, null);
  const people = [leader, ...Object.values(guests)];
  verify(
    new Set([host, ...people].map((person) => person.id)).size === people.length + 1,
    "虚构成员身份重复",
  );
  for (const person of people) await join(event, person, "active");
  await configureRole(event, host, admin, ["admin"]);
  await configureRole(event, admin, staff, ["staff", "judge"]);
  await configureRole(event, admin, leader, ["judge"]);
  await member(event, staff, "active", ["staff", "judge"]);
  await member(event, admin, "active", ["admin"]);
  await member(event, leader, "active", ["judge"]);
  await send(leader, event.path + "/activities", "POST", 403, { kind: "schedule" });
  return { ...event, leader, ...guests };
}

export async function runOnsite(host, leader, { register, step, advance }) {
  const guests = await participants(register);
  const room = await section("入场和岗位", () => start(host, leader, guests));
  const arrival = await section("分场签到", () => verifyAttendance(room, advance));
  const teams = await section("队伍招募", () => verifyTeams(room));
  step("B11 申请撤回、拒绝和并发批准，最后一席只接收一人");
  const projects = await section("作品提交", () => verifyProjects(room, teams));
  step("B12 个人和按队交件、缺口、未上传文件的重试与权限");
  await section("任务与抽奖", () => verifyPrizes(room, arrival));
  step("B14 三种任务与分场签到共同决定抽奖资格，作废后补抽");
  const contest = await section("比赛与票数", () => verifyContest(room, projects));
  step("B13 投票与评委回避、分数校验、移出前后计票和名次");
  const posts = await section("公告和广场", () => verifyPlaza(room));
  step("B15 管理者公告、发帖限制、成员评论及关闭广场和相册");
  await section("三类举报", () => verifyReports(room, { posts, teams, projects, contest }));
  step("B16 帖子、队伍、作品各有保留和撤下，旧入口失效且可查处理结果");
  await section("结束后签到", () => verifyClosure(room, arrival));
  step("B10 双厅收藏、分场签到、旧码重扫、补签来源和结束限制");
}

export async function verifyOnsite(alice, bob) {
  const { register, step } = await import("./http.mjs");
  await runOnsite(alice, bob, { register, step });
}
