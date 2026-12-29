/** 联系方式（contact）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { ContactAudience, Uuid } from "../common";
import { ContactInput, ContactKind } from "../me";
import { Handle } from "../ids";
import {
  ContactCodeSettings,
  ContactCodeAudience,
  ContactSection,
  ContactReader,
  ContactImageRequest,
} from "../contact-section";
import { Done, method, query } from "./common";
import { NOTIFICATION_TARGET } from "./notify";

const Visible = z.object({ kind: ContactKind, label: z.string(), value: z.string() });

const Stored = Visible.extend({ id: Uuid, audience: ContactAudience });

const QrKind = z.enum(["wechat", "social"]);
const ReadRevision = z.string().min(1).max(256);

const SourceRef = z.strictObject({ event_id: Uuid, user_id: Uuid, grant_id: Uuid });

/** 旧服务只给总数。新服务按当前是否附有留言分组，补句后不再算作空白。 */
const PendingCounts = z
  .strictObject({
    user_id: Uuid,
    count: z.int().nonnegative(),
    with_message: z.int().nonnegative().optional(),
    without_message: z.int().nonnegative().optional(),
  })
  .refine(
    ({ count, with_message, without_message }) =>
      (with_message === undefined && without_message === undefined) ||
      (with_message !== undefined &&
        without_message !== undefined &&
        with_message + without_message === count),
  );

const IntroductionTarget = z.strictObject({ target_id: Uuid, version: z.int().positive() });

/** 推荐只读取实际积压和必要的资格证明，不接触渠道、介绍正文或收件人名单。 */
export const CONTACT_EXCHANGE = {
  pendingIntroductions: query(
    z.strictObject({ user_ids: z.array(Uuid).max(500) }),
    z.strictObject({
      items: z.array(PendingCounts).max(500),
    }),
  ),
  /** 仅收件人可从本次有效来信核实对方身份。 */
  incomingSource: query(SourceRef, z.strictObject({ sender_id: Uuid.nullable() })),
  /** 已接受的介绍，任一方可在反馈期限内核对。本次无权时不透露来源。 */
  meetingSource: query(
    SourceRef,
    z
      .strictObject({ accepted: z.boolean(), recommendation_id: Uuid.nullable() })
      .refine((result) => result.accepted || result.recommendation_id === null),
  ),
  /** 仅发起者可核对自己是否发过这次介绍。 */
  introductionSource: query(
    SourceRef,
    z.strictObject({
      found: z.boolean(),
      accepted: z.boolean(),
      recommendation_id: Uuid.nullable(),
    }),
  ),
};

export const CONTACT_INTERNAL = {
  ...CONTACT_EXCHANGE,
  /** 仅 api 拼活动首页时读取本人在本场仍能处理的入站申请数。 */
  pending: query(
    z.strictObject({ event_id: Uuid, user_id: Uuid }),
    z.strictObject({ count: z.int().nonnegative() }),
  ),
  /** 核实介绍请求及回应仍属于当前收件人。 */
  notificationTarget: NOTIFICATION_TARGET,
  /** 仅通知服务可批量核对当前的待处理来信，返回编号和原版本。 */
  availableIntroductions: query(
    z.strictObject({
      event_id: Uuid,
      user_id: Uuid,
      targets: z.array(IntroductionTarget).max(500),
    }),
    z.strictObject({ available: z.array(IntroductionTarget).max(500) }),
  ),
  /** 本场发出和接受的介绍数。只有总数 */
  introductions: query(
    z.object({ event_id: Uuid }),
    z.object({ sent: z.number().int(), accepted: z.number().int() }),
  ),
  connected: query(z.object({ a: Uuid, b: Uuid }), z.object({ connected: z.boolean() })),
  list: query(z.object({ user_id: Uuid }), z.object({ items: z.array(Stored) })),
  add: method(z.object({ user_id: Uuid, input: ContactInput }), z.object({ id: Uuid })),
  update: method(
    z.object({ user_id: Uuid, id: Uuid, input: ContactInput }),
    z.object({ found: z.boolean() }),
  ),
  remove: method(z.object({ user_id: Uuid, id: Uuid }), Done),
  /** 访问者按受众看得到的联系方式；看别人的会留访问记录 */
  visibleTo: query(
    z.object({ viewer_id: Uuid.nullable(), owner_id: Uuid, same_event: z.boolean() }),
    z.object({ items: z.array(Visible), revision: ReadRevision.optional() }),
  ),
  /** 仅由已复核发布版的个人主页接口调用，禁止向推荐和模型开放。 */
  contactSection: query(
    ContactReader,
    ContactSection.extend({ revision: ReadRevision.optional() }),
    12_000,
  ),
  /** 页面服务最后一次核对身份和发布版后再确认，复核不返回明文，也不再次记录访问。 */
  confirmRead: query(
    z.strictObject({
      viewer_id: Uuid,
      owner_id: Uuid,
      event_id: Uuid.optional(),
      handle: Handle.optional(),
      revision: ReadRevision,
    }),
    z.strictObject({ valid: z.boolean() }),
    12_000,
  ),
  contactImage: query(
    ContactImageRequest,
    z.strictObject({ base64: z.string().min(1).max(1_400_000), revision: ReadRevision.optional() }),
    12_000,
  ),
  qrSettings: query(z.strictObject({ user_id: Uuid }), ContactCodeSettings),
  setQrAudience: method(
    z.strictObject({
      user_id: Uuid,
      kind: QrKind,
      audience: ContactCodeAudience,
      revision: z.string().min(1).max(256),
    }),
    ContactCodeSettings,
  ),
  qrStatus: query(
    z.object({ user_id: Uuid }),
    z.object({ wechat: z.boolean(), social: z.boolean() }),
  ),
  saveQr: method(
    z.object({
      user_id: Uuid,
      kind: QrKind,
      base64: z.string(),
      // 旧版上传界面承诺仅本人可见，缺省时绝不替用户开放。
      audience: ContactCodeAudience.optional(),
    }),
    Done,
  ),
  removeQr: method(z.object({ user_id: Uuid, kind: QrKind }), Done),
};
