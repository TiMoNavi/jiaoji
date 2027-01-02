/** B04 名单核验。所有导入行、登录渠道和申请都由本机生成。 */
import { check, draft, join, member, publish, send } from "./registration-client.mjs";
import { confirmSuggestion, configure, mine } from "./registration-forms.mjs";
import { emailLogin, phoneLogin, registrationClaims } from "./registration-identities.mjs";

const listedDuties = ["guest", "judge"];
const codeMethods = ["student_code", "link"];
const first = { name: "折纸来宾", student: "FOLD-A" };
const second = { name: "装订来宾", student: "BIND-B" };
const rosterPath = (event) => event.path + "/roster";
const overview = (event) => send(event.host, rosterPath(event));

async function importRows(event, methods, rows, updated = 0) {
  const mapping = {
    姓名: "name",
    学号: "student_id",
    手机号: "phone",
    邮箱: "email",
    身份: "duty",
  };
  const lines = rows.map(({ name, student, phone, email }) =>
    [name, student, phone, email, "嘉宾、评委、工作人员"].join(","),
  );
  const csv = [Object.keys(mapping).join(","), ...lines].join("\n");
  const result = await send(event.host, rosterPath(event) + "/import", "POST", 200, {
    filename: "折页工坊.csv",
    content: Buffer.from(csv).toString("base64"),
    mapping,
    methods,
    informed: true,
    admits: true,
  });
  check(
    !result.issues.length &&
      result.added === rows.length - updated &&
      result.updated === updated &&
      !result.skipped,
    "名单导入行数或更新行数不符",
  );
}

async function credential(event, kind, row) {
  const { items } = await send(event.host, rosterPath(event) + "/credentials", "POST", 200, {
    kind,
  });
  const ticket = items.find((item) => item.student_id === row.student);
  check(ticket?.secret && ticket.name === row.name, "未取得对应名单行的有效凭据");
  if (kind === "link") return { method: "link", secret: ticket.secret };
  return { method: "student_code", student_id: row.student, secret: ticket.secret };
}

function claim(event, person, proof, status = 200) {
  return send(person, "/api/roster/claim", "POST", status, { invite_code: event.code, ...proof });
}

export async function wrongProof(event, person, proof) {
  const result = await claim(event, person, proof);
  check(
    result.event_id === event.id &&
      result.state === "not_found" &&
      result.admitted === false &&
      result.prefill === null,
    "未通过核验时不应放行或带出资料",
  );
}

export async function heldProof(event, person, proof) {
  const { error } = await claim(event, person, proof, 409);
  check(
    error?.code === "conflict" && error.details?.registration_required === true,
    "已核验而缺必答题时应提示先补答",
  );
}

async function verified(event, person, proof, row, duties) {
  const result = await claim(event, person, proof);
  check(
    result.event_id === event.id && result.state === "claimed" && result.admitted === true,
    "核验成功后未进入对应场次",
  );
  check(result.prefill?.name === row.name, "核验绑定了其他行的资料");
  await member(event, person, "active", duties);
}

async function noSuggestion(event, person) {
  const view = await mine(event, person);
  check(view.enabled && view.prefill.length === 0, "未核验或核验已作废，仍可预填");
}

async function temporaryOnly(event, person, row) {
  const view = await mine(event, person);
  check(
    !view.complete && view.prefill.length === 1 && view.prefill[0].value === row.name,
    "核验通过后未取得本行的临时建议",
  );
  const own = await send(person, rosterPath(event) + "/mine");
  check(own.prefill === null && own.state !== "claimed", "临时核验变成正式认领");
  await member(event, person, null);
}

export async function verifyChannels({ host, phone, email }) {
  const initial = await draft(host, "已验证联系方式", "open");
  await importRows(
    initial,
    ["phone", "email"],
    [
      { ...first, phone: registrationClaims(phoneLogin).phone_number },
      { ...second, email: registrationClaims(emailLogin).email },
    ],
  );
  const event = await publish(initial);
  await wrongProof(event, phone, { method: "email" });
  await wrongProof(event, email, { method: "phone" });
  const duties = [...listedDuties, "staff"];
  await verified(event, phone, { method: "phone" }, first, duties);
  await verified(event, email, { method: "email" }, second, duties);
  check((await overview(event)).claimed === 2, "已核验渠道对应的认领数不符");
}

