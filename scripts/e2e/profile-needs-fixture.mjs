import { randomUUID } from "node:crypto";

// 完全离线的脚本自检。只返回虚构 HTTP 数据，覆盖编排和断言，不替代网关联调。
const response = (data, status = 200) => ({ status, data });
const reject = (status) => response(null, status);
const base = "/api/me/profile";
const inEvent = (event, role) => event?.members.has(role);
const visibility = (event) => (event.kind === "forum" ? "recommendation_only" : "members");

function person(role) {
  return {
    id: randomUUID(),
    role,
    consent: null,
    draft: {
      draft_version: 0,
      material_ids: null,
      display_name: role,
      offer: null,
      interest: null,
      materials: [],
    },
    publication: null,
    history: [],
  };
}

function progress(user) {
  const d = user.draft;
  return {
    ...d,
    state: user.publication ? "published" : d.draft_version ? "draft" : "empty",
    next:
      d.material_ids === null ? "materials" : d.interest || d.offer ? "interview" : "quick_fill",
    prompt: "请先交简历、作品或链接",
  };
}

function firstStep(user, { method, body }) {
  if (method === "GET") return response(progress(user));
  const draft = user.draft;
  if (body.draft_version !== draft.draft_version) return reject(409);
  if ((draft.material_ids === null && !body.material_ids) || body.need || body.material_ids?.length)
    return reject(422);
  draft.material_ids = body.material_ids ?? draft.material_ids;
  draft.display_name = body.display_name ?? draft.display_name;
  if (body.interest)
    draft.interest = {
      id: draft.interest?.id ?? randomUUID(),
      text: body.interest,
      confirmed: false,
    };
  if (body.offer)
    draft.offer = { ...body.offer, id: draft.offer?.id ?? randomUUID(), confirmed: false };
  draft.draft_version++;
  return response(progress(user));
}

function page(user, view, draft = false) {
  const version = draft ? user.draft : user.publication;
  const facts = [version.interest, version.offer].filter((entry) => {
    if (!entry) return false;
    if (entry.audience === "owner" && view !== "owner") return false;
    return view !== "anyone" || entry.audience !== "event";
  });
  return {
    owner: { handle: user.role, displayName: version.display_name },
    facts,
    meta: { publishedNo: version.pub_no, view },
    layout: { blocks: [{ type: "interests" }] },
  };
}

function publish(user, body) {
  if (body.owner_id !== undefined && body.owner_id !== user.id) return reject(409);
  if (user.history.includes(body.request_id)) {
    if (user.publication?.request_id !== body.request_id) return reject(409);
  } else {
    if (!user.draft.interest?.confirmed) return reject(422);
    user.history.push(body.request_id);
    user.publication = { ...structuredClone(user.draft), ...body, pub_no: user.history.length };
    user.consent ??= true;
  }
  const { pub_no, public_page } = user.publication;
  return response({
    owner_id: user.id,
    pub_no,
    public_page,
    published_at: "2026-01-01",
    public_profile: public_page ? page(user, "anyone") : null,
  });
}

function home(user) {
  const shared = user.publication?.public_page ?? false;
  return response({
    handle: user.role,
    public_page: shared,
    share_path: shared ? "/p/" + user.role : null,
    profile_published_at: user.publication ? "2026-01-01" : null,
  });
}

function preview({ user, query, event }) {
  const view = query.get("view");
  const draft = query.get("version") === "draft";
  if (view === "event" && !inEvent(event, user.role)) return reject(403);
  if (!draft && (!user.publication || (view === "anyone" && !user.publication.public_page)))
    return reject(404);
  return response({ profile: page(user, view, draft), viewer: view });
}

function profile(q) {
  const { route, user, body } = q;
  if (user.role === "guest") return reject(401);
  const draft = user.draft;
  if (route === base && q.method === "DELETE") {
    user.publication = null;
    return home(user);
  }
  if (route === base + "/first-step") return firstStep(user, q);
  if (route === base + "/publish") return publish(user, body);
  if (route === base + "/draft")
    return response({
      owner_id: user.id,
      draft_version: draft.draft_version,
      profile: page(user, "owner", true),
    });
  if (route === base + "/preview") return preview(q);
  if (route === base + "/facts/confirm") {
    for (const entry of [draft.offer, draft.interest]) {
      if (entry && body.facts.includes(entry.id)) entry.confirmed = true;
    }
    draft.draft_version++;
    return response({});
  }
  const entry = [draft.offer, draft.interest].find(
    (row) => row && route === base + "/facts/" + row.id,
  );
  if (entry) {
    if (user.publication && body.audience === "owner") user.publication.interest.audience = "owner";
    Object.assign(entry, body);
    draft.draft_version++;
    return response({});
  }
  if (route === base + "/photos") {
    if (body.purpose === "project") return reject(422);
    return reject(user.photo === body.material_id ? 409 : 404);
  }
  if (route.startsWith(base + "/media/")) return reject(404);
  throw new Error("画像路由未登记");
}

