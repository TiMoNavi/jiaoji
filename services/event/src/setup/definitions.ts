import { AppError } from "@jiaoji/server";
import {
  eventTemplate,
  EMPTY_EVENT_INFO,
  EventInfo,
  resolveEventSettings,
  type EventCreate,
  type EventTemplateId,
} from "@jiaoji/schema";
import { checkTimes, toDate } from "../service/validation";
import { initialAnnouncement } from "../service/announcement";

export function recommendations(template: EventTemplateId) {
  const { roster, needs_visibility, method } = eventTemplate(template).setup;
  return { roster, needs_visibility, ...(method ? { method } : {}) };
}

export function templateDraft(
  userId: string,
  templateId: EventTemplateId,
  request: string,
  input: EventCreate,
) {
  const {
    kind,
    setup: { join, visibility, posting, album },
  } = eventTemplate(templateId);
  if (input.kind && input.kind !== kind)
    throw new AppError("validation_failed", "创建时请选择与活动类型一致的模板");
  const info = EventInfo.parse({ ...EMPTY_EVENT_INFO, ...input });
  checkTimes(info);
  return {
    info,
    kind,
    templateId,
    setupRequest: request,
    setupPending: true,
    createdBy: userId,
    audience: input.audience,
    joinPolicy: input.join_policy ?? join,
    peopleVisibility: input.people_visibility ?? visibility,
    registrationPaused: input.registration_paused,
    joinDeadline: toDate(input.join_deadline),
    announcement: input.announcement,
    settings: {
      ...resolveEventSettings({
        entrances: input.settings?.entrances,
        plaza: { posting, ...input.settings?.plaza },
        album: { enabled: album, ...input.settings?.album },
      }),
      ...initialAnnouncement(input),
    },
  };
}
