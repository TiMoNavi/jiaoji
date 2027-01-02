// 只用虚构名单。相同昵称、同一名单行，必须逐份处理申请。
import { origin } from "./backend.mjs";
import { eventId } from "./fixtures.mjs";
import { attachSample, overview, prefill, roster } from "./enrollment-backend.mjs";

export const applicants = [
  {
    id: "4dd05ba4-86e5-4230-833b-5f7e48555dc8",
    claimant: "拾舟",
    submitted_at: "2031-02-20T07:09:31.000Z",
    reference: "8C7A-21A3-9633",
  },
  {
    id: "71538c31-46c1-4308-b3e3-97b066f0b1df",
    claimant: "拾舟",
    submitted_at: "2031-02-20T07:11:28.000Z",
    reference: "FC8A-4B17-3743",
  },
];
const entry = {
  ...overview().entries[0],
  status: "awaiting",
  duties: ["guest", "judge"],
  applications: applicants,
};
export const missing = {
  ...entry,
  id: "aa37b928-5dc4-4426-bcc3-3a9ff60c12aa",
  name: "徐美禾",
  student_id: "SE09",
  claimant: "待核对的旧账号",
  applications: undefined,
};
export function waiting(admits = true, rows = [entry]) {
  const awaiting = rows.reduce((count, row) => count + (row.applications?.length ?? 1), 0);
  return { ...overview(admits, rows, ["student"]), awaiting };
}

function accepted(overview, row, chosen) {
  return {
    ...overview,
    claimed: overview.claimed + 1,
    awaiting: overview.awaiting - row.applications.length,
    entries: overview.entries.map((item) =>
      item.id === row.id
        ? { ...item, status: "claimed", claimant: chosen.claimant, applications: [] }
        : item,
    ),
  };
}

function rejected(overview, row, chosen) {
  const rest = row.applications.filter((app) => app.id !== chosen.id);
  return {
    ...overview,
    awaiting: overview.awaiting - 1,
    entries: overview.entries.map((item) =>
      item.id === row.id
        ? { ...item, applications: rest, status: rest.length ? "awaiting" : "unclaimed" }
        : item,
    ),
  };
}

const conflict = (route) =>
  route.fulfill({
    status: 409,
    json: { error: { code: "conflict", message: "示例处理失败，请重试" } },
  });

async function review(route, fixture) {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  fixture.decisions.push({ path, verb: request.method(), body: request.postData() });
  const [id, decision] = path.slice(("/api" + roster + "/entries/").length).split("/");
  const row = fixture.overview.entries.find((item) =>
    item.applications?.some((app) => app.id === id),
  );
  const chosen = row?.applications.find((app) => app.id === id);
  if (!chosen || !["approve", "reject"].includes(decision) || fixture.failReview)
    return conflict(route);
  if (fixture.hold) await fixture.hold.promise;
  fixture.overview =
    decision === "approve"
      ? accepted(fixture.overview, row, chosen)
      : rejected(fixture.overview, row, chosen);
  return route.fulfill({ status: 204 });
}

export const personalLink = "rq07-personal-sample_246";
export const studentCode = "RV2375";

function matches(body, fixture) {
  if (body.method === "student") return body.student_id === entry.student_id && fixture.confirmed;
  if (body.method === "student_code") {
    return body.student_id === entry.student_id && body.secret === studentCode;
  }
  if (body.method === "link") return body.secret === personalLink;
  return body.method === fixture.verifiedMethod;
}

export function claimReply(body, fixture) {
  // 同一账号在同一场活动的核对号与输入的学号无关。
  const reference = applicants[1].reference;
  const claimed = matches(body, fixture);
  return {
    event_id: eventId,
    state: claimed ? "claimed" : body.method === "student" ? "awaiting" : "not_found",
    reference: claimed || body.method !== "student" ? undefined : reference,
    admitted: false,
    prefill: claimed ? prefill : null,
  };
}

async function claim(route, fixture) {
  const body = route.request().postDataJSON();
  fixture.submissions.push(body);
  if (fixture.failClaim) return conflict(route);
  return route.fulfill({ json: claimReply(body, fixture) });
}

export async function attachManualClaims(page) {
  const sample = await attachSample(page);
  sample.overview = waiting();
  sample.decisions = [];
  sample.submissions = [];
  await page.route(origin + "/api" + roster + "/entries/**", (route) => review(route, sample));
  await page.route(origin + "/api/roster/claim", (route) => claim(route, sample));
  return sample;
}
