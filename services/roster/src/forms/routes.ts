import {
  RegistrationDraftInput,
  RegistrationFormChange,
  RegistrationForm,
  RegistrationSubmitInput,
  Uuid,
} from "@jiaoji/schema";
import { type httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { RosterRuntime } from "../service/runtime";
import { draft, revise, submit } from "./operations";
import { applicant, organizer } from "./permissions";
import { reusable } from "./reusable";
import { formAt } from "./storage";
import { parseInput } from "./validation";
import { viewMine, viewSubmitted } from "./views";

const base = "/events/:id/roster/form";
type Guards = ReturnType<typeof httpGuards>;
const versionQuery = z.strictObject({
  version: z
    .string()
    .regex(/^[1-9][0-9]{0,9}$/)
    .transform(Number)
    .pipe(RegistrationForm.shape.version)
    .optional(),
});
const answerQuery = versionQuery.extend({ user_id: Uuid.toLowerCase().optional() });

function identity(c: Context, userId: string) {
  return { event_id: uuidParam(c, "id").toLowerCase(), user_id: userId.toLowerCase() };
}

function version(c: Context) {
  return parseInput(versionQuery, c.req.query(), "请检查报名表版本").version;
}

function registerManagement(api: Hono, runtime: RosterRuntime, guards: Guards) {
  api.get(base, async (c) => {
    const reader = await organizer(runtime, identity(c, await guards.signedIn(c)));
    return c.json({ form: await formAt(runtime.db, reader.event_id, version(c)) });
  });
  api.put(base, async (c) => {
    const reader = await organizer(runtime, identity(c, await guards.writer(c)));
    return c.json(await revise(runtime, reader, await jsonBody(c, RegistrationFormChange)));
  });
  api.get(base + "/answers", async (c) => {
    const reader = await organizer(runtime, identity(c, await guards.signedIn(c)));
    const filter = parseInput(answerQuery, c.req.query(), "请检查答卷版本和填写人编号");
    return c.json(await viewSubmitted(runtime, reader, filter));
  });
}

export function bindFormRoutes(runtime: RosterRuntime) {
  return (api: Hono, guards: Guards) => formRoutes(api, runtime, guards);
}

export function formRoutes(api: Hono, runtime: RosterRuntime, guards: Guards) {
  api.use(base + "/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  registerManagement(api, runtime, guards);
  const mine = (c: Context, userId: string, mode: "read" | "write") =>
    applicant(runtime, identity(c, userId), mode, c.req.header("X-Invite-Code"));
  api.get(base + "/mine", async (c) => {
    const actor = await mine(c, await guards.signedIn(c), "read");
    return c.json(await viewMine(runtime, actor, version(c)));
  });
  api.get(base + "/mine/reusable", async (c) => {
    const actor = await mine(c, await guards.signedIn(c), "read");
    parseInput(z.strictObject({}), c.req.query(), "只能查询本人的可核对资料");
    return c.json(await reusable(runtime, actor));
  });
  api.put(base + "/mine/draft", async (c) => {
    const actor = await mine(c, await guards.writer(c), "write");
    return c.json(await draft(runtime, actor, await jsonBody(c, RegistrationDraftInput)));
  });
  api.post(base + "/mine/submit", async (c) => {
    const actor = await mine(c, await guards.writer(c), "write");
    return c.json(await submit(runtime, actor, await jsonBody(c, RegistrationSubmitInput)));
  });
}
