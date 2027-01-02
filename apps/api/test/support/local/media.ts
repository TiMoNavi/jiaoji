import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createFileServiceApp } from "@jiaoji/file/main";
import type { FileStorage } from "@jiaoji/file/storage";
import {
  createMaterialAgentTools,
  createMaterialLibrary,
  createMaterialModule,
} from "@jiaoji/material";
import { createMaterialApi, type MaterialService } from "@jiaoji/material/public";
import { FILE_INTERNAL } from "@jiaoji/schema";
import type { ApiModule, Authenticate } from "@jiaoji/server";
import { internalClient } from "@jiaoji/service-kit";
import { createProfileApi, createProfileModule, type LocalServiceOptions } from "./profile";

function attachmentStorage(origin: string): { devStorage: ApiModule; storage: FileStorage } {
  // 附件：没有对象存储和病毒扫描，字节放内存，上传下载地址指回本服务
  const stored = new Map<string, Buffer>();
  const storageUrl = (key: string) => `${origin}/api/dev/storage?key=${encodeURIComponent(key)}`;
  const devStorage: ApiModule = (api) => {
    api.post("/dev/storage", async (c) => {
      const { file } = await c.req.parseBody();
      if (!(file instanceof File)) return c.body(null, 400);
      stored.set(c.req.query("key")!, Buffer.from(await file.arrayBuffer()));
      return c.body(null, 204);
    });
    api.get("/dev/storage", (c) => {
      const bytes = stored.get(c.req.query("key") ?? "");
      if (!bytes) return c.body(null, 404);
      c.header("Content-Disposition", "attachment");
      return c.body(new Uint8Array(bytes));
    });
  };
  return {
    devStorage,
    storage: {
      signUpload: async (key) => ({ url: storageUrl(key), fields: {} }),
      size: async (key) => stored.get(key)?.length ?? null,
      read: async (key) => stored.get(key)!,
      saveVerified: async (key, bytes) => void stored.set(key, Buffer.from(bytes)),
      signDownload: async (key) => storageUrl(key),
      delete: async (key) => void stored.delete(key),
    },
  };
}

function localFiles(db: Db, origin: string) {
  const { storage, devStorage } = attachmentStorage(origin);
  const internalToken = randomUUID();
  const fileApp = createFileServiceApp({
    db,
    storage,
    scan: async () => {},
    identityUrl: "http://identity.local",
    token: internalToken,
  });
  const files = internalClient("file", FILE_INTERNAL, {
    url: "http://file.local",
    token: internalToken,
    fetch: (async (input, init) => fileApp.request(String(input), init)) as typeof fetch,
  });
  return { files, devStorage };
}

type Options = Pick<LocalServiceOptions, "defaultEvent" | "eventContext"> & {
  materials?: { service: MaterialService };
};

/** 材料入口、访谈工具和画像读取共用已配置的材料服务。文件服务仅记录照片的归属与用途。 */
export function createLocalMedia(
  db: Db,
  authenticate: Authenticate,
  origin: string,
  options: Options,
) {
  const { files, devStorage } = localFiles(db, origin);
  const { materials, ...events } = options;
  const api = createMaterialApi(db, materials);
  const profile = createProfileModule(db, authenticate, origin, {
    ...events,
    materials: api,
    files: materials ? files : undefined,
  });
  const profileApi = createProfileApi(db, { page: (id) => profile.service.published(id) });
  const materialTools = materials ? createMaterialAgentTools(api) : [];
  const owner = async (request: Request) => {
    const userId = await authenticate(request);
    return userId ? { userId } : null;
  };
  const materialRoutes = [
    materials
      ? createMaterialModule(materials.service, owner, origin)
      : createMaterialLibrary(db, owner),
  ];
  return { files, devStorage, profile, profileApi, materialTools, materialRoutes };
}
