import { ContactInput, MAX_CONTACTS, checkContactValue, Uuid } from "@jiaoji/schema";
import { AppError, imageType, jsonBody } from "@jiaoji/server";
import type { Hono } from "hono";
import type { MeContext } from "./context";

export const CONTACT_QR_LIMIT = 1024 * 1024;

function checkContact(input: ContactInput, ageBand: string) {
  const problem = checkContactValue(input.kind, input.value);
  if (problem) throw new AppError("validation_failed", problem);
  if (ageBand !== "adult" && input.audience === "public") {
    throw new AppError(
      "forbidden",
      "未成年人的联系方式不能对所有人公开，请选“同一场活动的人”或更小的范围",
    );
  }
}

/** 二维码不进入材料、画像或 AI。 */
export function registerContactQrs(api: Hono, { book, signedIn, writer }: MeContext) {
  api.get("/me/contact-qrs", async (c) =>
    c.json(await book.qrStatus({ user_id: await signedIn(c) })),
  );
  api.put("/me/contact-qrs/:kind", async (c) => {
    const userId = await writer(c);
    const kind = c.req.param("kind");
    if (kind !== "wechat" && kind !== "social")
      throw new AppError("not_found", "没有这个二维码类型");
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const type = imageType(bytes);
    if (!bytes.length || !type)
      throw new AppError("validation_failed", "请选一张 JPG、PNG 或 WebP 二维码图片");
    if (bytes.length > CONTACT_QR_LIMIT)
      throw new AppError("payload_too_large", "二维码图片不能超过 1MB");
    await book.saveQr({
      user_id: userId,
      kind,
      base64: Buffer.from(bytes).toString("base64"),
    });
    return c.json({ kind, uploaded: true });
  });
  api.delete("/me/contact-qrs/:kind", async (c) => {
    const userId = await writer(c);
    const kind = c.req.param("kind");
    if (kind !== "wechat" && kind !== "social")
      throw new AppError("not_found", "没有这个二维码类型");
    await book.removeQr({ user_id: userId, kind });
    return c.body(null, 204);
  });
}

export function registerContacts(api: Hono, { book, signedIn, writer, account }: MeContext) {
  api.get("/me/contacts", async (c) => c.json(await book.list({ user_id: await signedIn(c) })));
  api.post("/me/contacts", async (c) => {
    const userId = await writer(c);
    const input = await jsonBody(c, ContactInput);
    const user = await account(userId);
    checkContact(input, user.ageBand);
    const existing = (await book.list({ user_id: userId })).items;
    if (existing.length >= MAX_CONTACTS)
      throw new AppError("conflict", `最多留 ${MAX_CONTACTS} 个联系方式`);
    if (existing.some((item) => item.kind === input.kind && item.value === input.value)) {
      throw new AppError("conflict", "这个联系方式已经添加过了");
    }
    const { id } = await book.add({ user_id: userId, input });
    return c.json({ id, ...input }, 201);
  });
  api.patch("/me/contacts/:id", async (c) => {
    const userId = await writer(c);
    const id = Uuid.safeParse(c.req.param("id"));
    if (!id.success) throw new AppError("not_found", "没有这个联系方式");
    const input = await jsonBody(c, ContactInput);
    const user = await account(userId);
    checkContact(input, user.ageBand);
    if (!(await book.update({ user_id: userId, id: id.data, input })).found)
      throw new AppError("not_found", "没有这个联系方式");
    return c.json({ id: id.data, ...input });
  });
  api.delete("/me/contacts/:id", async (c) => {
    const userId = await writer(c);
    const id = Uuid.safeParse(c.req.param("id"));
    if (!id.success) throw new AppError("not_found", "没有这个联系方式");
    await book.remove({ user_id: userId, id: id.data });
    return c.body(null, 204);
  });
}
