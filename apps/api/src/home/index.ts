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

function assemble(data: HomeData) {
  const { event, notifications, issues, track } = data;
  const entrances = event.settings.entrances;
  const { title, starts_at, ends_at, location } = event.info;
  const schedule = scheduleFor(data);
  const slots = ordinarySlots(data, schedule.selected);
  const profile = profileFor(data);
  return MemberHome.parse({
    event_id: event.id,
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
    poster: { title, starts_at, ends_at, location, poster_id: event.settings.poster_id ?? null },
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
