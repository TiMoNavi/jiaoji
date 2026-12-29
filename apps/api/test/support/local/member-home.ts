import type { Db } from "@jiaoji/db";
import { createNotifyModule } from "@jiaoji/notify";
import type { NotifySources } from "@jiaoji/notify/service";
import { targetResolver } from "@jiaoji/notify/targets";
import type { CONTACT_INTERNAL, InternalApi } from "@jiaoji/schema";
import type { ApiModule, Authenticate } from "@jiaoji/server";
import { createMemberHome, type HomeSources } from "../../../src/home";
import { createNotifications } from "../../../src/notifications";
import { localDelivery } from "./notification-delivery";

type TargetReader = { notificationTarget: NonNullable<NotifySources["notificationTarget"]> };
type Sources = Omit<HomeSources, "notifications"> &
  Omit<NotifySources, "notificationTarget"> & {
    events: TargetReader;
    activities: TargetReader;
    contacts: TargetReader & Pick<InternalApi<typeof CONTACT_INTERNAL>, "availableIntroductions">;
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
    }),
  };
  const notify = createNotifyModule(db, authenticate, origin, notifySources);
  const notifications = createNotifications(authenticate, origin, {
    notifications: notify.internal,
    contacts: sources.contacts,
  });
  const home = createMemberHome(authenticate, origin, { ...sources, notifications });
  const register: ApiModule = (api) => {
    home.register(api);
    notifications.register(api);
    notify.register(api);
  };
  const deliver = localDelivery(
    db,
    notifySources,
    notify.service.flush,
    notify.internal,
    sources.contacts.notificationTarget,
  );
  return { register, deliver };
}
