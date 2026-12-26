import { AppError } from "@jiaoji/server";
import {
  EMPTY_EVENT_INFO,
  EventInfo,
  resolveEventSettings,
  type EventCreate,
  type EventTemplateId,
  type JoinPolicy,
  type PeopleVisibility,
  type PostingRule,
} from "@jiaoji/schema";
import { checkTimes, toDate } from "../service/validation";

type Defaults = {
  join: JoinPolicy;
  visibility: PeopleVisibility;
  posting: PostingRule;
  album: boolean;
  roster: "admit" | "prefill" | "none";
  needs_visibility: "members" | "private";
};

const relaxed: Defaults = {
  join: "open",
  visibility: "members",
  posting: "members",
  album: true,
  roster: "none",
  needs_visibility: "members",
};

const defaults: Record<EventTemplateId, Defaults> = {
  hackathon: { ...relaxed, join: "approval", roster: "admit" },
  academy: {
    ...relaxed,
    join: "roster",
    roster: "admit",
    visibility: "organizer",
    posting: "organizer",
    album: false,
  },
  academic: { ...relaxed, roster: "prefill", posting: "organizer" },
  forum: {
    ...relaxed,
    join: "approval",
    roster: "admit",
    posting: "organizer",
    album: false,
    needs_visibility: "private",
  },
  casual: relaxed,
  custom: relaxed,
};

export function recommendations(template: EventTemplateId) {
  const { roster, needs_visibility } = defaults[template];
  return {
    roster,
    needs_visibility,
    ...(template === "academy" ? { method: "student_code" } : {}),
  };
}

export function templateDraft(
  userId: string,
  templateId: EventTemplateId,
  request: string,
  input: EventCreate,
) {
  const { join, visibility, posting, album } = defaults[templateId];
  const kind = templateId === "academy" ? "custom" : templateId;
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
    settings: resolveEventSettings({
      plaza: { posting, ...input.settings?.plaza },
      album: { enabled: album, ...input.settings?.album },
    }),
  };
}