async function changeProof(event, person, other, original) {
  await wrongProof(event, person, { ...original, student_id: second.student });
  await noSuggestion(event, person);
  await heldProof(event, person, original);
  await temporaryOnly(event, person, first);
  await noSuggestion(event, other);
  const replacement = await credential(event, "code", first);
  await noSuggestion(event, person);
  await wrongProof(event, person, original);
  await heldProof(event, person, replacement);
  await temporaryOnly(event, person, first);
  const changed = { ...first, name: "新折纸来宾" };
  await importRows(event, codeMethods, [changed], 1);
  await noSuggestion(event, person);
  await wrongProof(event, person, replacement);
  check((await overview(event)).claimed === 0, "补答前不应占用名单行");
  return changed;
}

async function answerAndEnter(event, person, proof, row) {
  await heldProof(event, person, proof);
  await temporaryOnly(event, person, row);
  await confirmSuggestion(event, person, row.name);
  await member(event, person, null);
  await join(event, person, 403);
  await wrongProof(event, person, { ...proof, secret: proof.secret + "-invalid" });
  await member(event, person, null);
  await verified(event, person, proof, row, listedDuties);
}

async function rejectRowChange(event, person, otherLink, current) {
  const result = await claim(event, person, otherLink);
  check(
    result.event_id === event.id &&
      result.state === "not_found" &&
      result.admitted === true &&
      result.prefill === null,
    "已入场者不应凭另一行链接改领或获取其资料",
  );
  const saved = await send(person, rosterPath(event) + "/mine");
  check(
    saved.state === "claimed" && saved.prefill?.name === current.name,
    "重试覆盖了本人的原名单行",
  );
  check((await overview(event)).claimed === 1, "同一账号占用了两个名单名额");
}

export async function verifyCodes({ host, phone, email }) {
  const initial = await draft(host, "核验码和专属链接", "roster");
  await configure(initial);
  await importRows(initial, codeMethods, [first, second]);
  await send(host, initial.path + "/publish", "POST", 409);
  const original = await credential(initial, "code", first);
  const event = await publish(initial);
  await join(event, phone, 403);
  const changed = await changeProof(event, phone, email, original);
  await answerAndEnter(event, phone, await credential(event, "code", changed), changed);
  const link = await credential(event, "link", second);
  await rejectRowChange(event, phone, link, changed);
  await wrongProof(event, email, { ...link, secret: link.secret + "-invalid" });
  await noSuggestion(event, email);
  await answerAndEnter(event, email, link, second);
  check((await overview(event)).claimed === 2, "核验码和链接没有各绑定一人");
}

const manual = (student_id) => ({ method: "student", student_id });
async function apply(event, person, studentId) {
  const result = await claim(event, person, manual(studentId));
  check(
    result.state === "awaiting" &&
      result.event_id === event.id &&
      result.prefill === null &&
      result.admitted === false &&
      /^[A-F0-9]{4}(-[A-F0-9]{4}){2}$/.test(result.reference),
    "单学号应只返回中性待核对提示和本人核对号",
  );
  return result.reference;
}

function approve(event, id, status = 204) {
  return send(event.host, rosterPath(event) + "/entries/" + id + "/approve", "POST", status);
}

async function decide(event, other, winner) {
  const missed = await apply(event, other, "UNKNOWN");
  const left = await apply(event, other, first.student);
  const right = await apply(event, winner, first.student);
  check(missed === left && left !== right, "核对号必须随本人保持一致");
  await noSuggestion(event, other);
  await noSuggestion(event, winner);
  const { total, awaiting, entries } = await overview(event);
  const [row] = entries;
  check(
    total === 1 && awaiting === 2 && row.status === "awaiting" && row.applications.length === 2,
    "同一学号的两份申请应分开计数",
  );
  const selected = row.applications.find((item) => item.reference === right);
  const pending = row.applications.find((item) => item.reference === left);
  check(
    selected && pending && selected.id !== pending.id && selected.claimant === pending.claimant,
    "同名者的申请编号或核对号不符",
  );
  await approve(event, row.id, 409);
  await approve(event, selected.id);
  await temporaryOnly(event, winner, first);
  await noSuggestion(event, other);
  return pending.id;
}

export async function verifyManual({ host, phone, email }) {
  const initial = await draft(host, "同名当面核对", "roster");
  await configure(initial);
  await importRows(initial, ["student"], [first]);
  const event = await publish(initial);
  const stale = await decide(event, phone, email);
  const proof = manual(first.student);
  await heldProof(event, email, proof);
  await confirmSuggestion(event, email, first.name);
  await apply(event, email, "UNKNOWN");
  await member(event, email, null);
  await verified(event, email, proof, first, ["guest"]);
  await approve(event, stale, 409);
  await apply(event, phone, first.student);
  await member(event, phone, null);
  await noSuggestion(event, phone);
  const { claimed, awaiting } = await overview(event);
  check(claimed === 1 && awaiting === 0, "已认领名单行仍保留可审批申请");
}
