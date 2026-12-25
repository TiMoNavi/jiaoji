/**
 * 名单（18 第 2 节）：主办方导入，参与者按主办方选的方式核验后认领。
 * 安全上的几条固定规则写在这里，主办方关不掉。
 */
import type { Db } from "@jiaoji/db";
import {
  ROSTER_MAX_BYTES,
  type EVENT_INTERNAL,
  type SIGNUP_INTERNAL,
  type IDENTITY_INTERNAL,
  type InternalApi,
  type ONBOARDING_INTERNAL,
  type RosterClaim,
  type RosterClaimResult,
  type RosterField,
  type RosterImport,
  type RosterIssue,
  type RosterMapping,
  type RosterMethod,
  type RosterOverview,
  type RosterPrefill,
  type RosterSettings,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { RateLimiter } from "@jiaoji/service-kit";
import { and, asc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { accessLog, entries, rosters } from "./db";
import { readSheet } from "./sheet";

type Entry = typeof entries.$inferSelect;
type Duty = "staff" | "judge" | "guest";

export interface RosterDeps {
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "brief">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "admit" | "standing">;
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "digest" | "verified" | "cards">;
  onboarding: InternalApi<typeof ONBOARDING_INTERNAL>;
  /** 凭学号、核验码、链接认领的次数限制 */
  attempts: RateLimiter;
  clock?: () => Date;
}

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
/** 去掉 0、O、1、I、L 这些容易抄错的 */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

const DUTY_NAMES: Record<string, Duty> = {
  工作人员: "staff",
  staff: "staff",
  评委: "judge",
  judge: "judge",
  嘉宾: "guest",
  guest: "guest",
};

const SUGGESTIONS: [RegExp, RosterField][] = [
  [/姓名|名字|^name$/i, "name"],
  [/手机|电话|phone|mobile/i, "phone"],
  [/邮箱|邮件|e-?mail/i, "email"],
  [/学号|工号|student/i, "student_id"],
  [/角色|身份|role|duty/i, "duty"],
  [/学院|单位|机构|公司|学校/, "org"],
  [/专业|年级|班级/, "major"],
  [/职务|职称|头衔|title/i, "title"],
  [/简介|介绍/, "intro"],
  [/研究|方向|兴趣/, "research"],
  [/能提供|擅长|技能/, "offer"],
];

function suggest(columns: string[]): RosterMapping {
  const taken = new Set<RosterField>();
  const mapping: RosterMapping = {};
  for (const column of columns) {
    const field = SUGGESTIONS.find(([pattern, f]) => !taken.has(f) && pattern.test(column))?.[1];
    if (!field) continue;
    taken.add(field);
    mapping[column] = field;
  }
  return mapping;
}

const decode = (content: string) => {
  const bytes = Buffer.from(content, "base64");
  if (bytes.length > ROSTER_MAX_BYTES) throw new AppError("payload_too_large", "文件最多 5 MB");
  return bytes;
};

const list = (value: string) =>
  value
    .split(/[、,，;；\n]/)
    .map((item) => item.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 20);

function prefillOf(cells: Partial<Record<RosterField, string>>): RosterPrefill {
  return {
    name: (cells.name ?? "").slice(0, 40),
    role: [cells.org, cells.major, cells.title].filter(Boolean).join(" ").slice(0, 120),
    skills: list(cells.offer ?? ""),
    interests: list(cells.research ?? ""),
    material: (cells.intro ?? "").slice(0, 2000),
  };
}

export function createRosterService(
  db: Db,
  { events, signups, identity, onboarding, attempts, clock = () => new Date() }: RosterDeps,
) {
  /** 只有主办方和管理员能看和改名单 */
  async function manager(userId: string, eventId: string) {
    const { standing } = await signups.standing({ event_id: eventId, user_id: userId });
    if (!standing) throw new AppError("not_found", "活动不存在");
    if (standing.role !== "organizer") throw new AppError("forbidden", "只有主办方能管理名单");
  }

  const record = (eventId: string, actorId: string, action: string) =>
    db.insert(accessLog).values({ eventId, actorId, action, createdAt: clock() });

  const settings = async (eventId: string) =>
    (await db.select().from(rosters).where(eq(rosters.eventId, eventId)))[0];

  const entryOf = async (eventId: string, entryId: string) => {
    const [entry] = await db
      .select()
      .from(entries)
      .where(and(eq(entries.id, entryId), eq(entries.eventId, eventId)));
    if (!entry) throw new AppError("not_found", "名单里没有这一行");
    return entry;
  };

  const claimedBy = async (eventId: string, userId: string) =>
    (
      await db
        .select()
        .from(entries)
        .where(and(eq(entries.eventId, eventId), eq(entries.claimedBy, userId)))
    )[0];

  /** 按表格内容得出每一行要存的东西；有问题的行单独报出来 */
  async function parse(input: RosterImport) {
    const { columns, rows } = readSheet(input.filename, decode(input.content));
    const read = rows.map((row) => {
      const cells: Partial<Record<RosterField, string>> = {};
      columns.forEach((column, index) => {
        const field = input.mapping[column];
        if (field && row[index]) cells[field] = row[index]!;
      });
      return cells;
    });
    const digests = await identity.digest({
      phones: read.map((cells) => (cells.phone ?? "").slice(0, 40)),
      emails: read.map((cells) => (cells.email ?? "").slice(0, 200)),
    });
    const issues: RosterIssue[] = [];
    const seen = new Set<string>();
    const good = read.flatMap((cells, index) => {
      const row = index + 2;
      const fail = (message: string) => {
        issues.push({ row, message });
        return [];
      };
      const phoneDigest = digests.phones[index] ?? null;
      const emailDigest = digests.emails[index] ?? null;
      if (!cells.name) return fail("没有姓名");
      if (cells.phone && !phoneDigest) return fail("手机号格式不对");
      if (cells.email && !emailDigest) return fail("邮箱格式不对");
      const studentId = cells.student_id?.replace(/\.0$/, "").slice(0, 40) ?? null;
      if (studentId && /^\d(\.\d+)?e\+?\d+$/i.test(studentId)) {
        return fail("学号被表格改成了科学计数法，把这一列设成文本再导");
      }
      const duties = list(cells.duty ?? "").filter((name) => !["成员", "参与者"].includes(name));
      const unknown = duties.find((name) => !DUTY_NAMES[name.toLowerCase()]);
      if (unknown) return fail(`角色“${unknown}”不能通过名单发放`);
      // 主办方开的方式里，至少有一种能认出这一行
      const reachable = input.methods.some(
        (method) =>
          method === "link" ||
          (method === "phone" && phoneDigest) ||
          (method === "email" && emailDigest) ||
          ((method === "student" || method === "student_code") && studentId),
      );
      if (!reachable) return fail("按所选的核验方式认不出这个人");
      const identityKey = studentId
        ? `s:${studentId}`
        : phoneDigest
          ? `p:${phoneDigest}`
          : emailDigest
            ? `e:${emailDigest}`
            : `n:${cells.name}|${cells.org ?? ""}`;
      if (seen.has(identityKey)) return fail("和前面的行重复");
      seen.add(identityKey);
      return [
        {
          identityKey,
          studentId,
          phoneDigest,
          phoneTail: phoneDigest ? cells.phone!.replace(/\D/g, "").slice(-4) : null,
          emailDigest,
          duties: [...new Set(duties.map((name) => DUTY_NAMES[name.toLowerCase()]!))],
          prefill: prefillOf(cells),
        },
      ];
    });
    return { good, issues };
  }

  /** “仅限名单”的活动名单是唯一入口，不看“只补资料”的设置 */
  async function admitting(eventId: string) {
    const { event } = await events.brief({ event_id: eventId });
    if (event?.join_policy === "roster") return true;
    return (await settings(eventId))?.admits ?? true;
  }

  /** 把这一行记到账号名下，需要时入场。可靠程度决定能带哪些角色 */
  async function grant(entry: Entry, userId: string, duties: Duty[]) {
    const [updated] = await db
      .update(entries)
      .set({ status: "claimed", claimedBy: userId, claimedAt: clock() })
      .where(and(eq(entries.id, entry.id), ne(entries.status, "claimed")))
      .returning();
    if (!updated) return false;
    try {
      if (await admitting(entry.eventId)) {
        await signups.admit({ event_id: entry.eventId, user_id: userId, duties });
      }
    } catch (error) {
      await db
        .update(entries)
        .set({ status: entry.status, claimedBy: entry.claimedBy, claimedAt: entry.claimedAt })
        .where(eq(entries.id, entry.id));
      throw error;
    }
    return true;
  }

  async function eventByCode(code: string) {
    const { event } = await events.brief({ invite_code: code });
    if (!event) throw new AppError("not_found", "邀请码无效");
    return event;
  }

  return {
    async overview(userId: string, eventId: string): Promise<RosterOverview> {
      await manager(userId, eventId);
      const [config, rows] = await Promise.all([
        settings(eventId),
        db.select().from(entries).where(eq(entries.eventId, eventId)).orderBy(asc(entries.id)),
      ]);
      const ids = [...new Set(rows.flatMap((row) => (row.claimedBy ? [row.claimedBy] : [])))];
      const names = new Map(
        (ids.length ? (await identity.cards({ ids })).cards : []).map((card) => [
          card.id,
          card.displayName,
        ]),
      );
      await record(eventId, userId, "view");
      return {
        methods: (config?.methods ?? []) as RosterMethod[],
        admits: config?.admits ?? true,
        total: rows.length,
        claimed: rows.filter((row) => row.status === "claimed").length,
        awaiting: rows.filter((row) => row.status === "awaiting").length,
        entries: rows
          .map((row) => ({
            id: row.id,
            name: String(row.prefill.name ?? ""),
            student_id: row.studentId,
            phone_tail: row.phoneTail,
            duties: row.duties,
            status: row.status,
            claimant: row.claimedBy ? (names.get(row.claimedBy) ?? "已注销") : null,
          }))
          // 要主办方处理的排在前面
          .sort(
            (a, b) =>
              Number(b.status === "awaiting") - Number(a.status === "awaiting") ||
              a.name.localeCompare(b.name, "zh-CN"),
          ),
      };
    },

    async preview(userId: string, eventId: string, filename: string, content: string) {
      await manager(userId, eventId);
      const { columns, rows } = readSheet(filename, decode(content));
      return { columns, sample: rows.slice(0, 5), total: rows.length, suggested: suggest(columns) };
    },

    /** 再次导入按同一个人更新；已认领的行不动 */
    async import(userId: string, eventId: string, input: RosterImport) {
      await manager(userId, eventId);
      const { good, issues } = await parse(input);
      const counts = await db.transaction(async (tx) => {
        const config = {
          methods: [...new Set(input.methods)],
          createdBy: userId,
          updatedAt: clock(),
          ...(input.admits === undefined ? {} : { admits: input.admits }),
        };
        await tx
          .insert(rosters)
          .values({ eventId, ...config })
          .onConflictDoUpdate({ target: rosters.eventId, set: config });
        const existing = new Map(
          (await tx.select().from(entries).where(eq(entries.eventId, eventId))).map((row) => [
            row.identityKey,
            row,
          ]),
        );
        let added = 0;
        let updated = 0;
        let skipped = 0;
        for (const row of good) {
          const old = existing.get(row.identityKey);
          if (old?.status === "claimed") skipped += 1;
          else if (old) {
            await tx.update(entries).set(row).where(eq(entries.id, old.id));
            updated += 1;
          } else {
            await tx.insert(entries).values({ eventId, ...row });
            added += 1;
          }
        }
        return { added, updated, skipped };
      });
      await record(eventId, userId, "import");
      return { ...counts, issues: issues.slice(0, 100) };
    },

    /** 给还没认领的人发核验码或链接令牌；旧的作废，明文只返回这一次 */
    async configure(userId: string, eventId: string, { admits }: RosterSettings) {
      await manager(userId, eventId);
      const [updated] = await db
        .update(rosters)
        .set({ admits, updatedAt: clock() })
        .where(eq(rosters.eventId, eventId))
        .returning();
      if (!updated) throw new AppError("conflict", "先导入名单");
    },

    async credentials(userId: string, eventId: string, kind: "code" | "link") {
      await manager(userId, eventId);
      const rows = await db
        .select()
        .from(entries)
        .where(and(eq(entries.eventId, eventId), eq(entries.status, "unclaimed")));
      const items = [];
      for (const row of rows) {
        const secret = kind === "code" ? newCode() : randomBytes(18).toString("base64url");
        await db
          .update(entries)
          .set(kind === "code" ? { codeDigest: sha(secret) } : { linkDigest: sha(secret) })
          .where(eq(entries.id, row.id));
        items.push({
          name: String(row.prefill.name ?? ""),
          student_id: row.studentId,
          secret,
        });
      }
      await record(eventId, userId, `credentials:${kind}`);
      return { items };
    },

    /** 只凭学号的认领等主办方点头。通过了也只给嘉宾身份，不给工作人员和评委 */
    async approve(userId: string, eventId: string, entryId: string) {
      await manager(userId, eventId);
      const entry = await entryOf(eventId, entryId);
      if (entry.status !== "awaiting" || !entry.claimedBy) {
        throw new AppError("conflict", "这一行没有在等确认");
      }
      const duties = entry.duties.filter((duty): duty is "guest" => duty === "guest");
      await grant(entry, entry.claimedBy, duties);
    },

    async reject(userId: string, eventId: string, entryId: string) {
      await manager(userId, eventId);
      const entry = await entryOf(eventId, entryId);
      if (entry.status !== "awaiting") throw new AppError("conflict", "这一行没有在等确认");
      await db
        .update(entries)
        .set({ status: "unclaimed", claimedBy: null, claimedAt: null })
        .where(eq(entries.id, entryId));
    },

    async destroy(userId: string, eventId: string) {
      await manager(userId, eventId);
      await db.delete(entries).where(eq(entries.eventId, eventId));
      await db.delete(rosters).where(eq(rosters.eventId, eventId));
      await record(eventId, userId, "delete");
    },

    /** 参与者进页面时看这场活动能用哪些方式核验 */
    async lookup(code: string) {
      const event = await eventByCode(code);
      const config = await settings(event.id);
      return {
        event_id: event.id,
        title: event.title,
        methods: (config?.methods ?? []) as RosterMethod[],
        admits: await admitting(event.id),
      };
    },

    async claim(userId: string, input: RosterClaim): Promise<RosterClaimResult> {
      const event = await eventByCode(input.invite_code);
      const admits = await admitting(event.id);
      const result = (state: RosterClaimResult["state"], entry?: Entry): RosterClaimResult => ({
        state,
        event_id: event.id,
        admitted: state === "claimed" && admits,
        prefill: state === "claimed" && entry ? (entry.prefill as RosterPrefill) : null,
      });
      const config = await settings(event.id);
      if (!config?.methods.includes(input.method)) {
        throw new AppError("forbidden", "这场活动没有开这种核验方式");
      }
      const mine = await claimedBy(event.id, userId);
      if (mine) {
        // 认领过但还不在场：名单改成直接入场了，或本人退出后回来
        if (mine.status === "claimed" && admits) {
          const { standing } = await signups.standing({ event_id: event.id, user_id: userId });
          if (!standing?.participant) {
            const duties = mine.duties.filter((duty): duty is "guest" => duty === "guest");
            await signups.admit({ event_id: event.id, user_id: userId, duties });
          }
        }
        return result(mine.status === "claimed" ? "claimed" : "awaiting", mine);
      }

      const here = and(eq(entries.eventId, event.id), ne(entries.status, "claimed"));
      let found: Entry | undefined;
      if (input.method === "phone" || input.method === "email") {
        const verified = await identity.verified({ user_id: userId });
        const digests = input.method === "phone" ? verified.phones : verified.emails;
        const column = input.method === "phone" ? entries.phoneDigest : entries.emailDigest;
        if (digests.length) {
          [found] = await db
            .select()
            .from(entries)
            .where(and(here, inArray(column, digests)));
        }
      } else {
        if (!(await attempts.take(`${event.id}:${userId}`))) {
          throw new AppError("rate_limited", "试的次数太多了，过一会儿再来");
        }
        const studentId = input.student_id ?? "";
        const secret = input.secret ?? "";
        if (input.method === "student") {
          // 学号同学之间都知道：只记下申请。找不找得到都回一样的话
          await db
            .update(entries)
            .set({ status: "awaiting", claimedBy: userId, claimedAt: clock() })
            .where(
              and(
                eq(entries.eventId, event.id),
                eq(entries.studentId, studentId),
                eq(entries.status, "unclaimed"),
              ),
            );
          return result("awaiting");
        }
        const match =
          input.method === "link"
            ? eq(entries.linkDigest, sha(secret))
            : and(
                eq(entries.studentId, studentId),
                eq(entries.codeDigest, sha(secret.toUpperCase())),
              );
        [found] = await db.select().from(entries).where(and(here, match));
      }
      if (!found) return result("not_found");
      // 工作人员身份只认手机号和邮箱
      const strong = input.method === "phone" || input.method === "email";
      const duties = found.duties.filter(
        (duty): duty is Duty => strong || duty === "guest" || duty === "judge",
      );
      return (await grant(found, userId, duties)) ? result("claimed", found) : result("not_found");
    },

    async mine(userId: string, eventId: string) {
      const entry = await claimedBy(eventId, userId);
      return {
        state: entry?.status ?? null,
        prefill: entry?.status === "claimed" ? (entry.prefill as RosterPrefill) : null,
      };
    },

    /** 本人改过、确认过的资料写进进场资料：只补空着的部分 */
    async confirm(userId: string, eventId: string, prefill: RosterPrefill) {
      const entry = await claimedBy(eventId, userId);
      if (entry?.status !== "claimed") throw new AppError("not_found", "名单里没有你的资料");
      const stored = (await onboarding.onboarding({ user_id: userId }))
        .profile as Partial<RosterPrefill> | null;
      const keep = <T extends string | string[]>(old: T | undefined, next: T) =>
        old && old.length ? old : next;
      await onboarding.saveOnboarding({
        user_id: userId,
        data: {
          name: keep(stored?.name, prefill.name),
          role: keep(stored?.role, prefill.role),
          skills: keep(stored?.skills, prefill.skills),
          interests: keep(stored?.interests, prefill.interests),
          material: keep(stored?.material, prefill.material),
        },
      });
    },

    /** 活动结束 30 天后，没人认领的行删掉 */
    async sweep() {
      const ids = await db.selectDistinct({ eventId: entries.eventId }).from(entries);
      for (const { eventId } of ids) {
        const { event } = await events.brief({ event_id: eventId });
        const ended = event?.ends_at ? Date.parse(event.ends_at) : null;
        if (ended === null || clock().getTime() - ended < 30 * 24 * 3600 * 1000) continue;
        await db
          .delete(entries)
          .where(
            and(
              eq(entries.eventId, eventId),
              or(ne(entries.status, "claimed"), isNull(entries.claimedBy)),
            ),
          );
      }
    },
  };
}

export type RosterService = ReturnType<typeof createRosterService>;
