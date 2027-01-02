import {
  Uuid,
  type CONTACT_INTERNAL,
  type InternalApi,
  type IntroductionNotice,
  type NOTIFY_INTERNAL,
  type NOTIFY_READ,
} from "@jiaoji/schema";
import { AppError, httpGuards, uuidParam, type ApiModule, type Authenticate } from "@jiaoji/server";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

type Recipient = { user_id: string; event_id: string };
type Sources = {
  notifications: InternalApi<typeof NOTIFY_READ & typeof NOTIFY_INTERNAL>;
  contacts: Pick<
    InternalApi<typeof CONTACT_INTERNAL>,
    "availableIntroductions" | "notificationTarget"
  >;
};

const root = "/events/:eventId/notifications";
const pagination = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: Uuid.optional(),
});
const limit = bodyLimit({
  maxSize: 1024,
  onError: () => {
    throw new AppError("payload_too_large", "请求太大，请刷新后再试。");
  },
});

async function verify(
  contacts: Sources["contacts"],
  recipient: Recipient,
  notices: IntroductionNotice[],
) {
  const confirmed: IntroductionNotice[] = [];
  const requests = notices.filter((notice) => notice.kind === "introduction");
  for (let start = 0; start < requests.length; start += 500) {
    const batch = requests.slice(start, start + 500);
    const targets = batch.map(({ target_id, version }) => ({ target_id, version }));
    const { available } = await contacts.availableIntroductions({ ...recipient, targets });
    const active = new Set(available.map((item) => item.target_id + "/" + item.version));
    confirmed.push(...batch.filter((item) => active.has(item.target_id + "/" + item.version)));
  }
  for (const notice of notices) {
    if (notice.kind !== "introduction_result") continue;
    const result = await contacts.notificationTarget({ ...recipient, ...notice });
    if (result.available) confirmed.push(notice);
  }
  return confirmed;
}

// 入口只核对当前收件人的编号与版本。摘要、分页和打开都由通知模块再次确认权限。
async function checked(sources: Sources, recipient: Recipient, id?: string) {
  const { targets } = await sources.notifications.targets(id ? { ...recipient, id } : recipient);
  try {
    const confirmed = await verify(sources.contacts, recipient, targets);
    return { ...recipient, confirmed };
  } catch {
    throw new AppError("unavailable", "暂时无法确认通知状态，请稍后重试或回活动查看。");
  }
}

export function createNotifications(authenticate: Authenticate, origin: string, sources: Sources) {
  const { signedIn } = httpGuards(authenticate, origin);
  const { notifications } = sources;
  const register: ApiModule = (api) => {
    api.get(root, limit, async (c) => {
      c.header("Cache-Control", "no-store");
      const user_id = await signedIn(c);
      const parsed = pagination.safeParse(c.req.query());
      if (!parsed.success) throw new AppError("bad_request", "请返回通知列表重新翻页。");
      const event_id = uuidParam(c, "eventId", "活动不存在");
      const viewer = await checked(sources, { user_id, event_id });
      return c.json(await notifications.page({ ...viewer, ...parsed.data }));
    });
    api.get(root + "/:id/open", limit, async (c) => {
      c.header("Cache-Control", "no-store");
      const user_id = await signedIn(c);
      const event_id = uuidParam(c, "eventId", "活动不存在");
      const id = uuidParam(c, "id", "通知不存在");
      const viewer = await checked(sources, { user_id, event_id }, id);
      return c.json(await notifications.open({ ...viewer, id }));
    });
  };
  const summary = async ({ user_id, event_id }: Recipient) =>
    notifications.summary(await checked(sources, { user_id, event_id }));
  return { summary, register };
}
