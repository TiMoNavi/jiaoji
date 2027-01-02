import { ContactCodeKind, ContactImageTicket, ProfileContactSection, Uuid } from "@jiaoji/schema";
import { AppError, imageType, uuidParam } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import { CONTACT_QR_LIMIT } from "./contacts";
import type { MeContext } from "./context";

const missing = () => new AppError("not_found", "联系信息有变化，请重新打开主页。");
type Reader = Parameters<MeContext["book"]["contactSection"]>[0];

async function profileOwner(c: Context, context: MeContext) {
  if (c.req.param("peer") === undefined) {
    const handle = c.req.param("handle") ?? "";
    const owner = await context.byHandle(handle);
    if (owner.handle !== handle) throw missing();
    return { owner, handle };
  }
  const id = uuidParam(c, "peer").toLowerCase();
  const { cards } = await context.accounts.cards({ ids: [id] });
  const owner = cards[0];
  if (!owner || owner.id !== id || cards.length !== 1) throw missing();
  return { owner, handle: undefined };
}

function selectedEvent(c: Context) {
  const ids = c.req.queries("event_id");
  if (!ids && c.req.param("peer") === undefined) return;
  const event = Uuid.safeParse(ids?.[0]);
  if (!event.success || ids?.length !== 1) throw missing();
  return event.data.toLowerCase();
}

async function authorize(c: Context, context: MeContext) {
  const event_id = selectedEvent(c);
  const viewer_id = event_id ? await context.signedIn(c) : await context.viewerId(c);
  const { owner, handle } = await profileOwner(c, context);
  const permission = await context.access(viewer_id, owner, "summary");
  if (!permission?.at || !permission.pubNo) throw missing();
  if (event_id && !permission.sameEvent && !permission.isOwner) throw missing();
  const reader: Reader = {
    viewer_id,
    owner_id: owner.id,
    pub_no: permission.pubNo,
    ...(handle ? { handle } : {}),
    ...(event_id ? { event_id } : {}),
  };
  return { reader, publicPage: permission.publicPage, sameEvent: permission.sameEvent };
}

type Approval = Awaited<ReturnType<typeof authorize>>;

async function recheck(c: Context, context: MeContext, before: Approval, revision?: string) {
  const after = await authorize(c, context);
  if (
    after.reader.owner_id !== before.reader.owner_id ||
    after.reader.viewer_id !== before.reader.viewer_id ||
    after.reader.handle !== before.reader.handle ||
    after.reader.pub_no !== before.reader.pub_no ||
    after.publicPage !== before.publicPage ||
    after.sameEvent !== before.sameEvent
  )
    throw missing();
  const { viewer_id, owner_id, handle, event_id } = before.reader;
  if (!viewer_id) return;
  if (!revision) throw missing();
  const result = await context.book.confirmRead({
    viewer_id,
    owner_id,
    handle,
    event_id,
    revision,
  });
  if (!result.valid) throw missing();
}

async function section(c: Context, context: MeContext) {
  const initial = await authorize(c, context);
  const { reader } = initial;
  const { revision, ...raw } = await context.book.contactSection(reader);
  const data = ProfileContactSection.safeParse({ ...raw, pub_no: reader.pub_no });
  if (!data.success) throw missing();
  const panel = data.data;
  if (
    (panel.viewer_id ?? null) !== reader.viewer_id ||
    (panel.peer_id && panel.peer_id !== reader.owner_id) ||
    (reader.event_id && panel.event_id !== reader.event_id) ||
    (!initial.publicPage &&
      reader.viewer_id !== reader.owner_id &&
      panel.state !== "friend" &&
      !panel.event_id)
  )
    throw missing();
  await recheck(c, context, initial, revision);
  return c.json(panel);
}

async function image(c: Context, context: MeContext) {
  const tickets = c.req.queries("ticket");
  const kind = ContactCodeKind.safeParse(c.req.param("kind"));
  const ticket = ContactImageTicket.safeParse(tickets?.[0]);
  if (!kind.success || !ticket.success || tickets?.length !== 1) throw missing();
  const initial = await authorize(c, context);
  const { viewer_id } = initial.reader;
  if (!viewer_id) throw new AppError("unauthorized", "请先登录后再查看。");
  const { base64, revision } = await context.book.contactImage({
    ...initial.reader,
    viewer_id,
    kind: kind.data,
    ticket: ticket.data,
  });
  const bytes = Buffer.from(base64, "base64");
  const type = imageType(bytes);
  if (!type || bytes.length > CONTACT_QR_LIMIT) throw missing();
  await recheck(c, context, initial, revision);
  return c.body(bytes, 200, {
    "Content-Type": type,
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
  });
}

export function registerContactReader(api: Hono, context: MeContext) {
  for (const path of ["/profiles/:handle/contacts", "/profiles/by-id/:peer/contacts"]) {
    api.get(path, (c) => {
      c.header("Cache-Control", "private, no-store");
      return section(c, context);
    });
    api.get(path + "/images/:kind", (c) => {
      c.header("Cache-Control", "private, no-store");
      return image(c, context);
    });
  }
}
