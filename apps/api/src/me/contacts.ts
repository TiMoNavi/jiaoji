import {
  ContactCodeAudience,
  ContactCodeChange,
  ContactCodeKind,
  ContactInput,
  MAX_CONTACTS,
  checkContactValue,
  Uuid,
} from "@jiaoji/schema";
import { AppError, imageType, jsonBody } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import type { MeContext } from "./context";

export const CONTACT_QR_LIMIT = 1024 * 1024;

function checkContact(input: ContactInput) {
  const problem = checkContactValue(input.kind, input.value);
  if (problem) throw new AppError("validation_failed", problem);
}

function qrKind(c: Context) {
  const kind = ContactCodeKind.safeParse(c.req.param("kind"));
  if (!kind.success) throw new AppError("not_found", "没有这个二维码类型");
  return kind.data;
}

function requestedAudience(c: Context) {
  const values = c.req.queries("audience");
  if (!values) return undefined;
  const selected = ContactCodeAudience.safeParse(values[0]);
  if (values.length !== 1 || !selected.success)
    throw new AppError("validation_failed", "请选择有效的二维码可见范围。");
  return selected.data;
}

/** 新客户端绑定打开面板时的账号。未升级的客户端仍按当前登录账号保存。 */
function checkCodeOwner(c: Context, userId: string) {
  const expected = c.req.queries("expected_user_id");
  if (expected && (expected.length !== 1 || expected[0] !== userId))
    throw new AppError("forbidden", "登录账号已变化，请重新打开联系方式。");
}

async function uploadCode(c: Context, { book, writer, account }: MeContext) {
  const userId = await writer(c);
  checkCodeOwner(c, userId);
  const kind = qrKind(c);
  const audience = requestedAudience(c);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.length || !imageType(bytes))
    throw new AppError("validation_failed", "请选一张 JPG、PNG 或 WebP 二维码图片");
  if (bytes.length > CONTACT_QR_LIMIT)
    throw new AppError("payload_too_large", "二维码图片不能超过 1MB");
  await account(userId);
  await book.saveQr({
    user_id: userId,
    kind,
    base64: Buffer.from(bytes).toString("base64"),
    ...(audience ? { audience } : {}),
  });
  return c.json({ kind, uploaded: true });
}

/** 二维码不进入材料、画像或 AI。 */
export function registerContactQrs(api: Hono, context: MeContext) {
  const { book, signedIn, writer, account } = context;
  api.get("/me/contact-qrs", async (c) =>
    c.json(await book.qrStatus({ user_id: await signedIn(c) })),
  );
  api.get("/me/contact-qrs/settings", async (c) => {
    const user_id = await signedIn(c);
    await account(user_id);
    return c.json(await book.qrSettings({ user_id }));
  });
  api.patch("/me/contact-qrs/:kind", async (c) => {
    const user_id = await writer(c);
    const { expected_user_id, audience, revision } = await jsonBody(c, ContactCodeChange);
    if (expected_user_id !== user_id)
      throw new AppError("forbidden", "登录账号已变化，请重新打开联系方式。");
    await account(user_id);
    return c.json(await book.setQrAudience({ user_id, kind: qrKind(c), audience, revision }));
  });
  api.put("/me/contact-qrs/:kind", (c) => uploadCode(c, context));
  api.delete("/me/contact-qrs/:kind", async (c) => {
    const user_id = await writer(c);
    checkCodeOwner(c, user_id);
    await account(user_id);
    await book.removeQr({ user_id, kind: qrKind(c) });
    return c.body(null, 204);
  });
}

// 账号创建和联系渠道是两次请求。跨标签页换了登录账号时，拒绝旧页面的补存。
const CreateContact = ContactInput.extend({ expected_user_id: Uuid.optional() });

export function registerContacts(api: Hono, { book, signedIn, writer, account }: MeContext) {
  api.get("/me/contacts", async (c) => c.json(await book.list({ user_id: await signedIn(c) })));
  api.post("/me/contacts", async (c) => {
    const userId = await writer(c);
    const { expected_user_id, ...input } = await jsonBody(c, CreateContact);
    if (expected_user_id && expected_user_id !== userId)
      throw new AppError("forbidden", "登录账号已变化，请用注册时的账号重新登录");
    await account(userId);
    checkContact(input);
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
    await account(userId);
    checkContact(input);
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
