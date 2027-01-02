import { expect, it } from "vitest";
import { EventProfile, type EventTemplateId } from "@jiaoji/schema";
import { buildEventProfile } from "../src/defaults";
import { phaseAt, validateSchedule } from "../src/phases/clock";
import { riverStudio, slots, times } from "./fixtures/phase-samples";

function makePlan(template: EventTemplateId = "hackathon") {
  return buildEventProfile({
    kind: template === "academy" ? "custom" : template,
    template,
    version: 1,
    capacity: 240,
    audience: "现场伙伴",
    start: riverStudio.starts_at!,
    end: riverStudio.ends_at!,
  });
}

const bounds = [new Date(riverStudio.starts_at!), new Date(riverStudio.ends_at!)] as const;
it.each(Object.keys(slots) as (keyof typeof slots)[])("%s 的五段正好命中五个时刻", (template) => {
  const plan = EventProfile.parse(makePlan(template));
  expect(plan.template_id).toBe(template);
  expect(plan.phases.map((p) => p.id)).toEqual(slots[template]);
  expect(plan.phases.at(-1)?.label).toBe("回顾");
  validateSchedule(plan.phases, template, ...bounds);
  const selected = Object.values(times).map((t) => phaseAt(plan.phases, new Date(t), null).id);
  expect(selected).toEqual(slots[template]);
  expect(plan.phases[1]?.guide?.steps).toHaveLength(3);
});

it("保留原推荐目标，主线另取；边界按同一时刻比较，手动不能越过结束", () => {
  const { phases } = makePlan();
  const now = new Date("2027-04-12T00:00:00-04:00");
  expect(phaseAt(phases, now, null)).toMatchObject({ id: "build", gap: false });
  expect(phases[2]?.goal).toBe("技术求助与交流");
  expect(phases[2]?.guide?.headline).not.toBe(phases[2]?.goal);
  expect(phaseAt(phases, now, "demo")).toMatchObject({ id: "demo", next: new Date(times.end) });
  expect(phaseAt(phases, new Date(times.end), "team")).toMatchObject({ id: "after", next: null });
});

it("空档保持上一段，到开始时刻才切，交叠和倒序均不能保存", () => {
  const { phases } = makePlan();
  phases[1]!.until = "2027-04-12T03:00:00Z";
  validateSchedule(phases, "hackathon", ...bounds);
  expect(phaseAt(phases, new Date("2027-04-12T03:00:00Z"), null)).toMatchObject({
    id: "team",
    gap: true,
    next: new Date(times.second),
  });
  expect(phaseAt(phases, new Date(times.second), null).id).toBe("build");
  for (const invalid of ["2027-04-12T04:00:00.001Z", times.opens]) {
    phases[1]!.until = invalid;
    expect(() => validateSchedule(phases, "hackathon", ...bounds)).toThrow();
  }
});

it("可改编号、精简步骤或只留一步，拒收重复或非法编号、零步和超过十二步", () => {
  const { phases } = makePlan("academic");
  const live = (index: number) => ({
    id: "event_" + index,
    label: "现场",
    goal: "讨论",
    period: "live" as const,
  });
  const full = Array.from({ length: 12 }, (_, i) => live(i));
  for (const valid of [
    phases.slice(0, 4),
    phases.map((p, i) => (i === 3 ? { ...p, id: "dinner" } : p)),
    [live(1)],
    full,
  ])
    validateSchedule(valid, "academic", ...bounds);
  for (const invalid of [
    [],
    [...full, live(12)],
    [...phases, phases[2]!],
    [{ ...live(1), id: "bad name" }],
    phases.map((p, i) => (i === 4 ? { ...p, starts_at: times.third } : p)),
  ])
    expect(() => validateSchedule(invalid, "academic", ...bounds)).toThrow();
});

it("以属性决定结束后的步骤，现场步骤即使沿用旧回顾编号也不影响推进", () => {
  const { phases } = makePlan();
  const renamed = phases.map((step, i) => ({ ...step, id: i === 1 ? "after" : "stage_" + i }));
  validateSchedule(renamed, "hackathon", ...bounds);
  expect(phaseAt(renamed, bounds[0], null).id).toBe("after");
  expect(phaseAt(renamed, bounds[1], "after").id).toBe("stage_4");
  expect(phaseAt(renamed.slice(0, 4), bounds[1], "after", bounds[1]).id).toBe("stage_3");
});

it("只有手动步骤时不会排出虚构的下次切换时间", () => {
  const phase = { id: "a", label: "共读", goal: "交流", period: "live" as const };
  validateSchedule([phase], "custom", null, null, true);
  expect(phaseAt([phase], bounds[0], null)).toEqual({ id: "a", gap: false, next: null });
  expect(() => phaseAt([phase], bounds[0], "other")).toThrow();
  expect(() => validateSchedule([phase], "custom", null, null)).toThrow();
});
