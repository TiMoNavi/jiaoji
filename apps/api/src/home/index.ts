import { MemberHome, MemberHomeTrack } from "@jiaoji/schema";
import { AppError, httpGuards, uuidParam, type ApiModule, type Authenticate } from "@jiaoji/server";
import { loadHome, type HomeData, type HomeSources } from "./sources";
import { ordinarySlots } from "./slots";
import { publicCommunity } from "./entry";
import { profileFor, recommendFor } from "./features";
import { guidance } from "./guidance";
import { scheduleFor } from "./schedule";

export type { HomeSources, HomeEvent } from "./sources";

function assistantStatus({ assistant, event }: HomeData, profile: MemberHome["profile"]) {
  if (!assistant) return null;
  const available = event.settings.entrances?.people !== false;
  const base = {
    people: available && profile.state === "published" && assistant.enabled,
    activity: assistant.activity,
  };
  if (
    (profile.state === "empty" || profile.state === "draft") &&
    "people_enabled" in assistant &&
    typeof assistant.people_enabled === "boolean"
  )
    return { ...base, people_enabled: available && assistant.people_enabled };
  return base;
}

// 老版协议要求至少一个阶段及两项固定入口。这里只留无权限、无旧场内容的占位。
function closedSections(message: string) {
  return {
    main: {
      headline: message,
      skippable: true,
      remaining_seconds: null,
      steps: [],
      button: { label: message, target: "info" },
    },
    profile: { title: "我的画像", label: message, state: "unavailable", action: "retry" },
    recommend: {
      title: "帮我找人",
      goal: "",
      via: "discover",
      state: "unavailable",
      action: "retry",
      return_to: null,
    },
    assistants: null,
    slots: [],
    secondary: [],
    entrances: { people: false, profile: false },
    plaza: { can_post: false, album: false },
    announcement: "",
    notifications: null,
    schedule: { mode: "empty", message },
    issues: [],
  };
}

function cancellation(event: HomeData["event"]): MemberHome {
  const message = "活动已取消";
  return MemberHome.parse({
    event_id: event.id,
    status: "cancelled",
    cancellation: event.cancellation,
    as_of: event.as_of,
    time_zone: event.time_zone,
    template_id: null,
    track: null,
    ended: true,
    phases: [{ id: "cancelled", label: message, goal: "" }],
    current_phase: null,
    phase_version: event.phase_version,
    phase_gap: false,
    next_phase_at: null,
    poster: {
      title: event.info.title,
      starts_at: null,
      ends_at: null,
      location: "",
      poster_id: null,
    },
    ...closedSections(message),
  });
}

function posterOf(event: HomeData["event"]) {
  const { title, time_pending, untimed, starts_at, ends_at, location } = event.info;
  return {
    title,
    time_pending,
    untimed,
    starts_at,
    ends_at,
    location,
    poster_id: event.settings.poster_id ?? null,
    artwork: event.settings.artwork,
  };
}

function assemble(data: HomeData) {
  const { event, notifications, issues, track } = data;
  if (event.status === "cancelled") return cancellation(event);
  const entrances = event.settings.entrances;
  const schedule = scheduleFor(data);
  const slots = ordinarySlots(data, schedule.selected);
  const profile = profileFor(data);
  return MemberHome.parse({
    event_id: event.id,
    status: event.status,
    as_of: event.as_of,
    template_id: event.template_id ?? null,
    time_zone: event.time_zone,
    track,
    ended: event.ended,
    phases: event.phases.map((phase) =>
      entrances?.people === false ? { ...phase, goal: "" } : phase,
    ),
    current_phase: event.current_phase,
    phase_version: event.phase_version,
    phase_gap: event.phase_gap,
    next_phase_at: event.next_phase_at,
    poster: posterOf(event),
    main: guidance(data, slots),
    profile: entrances?.profile === false ? profileFor({ ...data, profile: undefined }) : profile,
    assistants: assistantStatus(data, profile),
    recommend: recommendFor(data, slots, profile),
    slots: slots.filter((slot) => slot.listed).map((slot) => slot.value),
    secondary: slots.filter((slot) => !slot.listed).map((slot) => slot.value.kind),
    entrances: entrances && {
      profile: entrances.profile ?? true,
      people: entrances.people ?? true,
    },
    plaza: publicCommunity(data),
    announcement: event.announcement,
    notifications,
    schedule: schedule.display,
    issues,
  });
}

function selectedTrack(values?: string[]) {
  if (!values?.length) return undefined;
  const track = MemberHomeTrack.safeParse(values[0]);
  if (values.length !== 1 || !track.success)
    throw new AppError("validation_failed", "请选择一个有效会场");
  return track.data || undefined;
}

export function createMemberHome(authenticate: Authenticate, origin: string, sources: HomeSources) {
  const { signedIn } = httpGuards(authenticate, origin);
  const register: ApiModule = (api) => {
    api.get("/events/:id/home", async (c) => {
      c.header("Cache-Control", "no-store");
      const viewer = { user_id: await signedIn(c), event_id: uuidParam(c, "id") };
      const data = await loadHome(sources, viewer, selectedTrack(c.req.queries("track")));
      return c.json(assemble(data));
    });
  };
  return { register };
}
