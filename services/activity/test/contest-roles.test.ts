import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { contest } from "../src/contest";
import { currentAppointments, appointedState } from "../src/service/judges";
import type { Row } from "../src/service/types";

const judge = randomUUID();
const admission = randomUUID();
const admissions = new Map([[judge, admission]]);

function oldContest(): Row {
  return {
    id: randomUUID(),
    eventId: randomUUID(),
    kind: "contest",
    title: "往届比赛",
    kindVersion: 1,
    config: { ...contest.defaultConfig(), judges: [judge] },
    links: {},
    state: contest.initialState(),
    open: true,
    version: 3,
    createdAt: new Date("2027-04-01T00:00:00Z"),
    updatedAt: new Date("2027-04-01T00:00:00Z"),
  };
}

it("旧比赛只有评委账号，没有本次任命依据，必须重新指定", () => {
  const row = oldContest();
  const visible = currentAppointments(row, admissions);
  expect(visible).toMatchObject({ config: { judges: [] }, version: row.version + 1 });
  expect(row).toMatchObject({ config: { judges: [judge] }, version: 3 });
  const renewed = { ...row, state: appointedState(row, admissions) };
  expect(currentAppointments(renewed, admissions)).toMatchObject({ config: { judges: [judge] } });
  expect(currentAppointments(renewed, new Map())).toMatchObject({ config: { judges: [] } });
});

it("注销时清除比赛里存放的账号和本次入场标识", () => {
  const row = oldContest();
  const state = appointedState(row, admissions) as ReturnType<typeof contest.initialState>;
  const forgotten = contest.forget(state, judge);
  expect(JSON.stringify(forgotten)).not.toContain(judge);
  expect(JSON.stringify(forgotten)).not.toContain(admission);
});
