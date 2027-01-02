import { randomUUID } from "node:crypto";
import { act, create, edit, view } from "../onsite-client.mjs";
import { join, send } from "../registration-client.mjs";
import { queue } from "./registration-locks.mjs";
import { verify } from "./registration-runtime.mjs";

async function form(board, person, note) {
  const data = await view(person, board);
  verify(
    data.count === 0 &&
      data.can_submit &&
      !data.mine.length &&
      data.content?.capacity === 1 &&
      data.commit_scope,
    "参加者未读到只剩一席的本场接龙",
  );
  const input = {
    version: board.version,
    expected_user_id: person.id,
    commit_scope: data.commit_scope,
    values: { note },
  };
  return { person, input, request: randomUUID() };
}

function submit(board, attempt, status = 200) {
  const { person, input, request } = attempt;
  return act(person, board, "submit", input, status, request);
}

function ownerRecord(data, attempt) {
  const row = data?.mine?.[0];
  verify(
    data?.count === 1 &&
      data?.mine?.length === 1 &&
      row?.id &&
      row.mine &&
      row.values?.note === attempt.input.values.note &&
      data.can_submit === false,
    "接龙提交结果与本人唯一一份登记不符",
  );
  return row.id;
}

export function relayOutcome(results, attempts, board) {
  const ok = results.findIndex((result) => result.value?.status === 200);
  verify(results.length === 2 && ok >= 0, "最后一席没有成功的提交");
  const full = results[1 - ok].value;
  verify(
    full?.status === 409 &&
      full.data?.error?.code === "conflict" &&
      full.data.error.message === "名额已满，请等有人撤回后再试",
    "另一个请求没有按名额已满拒绝",
  );
  const card = results[ok].value.data;
  verify(card?.id === board.id && card.kind === "relay", "接龙响应未返回原板块");
  return {
    winner: attempts[ok],
    waiting: attempts[1 - ok],
    key: ownerRecord(card.data, attempts[ok]),
  };
}

async function lastSlot(runtime, event, board, attempts) {
  // 两个不同账号都经网关，由真实活动进程写入。等两条受限连接同时排在本场锁上再放行。
  const results = await queue(runtime, event, async (start, observe) => {
    for (const { person, input, request } of attempts) {
      const body = { action: "submit", input, request_id: request };
      start(() => person.request(board.path + "/actions", { method: "POST", body }));
    }
    await observe(2, 0);
  });
  return relayOutcome(results, attempts, board);
}

// 只查本例板块的真实回执。数据库只返回是否按本次身份绑定，不输出填写内容或绑定值。
async function receipts({ admin }, board, expected) {
  const rows = await admin`
    select actor_id,request_id,action,
      (input ? 'personal' and input - 'personal' = '{}'::jsonb
       and length(input->>'personal')=64) as bound
    from activity.activity_actions where activity_id=${board.id}`;
  verify(rows.length === expected.length, "接龙回执数量不符，实际 " + rows.length + " 条");
  for (const attempt of expected) {
    verify(
      rows.some(
        (row) =>
          row.action === "submit" &&
          row.actor_id === attempt.person.id &&
          row.request_id === attempt.request &&
          row.bound,
      ),
      "接龙回执未绑定当次提交，或保留了不应保存的正文",
    );
  }
}

async function reenter(event, board, winner) {
  const { person } = winner;
  await send(person, event.path + "/leave", "POST", 204);
  await submit(board, winner, 404);
  await join(event, person, "active");
  const fresh = await form(board, person, "重新报名");
  verify(fresh.input.commit_scope !== winner.input.commit_scope, "重新入场仍在沿用原表单");
  await submit(board, winner, 403);
  await submit(board, { ...winner, request: randomUUID() }, 403);
  const reused = await submit(board, { ...fresh, request: winner.request }, 409);
  verify(
    reused?.error?.code === "conflict" && reused.error.message.includes("请求编号"),
    "新入场沿用了上次提交回执",
  );
}

export async function verifyRelayCapacity(runtime, event, first, second) {
  verify(first.id !== second.id, "接龙必须由两人报名");
  const board = await create({ ...event, admin: event.host }, "relay", { config: { capacity: 1 } });
  await edit(event.host, board, { open: true });
  const attempts = await Promise.all([
    form(board, first, "北门集合"),
    form(board, second, "南门集合"),
  ]);
  const { winner, waiting, key } = await lastSlot(runtime, event, board, attempts);
  await receipts(runtime, board, [winner]);
  const other = await view(waiting.person, board);
  verify(
    !other.can_submit &&
      !other.mine.length &&
      other.count === 1 &&
      other.items?.length === 1 &&
      other.items[0].id === key,
    "未入选者看到的接龙名额或登记不符",
  );
  verify(ownerRecord(await submit(board, winner), winner) === key, "重试后登记编号发生变化");
  await receipts(runtime, board, [winner]);
  await reenter(event, board, winner);
  await receipts(runtime, board, [winner]);
  const next = ownerRecord(await submit(board, waiting), waiting);
  verify(next !== key, "空位没有生成新的登记");
  const final = await view(winner.person, board);
  verify(
    !final.mine.length &&
      final.count === 1 &&
      final.items?.length === 1 &&
      final.items[0].id === next,
    "重新入场者仍在占用上一次的名额",
  );
  await receipts(runtime, board, [winner, waiting]);
}
