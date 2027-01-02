import { isDeepStrictEqual } from "node:util";
import {
  type ACTIVITY_INTERNAL,
  type SIGNUP_INTERNAL,
  type PROFILE_INTERNAL,
  type InternalApi,
  type CreationDraftInput,
  type DraftDescription,
  CreationSource,
  AutomationPermit,
  OwnDraftExcerpt,
} from "@jiaoji/schema";
import { AppError, type Authenticate, type CreationReferences } from "@jiaoji/server";

export type Readers = {
  authenticate: Authenticate;
  activities: Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "creationSource"> &
    Partial<Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "automationAccess">>;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing">;
  profiles?: Pick<InternalApi<typeof PROFILE_INTERNAL>, "ownDraftExcerpt">;
};
type Context = {
  sources: Readers;
  input: CreationDraftInput;
  spec: DraftDescription;
  user: string;
  request: Request;
};

export const changed = () =>
  new AppError("conflict", "资料或权限有变化，请重新打开核对，也可以直接填写。");

async function personal({ sources, user, input }: Context, event_id: string) {
  if (!input.use_own_profile) return;
  if (!sources.profiles || !input.expected_user_id) throw changed();
  const { standing } = await sources.signups.standing({
    event_id,
    user_id: user,
    verify_event: true,
  });
  const current = standing?.event;
  if (!current || current.id !== event_id || current.ended || current.entrances?.profile === false)
    throw changed();
  const profile = OwnDraftExcerpt.parse(await sources.profiles.ownDraftExcerpt({ user_id: user }));
  if (!profile)
    throw new AppError("conflict", "当前没有可引用的已发布介绍，请取消勾选或直接填写。");
  return { profile, admission: current.admission_id };
}

async function read(ctx: Context) {
  const { sources, input, spec, user } = ctx;
  const event_id = input.event_id?.toLowerCase();
  const activity_id = input.activity_id?.toLowerCase();
  const operation = spec.target;
  const references: CreationReferences = {};
  if (operation === "prepare_event") {
    if (event_id || activity_id) throw changed();
    return { references };
  }
  if (!event_id || !activity_id || (operation !== "create_team" && operation !== "submit_project"))
    throw changed();
  const material = CreationSource.parse(
    await sources.activities.creationSource({
      event_id,
      activity_id,
      user_id: user,
      operation,
    }),
  );
  const personalSource = await personal(ctx, event_id);
  if (personalSource) references.own_publication = personalSource.profile.text;
  if (spec.sources.includes("event_brief")) references.event_brief = material.event_brief;
  if (spec.sources.includes("linked_team")) references.linked_team = material.linked_team;
  return {
    references,
    revision: material.revision,
    publication: personalSource?.profile.revision,
    admission: personalSource?.admission,
  };
}

async function summaryContext({ input, sources, user, request }: Context) {
  const { event_id, activity_id, activity_version: version, expected_user_id } = input;
  const access = sources.activities.automationAccess;
  if (
    !access ||
    !event_id ||
    !activity_id ||
    version === undefined ||
    expected_user_id?.toLowerCase() !== user
  )
    throw changed();
  const target = {
    event_id: event_id.toLowerCase(),
    activity_id: activity_id.toLowerCase(),
    version,
    user_id: user,
    kind: input.id,
  };
  const { revision } = AutomationPermit.parse(await access({ ...target, charge: false }));
  const verify = async (charge = false) => {
    const current = await sources.authenticate(request);
    if (current?.toLowerCase() !== user) throw changed();
    const next = AutomationPermit.parse(
      await access({ ...target, charge, expected_revision: revision }),
    );
    if (next.revision !== revision) throw changed();
  };
  return { verify, references: {} };
}

export async function creationContext(ctx: Context) {
  if (ctx.spec.target === "prepare_summary") return summaryContext(ctx);
  const snapshot = structuredClone(await read(ctx));
  async function verify() {
    const current = await ctx.sources.authenticate(ctx.request);
    if (current?.toLowerCase() !== ctx.user || !isDeepStrictEqual(snapshot, await read(ctx)))
      throw changed();
  }
  return { verify, references: snapshot.references };
}
