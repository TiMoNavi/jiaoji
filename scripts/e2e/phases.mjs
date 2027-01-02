import { assert, step } from "./http.mjs";

export async function verifyPhaseSwitch(host, member, eventId) {
  const path = `/api/events/${eventId}/phases`;
  const snapshot = (await member.request(path, { expect: 200 })).data;
  assert(snapshot.current_phase === "pre" && snapshot.phases.length === 5, "开场前应为报名");
  assert(!("audience" in snapshot), "时段不应返回内部面向人群");
  const command = { method: "POST", body: { revision: snapshot.revision, phase_id: "during" } };
  const change = path + "/switch";
  await member.request(change, { ...command, expect: 404 });
  const responses = await Promise.all([
    host.request(change, command),
    host.request(change, command),
  ]);
  const statuses = responses.map((r) => r.status).sort();
  assert(statuses[0] === 200 && statuses[1] === 409, "相同版本并发切换必须只生效一次", statuses);
  const live = (await member.request(path, { expect: 200 })).data;
  assert(
    live.current_phase === "during" && live.revision === snapshot.revision + 1,
    "切换结果与版本不一致",
  );
  const result = await host.request(change, {
    method: "POST",
    expect: 200,
    body: { revision: live.revision, phase_id: null },
  });
  assert(
    result.data.manual_phase === null && result.data.current_phase === "pre",
    "应恢复按活动时间自动切换",
  );
  step("更新时段只生效一次，参加者能读、不能切，恢复自动后回到报名");
}
