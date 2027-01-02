// 和网关联调共用脚本。只调用内存里的正式服务，既不登录也不向模型发请求。
import { test } from "node:test";
import { offline } from "./member-home-offline.mjs";
import { verifyEnrollment } from "./enrollment.mjs";
import { verifyFiveEvents } from "./extensions/five-events.mjs";
import { runInbox } from "./inbox.mjs";
import { runDraftSetups } from "./preset-drafts.mjs";
import { ordinary, approval } from "./registration-forms.mjs";
import { verifyDuties } from "./registration-roles.mjs";

async function registration({ alice: host, bob: member, register }) {
  const email = await register("helper", "折页会务");
  const phone = await register("staff", "折页主持");
  const actors = { host, member, email, phone };
  const event = await ordinary(actors);
  await approval(actors, event);
  await verifyDuties(event, actors);
}

function notifications({ alice, bob, register, wait }) {
  // 同一连接上只留一个消费循环，三人仍可同时查收。
  let running;
  const pause = () => (running ??= wait().finally(() => (running = undefined)));
  const clock = { pause, attempts: 4 };
  return runInbox(alice, bob, () => register("peer", "折页伙伴"), { clock });
}

test("主办方发布和管理的离线路由", async (t) => {
  await offline(async (room) => {
    await t.test("站内公告、旧审批及好友申请的实际投递和跨场核对", () => notifications(room));
    await t.test("七模板发布、日程权限与旧场手动步骤", () =>
      runDraftSetups(room.alice, room.bob, room),
    );
    await t.test("旧报名矩阵与默认候补、增额递补", () =>
      verifyEnrollment(room.alice, room.bob, room),
    );
    await t.test("报名、补交与审批，离场再入不恢复评委任命", () => registration(room));
    await t.test("五场活动和两种追加玩法从建场走到结束", () => verifyFiveEvents(room));
  });
});
