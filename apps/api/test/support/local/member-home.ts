import type { Db } from "@jiaoji/db";
import { createNotifyModule } from "@jiaoji/notify";
import type { NotifySources } from "@jiaoji/notify/service";
import { targetResolver } from "@jiaoji/notify/targets";
import type { ApiModule, Authenticate } from "@jiaoji/server";
import { createMemberHome, type HomeSources } from "../../../src/home";
import { localDelivery } from "./notification-delivery";

type TargetReader = { notificationTarget: NonNullable<NotifySources["notificationTarget"]> };
type Sources = Omit<HomeSources, "notifications"> &
  Omit<NotifySources, "notificationTarget"> & {
    events: TargetReader;
    activities: TargetReader;
    contacts: TargetReader;
  };

export function createLocalMemberHome(
  db: Db,
  authenticate: Authenticate,
  origin: string,
  sources: Sources,
) {
  const notifySources: NotifySources = {
    clock: sources.clock,
    events: sources.events,
    signups: sources.signups,
    identity: sources.identity,
    notificationTarget: targetResolver({
      event: sources.events.notificationTarget,
      activity: sources.activities.notificationTarget,
      contact: sources.contacts.notificationTarget,
    }),
  };
  const notify = createNotifyModule(db, authenticate, origin, notifySources);
  const home = createMemberHome(authenticate, origin, {
    ...sources,
    notifications: {
      summary: ({ user_id, event_id }) => notify.service.summary(user_id, event_id),
    },
  });
  const register: ApiModule = (api) => {
    home.register(api);
    notify.register(api);
  };
  return { register, deliver: localDelivery(db, notifySources, notify.service.flush) };
}
