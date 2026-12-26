import { SavePhaseSchedule, SwitchEventPhase } from "@jiaoji/schema";
import { type httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Hono } from "hono";
import type { EventService } from "../service";

type Routes = ReturnType<typeof httpGuards> & { service: EventService };
export function registerPhaseRoutes(api: Hono, { service, writer, signedIn }: Routes) {
  const path = "/events/:id/phases";
  api.get(path, async (c) => c.json(await service.phases(await signedIn(c), uuidParam(c, "id"))));
  api.put(path, async (c) => {
    const user = await writer(c);
    return c.json(
      await service.editPhases(user, uuidParam(c, "id"), await jsonBody(c, SavePhaseSchedule)),
    );
  });
  api.post(path + "/switch", async (c) => {
    const user = await writer(c);
    return c.json(
      await service.editPhases(user, uuidParam(c, "id"), await jsonBody(c, SwitchEventPhase)),
    );
  });
}
