// node --import tsx --test --test-concurrency=1 apps/app/test/pages/manual-claims-contract.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { RosterClaim, RosterClaimResult, RosterOverview } from "@jiaoji/schema";
import { invite } from "./fixtures.mjs";
import {
  applicants,
  claimReply,
  missing,
  personalLink,
  studentCode,
  waiting,
} from "./manual-claims-backend.mjs";

test("名单行和两份同名申请在管理者响应中可分辨", () => {
  const overview = RosterOverview.parse(waiting());
  assert.equal(overview.total, 1);
  assert.equal(overview.awaiting, 2);
  const [row] = overview.entries;
  assert.deepEqual(row.applications, applicants);
  const ids = [row.id, ...row.applications.map((application) => application.id)];
  assert.equal(new Set(ids).size, 3);
  const legacy = RosterOverview.parse(waiting(true, [missing]));
  assert.equal(legacy.entries[0].applications?.length ?? 0, 0);
});

function resultFor(request, state = {}) {
  const input = RosterClaim.parse({ ...request, invite_code: invite.code });
  return RosterClaimResult.parse(claimReply(input, state));
}

test("单学号示例只返回本人的核对号，主办方核对通过前不返回资料", () => {
  for (const student_id of ["SE00", "RQ07"]) {
    const result = resultFor({ method: "student", student_id });
    assert.equal(result.state, "awaiting");
    assert.equal(result.reference, applicants[1].reference);
    assert.equal(result.prefill, null);
    assert.equal(result.admitted, false);
  }
  const confirmed = resultFor({ method: "student", student_id: "RQ07" }, { confirmed: true });
  assert.equal(confirmed.state, "claimed");
  assert.equal(confirmed.prefill.name, "芦青");
  assert.equal(confirmed.admitted, false);
});

test("只填资料的四种自动核验示例均可解析，核验失败时没有预填", () => {
  for (const method of ["phone", "email", "student_code", "link"]) {
    const data = method === "student_code" ? { student_id: "RQ07" } : {};
    const usesSecret = method === "student_code" || method === "link";
    const proof = method === "student_code" ? studentCode : personalLink;
    const failure = resultFor({ method, ...data, secret: usesSecret ? "WRONG" : undefined });
    assert.equal(failure.state, "not_found");
    assert.equal(failure.prefill, null);
    const success = resultFor(
      { method, ...data, secret: usesSecret ? proof : undefined },
      { verifiedMethod: method },
    );
    assert.equal(success.state, "claimed");
    assert.equal(success.prefill.name, "芦青");
    assert.equal(success.admitted, false);
  }
});
