import {
  creationGroups,
  EventAutofill,
  joinOptions,
  JoinPolicy,
  type EventTemplateId,
} from "@jiaoji/schema";
import {
  AppError,
  confirmedStatement,
  draftReference,
  maskDraftContacts,
  privateStatement,
} from "@jiaoji/server";
import { displayDate, statedTime, timeExpression, weekday } from "./draft-time";

const boundary = /[，,。；;！!\r\n]/u;
const titleLabel = /^(?:活动名(?:称)?|名称)\s*(?:[：:]|是|为)\s*/u;
const placeLabel = /^地点\s*(?:[：:]|在|是|为)\s*/u;
const introductionLabel = /^(?:活动简介|简介|介绍)\s*[：:]\s*/u;
const heading = /^(?:我)?(?:想|打算|计划|准备)?(?:在(.{1,80}?))?(?:办一场|办个|举办|组织|开展)/u;

/** 兼容老接口时，仅把独立的活动名称当作已核实的短文案。 */
export function namesOnly(idea: string, title: string) {
  return idea.trim().replace(titleLabel, "").trim() === title;
}

export function introduction(phrase: string) {
  const lead = heading.exec(phrase);
  return lead && !lead[1] && /^[\p{Script=Han}a-zA-Z]{2,28}$/u.test(phrase.slice(lead[0].length));
}

/** 单列的联系方式或不能安全送出的材料整段略去。核对填空时始终使用未删字的本人原话。 */
export function modelIdea(idea: string) {
  if (privateStatement(idea))
    throw new AppError("upstream_failed", "请去掉私密材料后重试或直接自己填");
  const clean = maskDraftContacts(idea)
    .split(/([，,。；;！!\r\n])/u)
    .map((part, index) => {
      if (index % 2) return part;
      const line = displayDate(part);
      return draftReference(line) ? line : "";
    })
    .join("")
    .trim()
    .replace(/[，,](?=\s*(?:[^，,。；;！!\r\n:：]{1,10}[:：]|\d{4}年))/gu, "。");
  if (clean.length < 2 || clean.length > 500 || !/[\p{L}\p{N}]/u.test(clean))
    throw new AppError("validation_failed", "请去掉联系方式，再说说想办的活动或直接填写");
  return clean;
}

function only<T>(values: T[]) {
  return new Set(values).size === 1 ? values[0] : undefined;
}

function labelled(clauses: string[], label: RegExp) {
  return clauses.filter((text) => label.test(text)).map((text) => text.replace(label, "").trim());
}

/** 简介中的逗号可能连接参加条件。保留整句，碰到后面还有表单字段就留给本人核对。 */
function descriptionOf(source: string, clauses: string[]) {
  const labels = clauses.filter((line) => introductionLabel.test(line));
  if (labels.length !== 1) return;
  const original = source.slice(source.indexOf(labels[0]!));
  const sentence = original.match(/^[^。；;！？!?\r\n]+[。！？!?]?/u)?.[0];
  if (!sentence) return;
  const value = sentence.replace(introductionLabel, "").trim();
  const rest = value
    .split(/[，,]/u)
    .slice(1)
    .map((term) => term.trim());
  if (
    rest.some(
      (part) =>
        titleLabel.test(part) ||
        placeLabel.test(part) ||
        /[:：]/u.test(part) ||
        timeExpression(part) ||
        numberOfPeople([part]) ||
        selectedPolicy([part]) ||
        selectedTemplate([part]),
    )
  )
    return;
  return value;
}

function exactName(clauses: string[], proposed: string) {
  const labelledTitles = labelled(clauses, titleLabel);
  if (labelledTitles.length) return only(labelledTitles);
  const quoted = clauses.flatMap((line) => {
    const match = /^(?:“([^”]+)”|《([^》]+)》)$/u.exec(line.replace(heading, ""));
    return match ? [match[1] ?? match[2]!] : [];
  });
  if (quoted.length) return only(quoted);
  if (
    !proposed ||
    timeExpression(proposed) ||
    placeLabel.test(proposed) ||
    heading.test(proposed) ||
    numberOfPeople([proposed]) ||
    selectedTemplate([proposed]) ||
    selectedPolicy([proposed])
  )
    return;
  const candidates = clauses.filter((line) => line.endsWith(proposed));
  const bare = candidates.some((line) => {
    const before = line.slice(0, -proposed.length).replace(heading, "").trim();
    return !before || weekday.test(before);
  });
  if (bare && !/[：:，,。；;！？!?]/u.test(proposed)) return proposed;
}

/** “在……办”也可表示时间，只有明确指定地点才采用。 */
function exactLocation(clauses: string[]) {
  if (clauses.some((line) => line.startsWith("地点") && !placeLabel.test(line))) return;
  const place = only(labelled(clauses, placeLabel));
  if (place && !timeExpression(place)) return place;
}

function numberOfPeople(clauses: string[], verified = clauses) {
  const rows = clauses.filter((line) => /[0-9]\s*人|人数|名额/u.test(line));
  const values = rows.map((line) => {
    if (!verified.includes(line)) return;
    const match =
      /^(?:(人数(?:上限)?|名额)\s*[:：]?\s*|(?:最多|限)\s*)?([1-9]\d{0,3})\s*(人)?$/u.exec(line);
    if (match && (match[1] || match[3])) return Number(match[2]);
  });
  return only(values);
}

function selectedTemplate(clauses: string[]) {
  const ids: EventTemplateId[] = [];
  for (const line of clauses) {
    const value = line.replace(/^活动类型\s*[:：]\s*/u, "").replace(heading, "");
    for (const { card, templates } of creationGroups()) {
      if (value === card.label) ids.push(templates[0]!.id);
      else for (const template of templates) if (value === template.name) ids.push(template.id);
    }
  }
  return only(ids);
}

function selectedPolicy(clauses: string[]) {
  return only(
    JoinPolicy.options.filter((id) =>
      clauses.some((line) => line.replace(/^谁能来\s*[:：]\s*/u, "") === joinOptions[id].label),
    ),
  );
}

/** 文案建议与可回填值分开。模型只提示名称原文的位置，枚举逐项比对表单当前显示的选项。 */
export function eventFill(raw: string, proposed: string): EventAutofill {
  const idea = maskDraftContacts(raw);
  const clauses = idea
    .replace(/[，,；;]\s*(?=或)/gu, "、")
    .split(boundary)
    .map((line) => line.trim())
    .filter(Boolean);
  const certain = clauses.filter((line) => confirmedStatement(idea, line) && draftReference(line));
  const result = statedTime(idea, clauses);
  const title = exactName(clauses, proposed);
  const location = exactLocation(clauses);
  const description = descriptionOf(idea, clauses);
  for (const [key, value] of Object.entries({ title, location, description })) {
    if (
      !value ||
      !draftReference(value) ||
      !confirmedStatement(idea, value) ||
      /[或、/]/u.test(value)
    )
      continue;
    const known = EventAutofill.safeParse({ [key]: value });
    if (known.success) Object.assign(result, known.data);
  }
  const capacity = numberOfPeople(clauses, certain);
  if (capacity && EventAutofill.shape.capacity.safeParse(capacity).success)
    result.capacity = capacity;
  const template = selectedTemplate(certain);
  if (template) result.template_id = template;
  const policy = selectedPolicy(certain);
  if (policy) result.join_policy = policy;
  return result;
}
