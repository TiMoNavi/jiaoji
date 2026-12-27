import { SetExposurePreferences, type ExposurePreferences } from "@jiaoji/schema";
import { AppError, httpGuards, jsonBody, type ApiModule } from "@jiaoji/server";
import { bodyLimit } from "hono/body-limit";
import type { PersonalLimit } from "../exposure";
import type { ExposureLimits } from "../exposure-redis";

const path = "/match/exposure";
const limit = bodyLimit({
  maxSize: 1024,
  onError: () => {
    throw new AppError("payload_too_large", "请只提交免打扰和今日上限");
  },
});

function view(value: PersonalLimit): ExposurePreferences {
  return {
    quiet: value.quiet === true,
    max_intros_today: value.maxIntrosToday ?? null,
    time_zone: "UTC",
  };
}

export function createExposureModule(
  limits: Pick<ExposureLimits, "preferences" | "setPreferences">,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  clock: () => number = Date.now,
): ApiModule {
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });
  return (api) => {
    api.use(path, limit, async (c, next) => {
      c.header("Cache-Control", "private, no-store");
      await next();
    });
    api.get(path, async (c) => c.json(view(await limits.preferences(await signedIn(c), clock()))));
    api.put(path, async (c) => {
      const id = await writer(c);
      const { quiet, max_intros_today } = await jsonBody(c, SetExposurePreferences);
      const updated = await limits.setPreferences(
        id,
        { quiet, maxIntrosToday: max_intros_today ?? undefined },
        clock(),
      );
      return c.json(view(updated));
    });
  };
}
