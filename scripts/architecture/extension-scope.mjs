import { readBlocks, readSettings } from "../extensions/catalog.mjs";

// 与生成器的目录对应。只有登记过的实际扩展才拥有同名的实现目录。
const modulePath =
  /^(?:services\/activity\/src\/(?:cards\/)?|packages\/schema\/src\/|packages\/features\/activities\/src\/|packages\/features\/event\/src\/member\/|apps\/api\/src\/home\/)modules\/([\w-]+)\//;
const settingsPath = /^packages\/schema\/extensions\/([\w-]+)\//;

export function definitions(blocks = readBlocks(), settings = readSettings()) {
  const templates = Object.values(settings.template);
  const steps = templates.flatMap((template) => [
    ...template.phases.map((phase) => phase.id),
    ...(template.competitionPlan?.phases ?? []).map((phase) => phase.id),
    ...Object.keys(template.legacyNotes ?? {}),
  ]);
  return {
    blocks: new Set(blocks.map((block) => block.kind)),
    templates: new Set(templates.flatMap((template) => [template.id, template.kind])),
    creation: new Set(
      templates.flatMap(({ name, display, creation }) =>
        [name, display?.title, creation?.group, creation?.label, creation?.variant].filter(Boolean),
      ),
    ),
    steps: new Set(steps),
    descriptions: new Set(Object.values(settings).flatMap((items) => Object.keys(items))),
  };
}

export function extensionOwner(file, catalog) {
  const block = modulePath.exec(file)?.[1];
  if (catalog.blocks.has(block)) return "block/" + block;
  const setting = settingsPath.exec(file)?.[1];
  if (catalog.descriptions.has(setting)) return "setting/" + setting;
}

export function area(file) {
  if (
    /^(?:apps\/api\/src\/home\/|packages\/features\/event\/src\/(?:member\/|event-(?:home|tabs)\.tsx$)|services\/activity\/src\/cards\/(?:home|sessions)\.ts$|services\/event\/src\/service\/member-home\.ts$)/.test(
      file,
    )
  )
    return "主页";
  return /^(?:packages\/features|apps\/app|apps\/site)\//.test(file) ? "其他前端" : "后端";
}

export function counts(files) {
  const distinct = new Set(files);
  const result = { 主页: 0, 其他前端: 0, 后端: 0 };
  for (const file of distinct) result[area(file)]++;
  return { ...result, 合计: distinct.size };
}
