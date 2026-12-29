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

it("不能多放一段、换掉时段键或用开始等待冒充回顾", () => {
  const { phases } = makePlan("academic");
  for (const invalid of [
    phases.slice(0, 4),
    [...phases, phases[2]!],
    phases.map((p, i) => (i === 3 ? { ...p, id: "dinner" } : p)),
    phases.map((p, i) => (i === 4 ? { ...p, starts_at: times.third } : p)),
  ])
    expect(() => validateSchedule(invalid, "academic", ...bounds)).toThrow();
});
