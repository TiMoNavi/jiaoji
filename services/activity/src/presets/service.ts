import type { Db } from "@jiaoji/db";
import { type ACTIVITY_INTERNAL, ActivityPresetInput, type InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { activities } from "../db";
import { manager } from "../service/permissions";
import { listRows, lockEvent } from "../service/store";
import type { ActivitySignups } from "../service/types";
import { presetRows } from "./definitions";
import { setupAdmissions, summarizePreset } from "./status";

async function authorize(signups: ActivitySignups, input: ActivityPresetInput) {
  const request = ActivityPresetInput.safeParse(input);
  if (!request.success) throw new AppError("validation_failed", "请检查活动和模板编号");
  const eventId = request.data.event_id.toLowerCase();
  await manager({ signups }, eventId, request.data.user_id.toLowerCase());
  return { eventId, template: request.data.template_id, entry: request.data.competition_entry };
}

export function createActivityPresets(
  db: Db,
  signups: ActivitySignups,
): Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "applyPreset" | "presetStatus"> {
  return {
    async applyPreset(input) {
      const { eventId, template, entry } = await authorize(signups, input);
      return db.transaction(async (tx) => {
        await lockEvent(tx, eventId);
        const existing = await listRows(tx, eventId);
        if (existing.length) return summarizePreset(template, existing, false);

        const rows = presetRows(eventId, template, entry);
        const status = summarizePreset(template, rows, rows.length > 0);
        if (rows.length) await tx.insert(activities).values(rows);
        return status;
      });
    },
    async presetStatus(input) {
      const { eventId, template } = await authorize(signups, input);
      const rows = await listRows(db, eventId);
      return summarizePreset(template, rows, false, await setupAdmissions(signups, eventId, rows));
    },
  };
}
