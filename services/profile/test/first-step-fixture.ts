import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { ProfileFirstStep } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { expect } from "vitest";
import { sample } from "./visibility-fixture";

/** 所有档案和站点均为虚构。材料仅模拟已由本人交给材料服务的正文。 */
export const resume = {
  id: randomUUID(),
  kind: "file",
  title: "简历.pdf",
  status: "ready",
  text: "我在拾叶社团负责无障碍路线核对",
};
export const project = {
  id: randomUUID(),
  kind: "file",
  title: "作品集.pdf",
  status: "ready",
  text: "步行地图的图例和配色由我设计",
};
export const link = {
  id: randomUUID(),
  kind: "link",
  title: "路线作品",
  status: "ready",
  url: "https://portfolio.example/map",
  text: "我绘制了雨天步行路线",
};
const preparing = {
  id: randomUUID(),
  kind: "file",
  title: "候选文档.pdf",
  status: "parsing",
  text: "未处理材料",
};
const photo = { id: randomUUID(), kind: "photo", title: "头像", status: "ready", text: "头像描述" };
const other = {
  id: randomUUID(),
  kind: "file",
  title: "他人简历.pdf",
  status: "ready",
  text: "其他人的摘要",
};

function shelf() {
  const documents = [resume, project, link, preparing, photo];
  const source: {
    unavailable: boolean;
    owner: string;
    requests: number;
    duringRead?: () => Promise<unknown>;
  } = { unavailable: false, owner: "", requests: 0 };
  function own(id: string) {
    source.requests++;
    if (source.unavailable) throw new AppError("unavailable", "资料服务暂不可用");
    return id === source.owner ? documents : [other];
  }
  return {
    source,
    preparing,
    photo,
    other,
    documents,
    materials: {
      async digest({ user_id }: { user_id: string }) {
        const items = own(user_id).map(({ text, ...item }) => ({
          ...item,
          chunks: item.status === "ready" ? 1 : 0,
          excerpt: text,
        }));
        return { items };
      },
      async texts({ user_id, ids }: { user_id: string; ids: string[] }) {
        await source.duringRead?.();
        const items = own(user_id)
          .filter((d) => ids.includes(d.id) && d.status === "ready")
          .map(({ id, text }) => ({ id, text }));
        return { items };
      },
    },
  };
}

export function firstRoom(db: Db) {
  const docs = shelf();
  const room = sample(db, undefined, docs.materials);
  const id = room.member();
  docs.source.owner = id;
  const path = "/me/profile/first-step";
  const request = (body?: unknown, user: string | null = id) =>
    room.action(user, path, body ? "PUT" : "GET", body);
  const read = async (body?: unknown) => {
    const response = await request(body);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    return (await response.json()) as ProfileFirstStep;
  };
  const save = async (body: Record<string, unknown>) => {
    const current = await read();
    return read({ draft_version: current.draft_version, ...body });
  };
  const home = () => room.api.home({ user_id: id });
  return { ...room, ...docs, id, read, request, save, home };
}