function visit({ role, route, author, event }) {
  if (route.includes("/media/") || !author.publication) return reject(404);
  if (event && (!inEvent(event, role) || !inEvent(event, "author"))) return reject(404);
  if (!event && !author.publication.public_page) return reject(404);
  if (route.endsWith("/page")) {
    const viewer = event ? "event" : "anyone";
    return response({ viewer, profile: page(author, viewer) });
  }
  return response({ public_page: true, handle: "author", contacts: [] });
}

function recommendations({ event, user, target }) {
  if (!inEvent(event, user.role) || !inEvent(event, target?.role)) return reject(404);
  if (!user.publication || !target.publication || !target.consent) return reject(404);
  const profile = page(target, "event");
  return response({
    brief: { id: target.id },
    page: profile,
    facts: profile.facts.filter((f) => !f.aiUse || f.aiUse.includes("match_cite")),
  });
}

function createNeed(event, body) {
  if (!event.requests.has(body.request_id)) {
    const item = {
      id: randomUUID(),
      text: body.text,
      visibility: body.visibility ?? visibility(event),
      category: null,
      status: "active",
      version: 1,
      expires_at: null,
    };
    event.requests.set(body.request_id, item);
  }
  return response(event.requests.get(body.request_id));
}

function needs({ role, route, body, method }, event) {
  if (!inEvent(event, role)) return reject(403);
  const items = [...event.requests.values()];
  if (route.includes("/members/")) {
    const visible = items.filter(
      (item) => item.visibility === "members" && item.status === "active",
    );
    return response({
      items: visible.map(({ id, version, text, category }) => ({ id, version, text, category })),
    });
  }
  if (role !== "author") return reject(404);
  if (method === "GET")
    return response({ default_visibility: visibility(event), writable: true, items });
  if (route.endsWith("/needs")) return createNeed(event, body);
  const item = items.find((item) => route.includes(item.id));
  if (!item) return reject(404);
  const stopping = route.endsWith("/stop");
  if (stopping && item.status === "stopped") return response(item);
  if (item.version !== body.version || item.status !== "active") return reject(409);
  if (stopping) item.status = "stopped";
  else Object.assign(item, body);
  item.version++;
  return response(item);
}

function events({ route, role, body }, rooms) {
  if (route === "/api/events") {
    const id = randomUUID();
    rooms.set(id, { id, members: new Set(), requests: new Map(), kind: "custom" });
    return response({ id, status: "draft" }, 201);
  }
  const room = rooms.get(route.split("/")[3]);
  if (route.endsWith("/join")) {
    room.members.add(role);
    return response({ state: "active" });
  }
  if (route.endsWith("/publish")) return response({ code: room.id, join_policy: "open" });
  if (route.endsWith("/activities")) return response({ items: [] });
  room.kind = body.kind;
  return response({});
}

function dispatch(q, rooms) {
  const { route, user, body } = q;
  if (route.startsWith("/api/events") || route.startsWith("/api/invites")) return events(q, rooms);
  if (route.startsWith("/api/match/events/")) return needs(q, rooms.get(route.split("/")[4]));
  if (route.startsWith("/api/match/people/")) return recommendations(q);
  if (route.startsWith("/api/profiles/")) return visit(q);
  if (route === "/api/me") return home(user);
  if (route.startsWith(base)) return profile(q);
  if (route === "/api/materials/uploads") {
    user.photo = randomUUID();
    return response(
      { material: { id: user.photo, status: "uploaded" }, upload: { placeholder: "签发字段" } },
      201,
    );
  }
  if (route === "/api/account/consents/match") {
    if (body.owner_id !== undefined && body.owner_id !== user.id) return reject(409);
    user.consent = body.granted;
    return reject(204);
  }
  if (route === "/api/account/consents") {
    const record = {
      purpose: "match",
      policyVersion: "v1",
      revokedAt: user.consent ? null : "2026-01-01",
    };
    return response({ owner_id: user.id, policy_versions: { match: "v1" }, consents: [record] });
  }
  throw new Error("离线路由未登记");
}

export function fictionalActors(intercept = (_, result) => result) {
  const rooms = new Map();
  const actors = {};
  const seen = [];
  const author = person("author");
  const members = new Map();
  for (const role of ["author", "reader", "host", "guest", "outsider", "observer"]) {
    const user = role === "author" ? author : person(role);
    members.set(user.id, user);
    const request = async (path, { method, body }) => {
      const [route, search] = path.split("?");
      const query = new URLSearchParams(search);
      const event = rooms.get(query.get("event_id"));
      const info = { role, path, method, body };
      const target = members.get(route.split("/").at(-1));
      const result = dispatch({ ...info, route, user, author, query, event, target }, rooms);
      seen.push({ role, path, method, status: result.status });
      return intercept(info, structuredClone(result));
    };
    actors[role] = { id: user.id, request };
  }
  return { actors, seen };
}
