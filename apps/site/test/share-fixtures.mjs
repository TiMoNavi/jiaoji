import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";

export const handle = "paper-bridge";
export const mask = "仅供私下核验";
export const icon = "/avatars/default-circle.png";
export const media = "/api/profiles/" + handle + "/media/23c01d4a-32de-49dd-84d9-05894824b552";
const picture = await readFile(
  new URL("../../app/public/avatars/default-circle.png", import.meta.url),
);

function fact(block, role, data, index) {
  const id = "f_ABCDEFg" + index;
  return {
    id,
    role,
    block,
    text: "展示",
    source: { kind: "withheld" },
    status: "confirmed",
    audience: "public",
    data,
  };
}
export function sample(kind, revision = 1) {
  const longName = "纸桥搭建与河畔地图设计工作室联合发起人";
  const displayName = kind === "long" ? longName : "纸桥绘图员" + revision;
  const avatar =
    kind === "rich"
      ? { src: media, mediaId: media.split("/").at(-1), alt: displayName }
      : undefined;
  const headline = "把纸桥施工过程画出来" + revision;
  const facts = [fact("cover", "identity", { headline }, 2)];
  if (kind !== "simple") {
    facts.push(
      fact(
        "projects",
        "evidence",
        { title: "河边的桥", description: "负责试搭", contribution: "member" },
        3,
      ),
    );
    facts.push(fact("offers", "offer", { title: "绘制结构图" }, 4));
  }
  const blocks = facts.map((item, index) => ({
    id: "b_ABCDE" + (index + 2),
    type: item.block,
    props: {},
    factIds: [item.id],
  }));
  return {
    schemaVersion: 2,
    owner: { displayName, handle, avatar },
    scope: "global",
    layout: {
      template: "manual",
      theme: { name: "default", accent: "#5b3df5", cover: "grid" },
      blocks,
    },
    facts,
    meta: { publishedNo: revision, view: "anyone", updatedAt: "2030-04-01T01:00:00.000Z" },
  };
}

function summary(profile) {
  return {
    display_name: "账号原昵称",
    handle,
    contacts: [],
    public_page: true,
    is_owner: false,
    published_at: profile.meta.updatedAt,
    has_avatar: false,
    avatar_version: null,
  };
}

function json(response, value, status = 200) {
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "private, no-store",
  });
  response.end(JSON.stringify(value));
}

function serve(state, request, response) {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  state.calls.push({
    path,
    signed: Boolean(request.headers.cookie || request.headers.authorization),
  });
  if (state.blocked) return json(response, { error: { code: "not_found", message: mask } }, 404);
  if (path === media && state.profile.owner.avatar?.src === media) {
    response.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "private, no-store" });
    return response.end(picture);
  }
  const base = "/api/profiles/" + handle;
  if (path === base) return json(response, summary(state.profile));
  if (path === base + "/page") return json(response, { profile: state.profile, viewer: "anyone" });
  return json(response, { error: { code: "not_found" } }, 404);
}

export async function startMock(port) {
  const state = { profile: sample("rich"), blocked: false, calls: [] };
  const server = createServer((req, res) => serve(state, req, res));
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return {
    state,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
