/** 报名与成员（signup）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { EventAccessFlags } from "../extension-contracts";
import { IsoDateTime, Uuid } from "../common";
import { method, query } from "./common";
import { EventMember, EventPeople, EventPerson } from "../event";

const Role = z.enum(["organizer", "member"]);
const EventRef = z.object({ event_id: Uuid });
const EventUser = z.object({ event_id: Uuid, user_id: Uuid });
const MaybeEvent = z.object({ event_id: Uuid.nullable() });

/** 一条成员记录，原样给活动服务判断权限用 */
export const Membership = z.object({
  event_id: Uuid,
  role: Role,
  duties: z.array(z.string()),
  state: z.string(),
  joined_at: z.string().nullable(),
});
export type Membership = z.infer<typeof Membership>;

/** 入口要在交付前核对画像，本次候选的内部编号不能送到场外浏览器。 */
export const SIGNUP_DIRECTORY = {
  people: query(
    z.strictObject({
      code: z.string(),
      user_id: Uuid.nullable(),
      /** 仅读取当前场次和读者的可见范围，不再查整份名单。 */
      scope_only: z.literal(true).optional(),
    }),
    EventPeople.extend({
      /** 只供入口比较前后两次读取，不是通行凭据。无候选时可省略。 */
      scope_revision: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
      insider: z.boolean(),
      items: z.array(EventPerson.omit({ has_profile: true }).extend({ user_id: Uuid })),
    }),
  ),
  members: query(
    EventUser,
    z.strictObject({ items: z.array(EventMember.omit({ has_profile: true })) }),
  ),
};
export const SIGNUP_INTERNAL = {
  /** 这个人在这场活动的成员记录；从没报过名为 null */
  membership: query(EventUser, z.object({ member: Membership.nullable() })),
  /** 这个人的全部成员记录 */
  memberships: query(z.object({ user_id: Uuid }), z.object({ items: z.array(Membership) })),
  /** 一批人在本场记录上的身份（广场里标“主办方”用） */
  roles: query(
    z.object({ event_id: Uuid, ids: z.array(Uuid) }),
    z.object({ roles: z.array(z.object({ id: Uuid, role: Role })) }),
  ),
  /** 不含主办方的人数 */
  counts: query(
    z.object({ event_ids: z.array(Uuid) }),
    z.object({
      items: z.array(
        z.object({
          event_id: Uuid,
          active: z.number(),
          pending: z.number(),
          waitlisted: z.number().optional(),
        }),
      ),
    }),
  ),
  organizers: query(EventRef, z.object({ ids: z.array(Uuid) })),
  /** 通知服务按当前权限查收件人。创建者与管理员各一份。 */
  managers: query(EventRef, z.object({ ids: z.array(Uuid) })),
  /** 建活动时把创建者记成主办方 */
  found: method(EventUser, z.object({})),
  /** 草稿删掉时清掉它的成员记录 */
  drop: method(EventRef, z.object({})),

  /** 两个人都已入场的一场活动 */
  sharedEvent: query(z.object({ a: Uuid, b: Uuid }), MaybeEvent),
  /** 本场已入场的成员 */
  activeMembers: query(EventRef, z.object({ ids: z.array(Uuid) })),
  /** 这个人在这场活动里的身份；不在本场（或还没通过审批）为 null */
  role: query(EventUser, z.object({ role: Role.nullable() })),
  /** 活动板块用：这个人在本场能做什么。不在本场为 null；创建者在草稿阶段也算 */
  standing: query(
    EventUser.extend({ verify_event: z.literal(true).optional() }),
    z.object({
      standing: z
        .object({
          role: Role,
          participant: z.boolean(),
          onsite: z.boolean(),
          /** 明确选场时才提供，草稿、未入场和已撤场均无此证明。 */
          event: z
            .strictObject({
              id: Uuid,
              ended: z.boolean(),
              admission_id: Uuid,
              entrances: EventAccessFlags.optional(),
            })
            .optional(),
        })
        .nullable(),
    }),
  ),
  /** 本场成员和本次入场标识。旧服务缺少标识时不能确认比赛任命。 */
  roster: query(
    EventRef,
    z.object({
      members: z.array(
        z.object({
          id: Uuid,
          role: Role,
          admission_id: Uuid.optional(),
          joined_at: IsoDateTime.nullable().optional(),
        }),
      ),
    }),
  ),
  /** 找人默认用哪一场 */
  matchEvent: query(z.object({ user_id: Uuid }), MaybeEvent),
  /** 画像访谈默认跟哪一场（还没结束的） */
  currentEvent: query(z.object({ user_id: Uuid }), MaybeEvent),
  /** 统计和导出用。调用方先用 standing 确认提问的人是主办方 */
  report: query(
    EventRef,
    z.object({
      title: z.string(),
      members: z.array(
        z.object({
          id: Uuid,
          state: z.string(),
          organizer: z.boolean(),
          duties: z.array(z.string()),
          joined_at: z.string().nullable(),
        }),
      ),
    }),
  ),
  /** 报名方式改成直接加入后，放行等审批的人 */
  admitPending: method(z.object({ event_id: Uuid }), z.object({}), 35_000),
  /** 按主办方的名单入场：不走审批和名额限制，角色并到已有的上面 */
  admit: method(
    z.object({
      event_id: Uuid,
      user_id: Uuid,
      duties: z.array(z.enum(["staff", "judge", "guest"])),
    }),
    z.object({}),
  ),
  /** 凭邀请码报名：identity 在注册时也走这里 */
  join: method(z.object({ user_id: Uuid, code: z.string() }), z.object({ state: z.string() })),
};
