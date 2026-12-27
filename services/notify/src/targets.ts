import type { NotifySources } from "./service";

type Probe = NonNullable<NotifySources["notificationTarget"]>;
type Providers = Record<"event" | "activity" | "contact", Probe>;

/** 举报编号可能来自广场或活动板块。任何一方都必须独立确认本场、本人和处理版本。 */
async function report(providers: Providers, input: Parameters<Probe>[0]) {
  try {
    const event = await providers.event(input);
    if (event.available) return event;
  } catch (error) {
    const activity = await providers.activity(input);
    if (activity.available) return activity;
    throw error;
  }
  return providers.activity(input);
}

export function targetResolver(providers: Providers): Probe {
  return async (input) => {
    switch (input.kind) {
      case "export_ending":
      case "export_week":
      case "export_day":
      case "announcement":
        return providers.event(input);
      case "schedule":
      case "team_request":
      case "team_result":
        return providers.activity(input);
      case "introduction":
      case "introduction_result":
        return providers.contact(input);
      case "report_result":
        return report(providers, input);
      default:
        return { available: false };
    }
  };
}
