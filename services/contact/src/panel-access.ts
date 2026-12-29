import type { Db } from "@jiaoji/db";
import type {
  CONTACT_INTERNAL,
  ContactAudience,
  ContactSection,
  InternalApi,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { contactGrants as grants } from "./db";
import { grantFields } from "./notifications";
import { involving } from "./pending";
import { access, admissions, inScope, running, type Access, type Directory } from "./scope";

type Contacts = InternalApi<typeof CONTACT_INTERNAL>;
export type Reader = Parameters<Contacts["contactSection"]>[0];
type Pair = Pick<Reader, "viewer_id" | "owner_id" | "handle" | "event_id">;
type Panel = Omit<ContactSection, "items">;
type Admission = NonNullable<ReturnType<typeof admissions>> & { eventId: string };
export const unavailable = () => new AppError("not_found", "联系信息有变化，请重新打开主页。");

async function sharedEvents(directory: Directory, pair: Pair) {
  const { event_id, viewer_id, owner_id } = pair;
  if (event_id) return [event_id];
  if (!viewer_id || viewer_id === owner_id) return [];
  const { memberships } = directory.signups;
  if (!memberships) throw new AppError("unavailable", "暂时无法核对共同活动，请稍后重试。");
  const active = async (user_id: string) => {
    const { items } = await memberships({ user_id });
    return new Map(
      items
        .filter((row) => row.state === "active")
        .map((row) => [row.event_id, Date.parse(row.joined_at ?? "") || 0] as const),
    );
  };
  const [mine, theirs] = await Promise.all([active(viewer_id), active(owner_id)]);
  const common = [...mine.keys()].filter((id) => theirs.has(id));
  // 后到的那位入场时才成为共同活动。并列时按活动编号，刷新不会来回跳。
  const since = (id: string) => Math.max(mine.get(id)!, theirs.get(id)!);
  return common.sort((a, b) => since(b) - since(a) || a.localeCompare(b));
}

async function participants(directory: Directory, pair: Pair) {
  const { viewer_id, owner_id, handle, event_id } = pair;
  const ids = await sharedEvents(directory, pair);
  const peers = { requesterId: viewer_id ?? owner_id, targetId: owner_id };
  const scope = await access(
    directory,
    ids.length ? ids.map((eventId) => ({ ...peers, eventId })) : [{ ...peers, eventId: null }],
  );
  const owner = scope.cards.get(owner_id);
  if (!owner || (handle && owner.handle !== handle) || (viewer_id && !scope.cards.has(viewer_id)))
    throw unavailable();
  const rooms = new Map<string, Admission>();
  for (const eventId of ids) {
    if (!viewer_id || !running(scope, eventId)) continue;
    const bound = admissions(scope, { ...peers, eventId });
    if (bound) rooms.set(eventId, { eventId, ...bound });
  }
  if (event_id && !rooms.has(event_id)) throw unavailable();
  return { scope, rooms };
}

async function relationships(db: Db, viewer: string, owner: string) {
  return db
    .select({ ...grantFields, supplemented: grants.supplemented })
    .from(grants)
    .where(
      and(
        involving(viewer, owner),
        isNull(grants.revokedAt),
        or(
          inArray(grants.status, ["accepted", "pending"]),
          and(eq(grants.status, "ignored"), eq(grants.requesterId, viewer)),
        ),
      ),
    )
    .orderBy(desc(grants.createdAt));
}

type Relationship = Awaited<ReturnType<typeof relationships>>[number];

function pendingPanel(row: Relationship, viewer: string, peer: string): Panel {
  const outgoing = row.requesterId === viewer;
  return {
    state: outgoing ? "outgoing" : "incoming",
    viewer_id: viewer,
    peer_id: peer,
    event_id: row.eventId!,
    grant_id: row.id,
    ...(outgoing ? { supplemented: row.supplemented } : {}),
  };
}

async function relationship(
  db: Db,
  pair: Pair,
  scope: Access,
  rooms: Map<string, Admission>,
): Promise<Panel> {
  const { viewer_id, owner_id } = pair;
  if (!viewer_id) return { state: "guest" };
  const event_id = rooms.keys().next().value;
  const who = { viewer_id, peer_id: owner_id };
  if (viewer_id === owner_id) return { state: "self", ...who, event_id };
  const rows = await relationships(db, viewer_id, owner_id);
  // 已经同意的好友关系独立于介绍来源。来件和发件则必须仍属于当时的两次入场。
  const friend = rows.find((row) => row.status === "accepted");
  if (friend) return { state: "friend", ...who, grant_id: friend.id, event_id };
  const valid = rows.filter(
    (row) =>
      row.via === "request" &&
      row.eventId &&
      rooms.has(row.eventId) &&
      running(scope, row.eventId) &&
      inScope(scope, row),
  );
  const pending = valid.find((row) => row.status === "pending") ?? valid[0];
  if (pending) return pendingPanel(pending, viewer_id, owner_id);
  return event_id ? { state: "available", ...who, event_id } : { state: "different", viewer_id };
}

export function canRead(panel: Panel, audience: ContactAudience) {
  if (panel.state === "self") return true;
  if (panel.state === "guest") return false;
  if (audience === "public") return true;
  if (audience === "event") return Boolean(panel.event_id);
  return audience === "connected" && panel.state === "friend";
}

export async function panelAccess(db: Db, directory: Directory | undefined, pair: Pair) {
  if (!directory) throw new AppError("unavailable", "暂时无法核对联系方式，请稍后重试。");
  const { scope, rooms } = await participants(directory, pair);
  const panel = await relationship(db, pair, scope, rooms);
  const room = panel.event_id ? rooms.get(panel.event_id) : undefined;
  if (room && !running(scope, room.eventId)) throw unavailable();
  return { panel, room, directory };
}
