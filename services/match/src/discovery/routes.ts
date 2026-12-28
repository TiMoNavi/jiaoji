import {
  DiscoveryQuery,
  DiscoveryReaction,
  MatchAskAboutArgs,
  planetPath,
  TeamSearch,
  Uuid,
} from "@jiaoji/schema";
import { AppError, httpGuards, jsonBody, uuidParam, type ApiModule } from "@jiaoji/server";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { DiscoveryService } from "./index";

const root = "/match/events/:eventId";
const discover = root + "/discover";
const planet = planetPath(":eventId");
const review = z
  .string()
  .max(24 * 37 - 1)
  .transform((raw) => raw.toLowerCase().split(","))
  .pipe(
    z
      .array(Uuid)
      .min(1)
      .max(24)
      .refine((ids) => ids.length === new Set(ids).size),
  );
const planetQuery = z.strictObject({ review: review.optional() });
const team = root + "/teams/:board/:team/people";
const react = root + "/recommendations/:id/reaction";
const ask = root + "/recommendations/:id/question";
const aboutOne = MatchAskAboutArgs.strict().extend({
  ids: MatchAskAboutArgs.shape.ids.length(1),
  question: MatchAskAboutArgs.shape.question.trim().min(1).max(60),
});
const id = (c: Context, field = "eventId") => uuidParam(c, field).toLowerCase();

function query<T extends z.ZodType>(c: Context, schema: T) {
  const single = Object.values(c.req.queries()).every((arr) => arr.length === 1);
  const result = schema.safeParse(c.req.query());
  if (!result.success || !single) throw new AppError("bad_request", "找人条件无效，请重新选择");
  return result.data;
}

export function createDiscoveryModule(
  service: DiscoveryService,
  authenticate: (r: Request) => Promise<string | null>,
  origin: string,
): ApiModule {
  const { writer, signedIn } = httpGuards(authenticate, origin, { sameHost: true });
  return (api) => {
    for (const path of [discover, team, planet, react, ask]) {
      api.use(path, async (c, next) => {
        c.header("Cache-Control", "private, no-store");
        await next();
      });
    }
    api.get(discover, async (c) => {
      const actor = await signedIn(c);
      return c.json(await service.discover(actor, id(c), query(c, DiscoveryQuery)));
    });
    api.get(planet, async (c) => {
      const actor = await signedIn(c);
      return c.json(await service.planet(actor, id(c), query(c, planetQuery).review));
    });
    api.get(team, async (c) => {
      const actor = await signedIn(c);
      return c.json(
        await service.team(actor, id(c), id(c, "board"), id(c, "team"), query(c, TeamSearch)),
      );
    });
    api.post(react, bodyLimit({ maxSize: 1024 }), async (c) => {
      const actor = await writer(c);
      const { reaction } = await jsonBody(c, DiscoveryReaction);
      return c.json(await service.react(actor, id(c), id(c, "id"), reaction));
    });
    api.post(ask, bodyLimit({ maxSize: 1024 }), async (c) => {
      const actor = await writer(c);
      const { ids, question } = await jsonBody(c, aboutOne);
      const input = { actor, event: id(c), recommendation: id(c, "id"), signal: c.req.raw.signal };
      return c.json(await service.question({ ...input, target: ids[0]!.toLowerCase(), question }));
    });
  };
}
