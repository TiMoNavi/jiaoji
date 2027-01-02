import ts from "typescript";

const step =
  /(?:^|\.)(?:(?:current|active|manual|selected|next|initial|event)?(?:phase|step)(?:id|index|number|no)?|(?:phases|steps)\.length)$/;
const stepPath =
  /(?:(?:phase|step)|(?:phases|steps|timeline)\.(?:\[\]|\d+))\.(?:id|index|number|no)$/;
const phaseType =
  /\b(?:EventPhase|EventStep|ActivityPhase|ActivityStep|PhaseId|StepId|EventPhaseId)\b/;
const timeline = /(?:^|\.)(?:event|activity)?(?:phases?|timeline)(?:ids?|keys?|names?)?$/i;
const navigation =
  /(?:form|registration|enrollment|interview|onboarding|wizard|navigation)(?:steps?)?(?:\.|\b)/;
const block =
  /(?:^|\.)(?:(?:activity|module|block|widget|slot|section|panel)(?:kind|key|id|name|type)?|key|requested|destination|target|homedestination|activitykind|activitytype)$/;
const template =
  /(?:^|\.)(?:(?:event|selected|current)?template(?:id|name|type|key|kind)?|eventkind|eventtype)$/;
const creationField =
  /(?:^|\.)(?:(?:creation(?:card)?|card)(?:\(\))?\.(?:group|label|variant)|(?:event|selected|current|creation|template)(?:group|variant)|event\.kind)$/;
const templateField =
  /(?:^|\.)(?:(?:event|starting|selected|current)?template(?:\(\))?|(?:starting)?templates(?:\.\w+\(\))*\.(?:\[\]|\d+|\w+\(\)))\.(?:id|name|kind|display\.title)$/;
const typed =
  /\b(?:ActivityKind|HomeDestination|BlockKind|WidgetKind|EventKind|EventTemplateId|EventTemplateKind|PhaseId|StepId)\b/;
const normalize = (name) => name.replaceAll("_", "").replace(/\.+/g, ".").toLowerCase();

function typedDomain(description) {
  if (/\bNotification(?:Open|Kind|Target|Item)\b/.test(description)) return "notice";
  if (/\bDiscoveryActivityCard\b/.test(description)) return "discovery";
  if (/\b(?:LensKind|LabLens)\b/.test(description)) return "lens";
}

function stepSelector(name, description) {
  if (
    navigation.test(name) &&
    /(?:^|\.)step(?:s\.(?:\[\]|\d+))?(?:\.(?:id|index|number|no))?$/.test(name)
  )
    return;
  if (phaseType.test(description) && /\.(?:id|index|number|no)$/.test(name)) return "step";
  if (/^(?:event)?(?:phase|step)id\.\w+$/.test(name)) return "step";
  if (/(?:^|\.)steps?$/.test(name) && !/eventstep|activitystep|phase/.test(name)) return "stepId";
  if (step.test(name) || stepPath.test(name)) return "step";
  if (/(?:^|\.)(?:phases|timeline)\.(?:find|at)\(\)\.id$/.test(name)) return "step";
}

export function selector(description, loose = false) {
  const name = normalize(description);
  const phase = stepSelector(name, description);
  if (phase) return phase;
  if (template.test(name)) return "template";
  if (/(?:^|\.)(?:poster|draft)(?:\.)?(?:template)?(?:id|key|kind|type)$/.test(name))
    return "description";
  if (/(?:^|\.)(?:lens|lenskind)$/.test(name)) return "lens";
  if (/\.kind$/.test(name) && typedDomain(description)) return typedDomain(description);
  if (creationField.test(name) || templateField.test(name) || /^\.*(?:group|variant)$/.test(name))
    return "creation";
  if (
    /\b(?:StartingTemplate|CreationCard)\b/.test(description) &&
    /\.(?:id|name|kind|group|label|variant|display\.title)$/.test(name)
  )
    return "creation";
  if (block.test(name)) return "block";
  if (/(?:^|\.)kind$/.test(name)) return "kind";
  if (/(?:^|\.)id$/.test(name)) return;
  if (typed.test(description)) return "typed";
  if (
    loose &&
    /^\.*[a-z]\w*$/.test(name) &&
    !/^\.*(?:via|scope|surface|period|layout|mode|source|action|type|targetkind|label|caption|title|text)$/.test(
      name,
    )
  )
    return "kind";
}

export function supports(catalog, category, value, owner) {
  if (!category || !value) return false;
  if (category === "notice" && value === "schedule") return false;
  if (category === "discovery" && value === "team") return false;
  if (category === "lens" && ["pro", "casual", "academic", "hackathon"].includes(value))
    return false;
  if ((category === "template" || category === "creation") && catalog.creation.has(value))
    return owner !== "setting/" + value;
  if (category === "description")
    return catalog.descriptions.has(value) && owner !== "setting/" + value;
  if (category === "index") return /^\d+$/.test(value) && Number(value) > 0;
  if (category === "count") return /^\d+$/.test(value) && Number(value) > 1;
  if (category === "step" || category === "stepId")
    return catalog.steps.has(value) || (category === "step" && /^\d+$/.test(value));
  if (category !== "template" && catalog.blocks.has(value) && owner !== "block/" + value)
    return true;
  if (category !== "block" && catalog.templates.has(value) && owner !== "setting/" + value)
    return true;
  return category === "typed" && catalog.steps.has(value);
}

export function surrounding(node) {
  for (let item = node.parent; item; item = item.parent) {
    if (
      (ts.isAsExpression(item) || ts.isSatisfiesExpression(item)) &&
      phaseType.test(item.type.getText())
    )
      return item.type.getText();
    if (ts.isTypeAliasDeclaration(item)) return item.name.text;
    if (ts.isVariableDeclaration(item) || ts.isParameter(item))
      return [item.type?.getText(), item.name.getText()].join(".");
    if (ts.isPropertyAssignment(item) || ts.isPropertySignature(item)) return item.name.getText();
    if (ts.isFunctionLike(item)) return item.type?.getText() ?? "";
    if (ts.isBlock(item) || ts.isExpressionStatement(item)) break;
  }
  return "";
}

export function listDomain(node) {
  const context = surrounding(node);
  if (/(?:^|\.)(?:creationCards|creationGroups|eventTypes|templateGroups)$/i.test(context))
    return "creation";
  if (typedDomain(context)) return typedDomain(context);
  if (timeline.test(context) || phaseType.test(context)) return "step";
  if (/(?:^|\.)steps?(?:ids?|keys?|names?)?$/i.test(context)) return "stepId";
  return typed.test(context) ? "typed" : "kind";
}

export function tableDomain(values, table, subject) {
  const description = values.describe(table);
  if (typedDomain(description)) return typedDomain(description);
  return selector(values.describe(subject), true);
}

// 通知路由中的 schedule 指消息类型。仅识别有完整一组通知 case 的同一个 switch。
export function notificationSwitch(expression, node) {
  if (!/\.kind$/.test(expression)) return false;
  const cases = node.parent.clauses.map((clause) => clause.expression?.text);
  return ["export_week", "export_day", "team_request", "team_result", "report_result"].every(
    (name) => cases.includes(name),
  );
}
