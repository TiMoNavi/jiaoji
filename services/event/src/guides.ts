import {
  templatePhase,
  type EventPhase,
  type EventTemplateId as TemplateId,
  type PhaseGuide,
} from "@jiaoji/schema";

export function phaseGuide(templateId: TemplateId, phaseId: string): PhaseGuide {
  const row = templatePhase(templateId, phaseId);
  if (!row) throw new Error("没有找到该模板的阶段指引");
  return structuredClone(row.guide);
}

function upgradedGuide(phase: EventPhase, row: NonNullable<ReturnType<typeof templatePhase>>) {
  const saved = phase.guide;
  if (!saved) return row.replaceLegacyButton ? structuredClone(row.guide) : undefined;
  if (phase.period || phase.layout || saved.button.activity_id) return saved;
  if (row.replaceLegacyButton && saved.button.target === row.guide.button.target) return saved;
  const steps = saved.steps.map((step, index) => {
    const old = row.legacySteps?.find((value) => value.index === index);
    return !step.activity_id && old?.label === step.label && old.target === step.target
      ? (row.guide.steps[index] ?? step)
      : step;
  });
  if (!row.replaceLegacyButton && steps.every((step, index) => step === saved.steps[index]))
    return saved;
  return { ...saved, steps, button: row.replaceLegacyButton ? row.guide.button : saved.button };
}

/** 对照旧步骤原文迁移指引。主办方使用新时段属性时，仅同名不触发旧按钮替换。 */
export function currentGuides(template: TemplateId, phases: EventPhase[]) {
  return phases.map((phase) => {
    const row = templatePhase(template, phase.id);
    const guide = row ? upgradedGuide(phase, row) : phase.guide;
    return guide === phase.guide ? phase : { ...phase, guide };
  });
}
