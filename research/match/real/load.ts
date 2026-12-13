/**
 * 真实黑客松数据（私有）→ 匹配卡。任务 41 · 真实数据测试。
 *
 * 数据是 Bohack 2026-11-23 的历史快照（报名答案、队伍、作品），只在私有环境使用：
 * - 不复制进仓库，不提交，不发给任何外部服务；
 * - 报告里只有聚合数字，没有任何人的原文、编号或队伍名；
 * - 用户编号一律单向哈希后再使用。
 *
 * 数据位置由环境变量 HACKATHON_DATA_DIR 指定，默认 references/黑客松测试资料。
 * 按 测试使用说明.md：只取 status = accepted 且 shareWithPartners = true 的报名，视为同意“用于推荐”。
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { FACT_TEXT_MAX } from "../../../packages/schema/src/index";
import type { CardFact, MatchCard } from "../../../apps/api/src/match/types";

export const dataDir = () => process.env.HACKATHON_DATA_DIR ?? "references/黑客松测试资料";

const read = async <T>(name: string): Promise<T> =>
  JSON.parse(await readFile(join(dataDir(), name), "utf8")) as T;

interface Registration {
  id: string;
  user_id: string;
  status: string;
  answers: {
    skills?: string[] | string;
    skillsDetail?: string;
    skillsOther?: string;
    keywords?: string;
    pastWork?: string;
    shareWithPartners?: boolean | string;
  };
}
interface TeamMember {
  team_id: string;
  user_id: string;
}
interface Team {
  id: string;
  track: string;
  one_liner: string;
}

export const hash = (value: string) =>
  createHash("sha256").update(`jiaoji-eval:${value}`).digest("hex").slice(0, 10);

const clip = (text: string) => text.trim().slice(0, FACT_TEXT_MAX);

function tagsOf(value: Registration["answers"]["skills"]): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string")
    return value.match(/[^[\]'",\s][^[\]'",]*/gu)?.map((t) => t.trim()) ?? [];
  return [];
}

export interface RealPerson {
  card: MatchCard;
  tags: string[];
  teamId?: string;
}

export interface RealData {
  people: RealPerson[];
  teams: Map<string, { track: string; members: string[] }>;
  totals: { registrations: number; accepted: number; consented: number };
}

export async function loadReal(): Promise<RealData> {
  const [registrations, members, teams] = await Promise.all([
    read<Registration[]>("报名记录.json"),
    read<TeamMember[]>("队伍成员.json"),
    read<Team[]>("队伍资料.json"),
  ]);
  const eventId = "real-bohack";
  const accepted = registrations.filter((r) => r.status === "accepted");
  const consented = accepted.filter(
    (r) => String(r.answers.shareWithPartners).toLowerCase() === "true",
  );
  const teamOf = new Map(members.map((m) => [m.user_id, m.team_id]));

  const people = consented.map((registration, index): RealPerson => {
    const a = registration.answers;
    const tags = tagsOf(a.skills);
    const facts: CardFact[] = [];
    const add = (block: string, role: CardFact["role"], text: string | undefined) => {
      const body = clip(text ?? "");
      if (body)
        facts.push({
          id: `f_${String(index).padStart(3, "0")}_${facts.length}`,
          role,
          block,
          text: body,
        });
    };
    const skills = [...tags, ...(a.skillsOther ? [a.skillsOther] : [])].join("、");
    add("skills", "offer", skills ? `擅长：${skills}` : undefined);
    add("skillsDetail", "offer", a.skillsDetail);
    add("pastWork", "evidence", a.pastWork);
    add("keywords", "style", a.keywords);
    const teamId = teamOf.get(registration.user_id);
    return {
      card: { userId: `p_${hash(registration.user_id)}`, eventId, facts },
      tags,
      ...(teamId ? { teamId } : {}),
    };
  });

  const teamMap = new Map<string, { track: string; members: string[] }>();
  for (const team of teams) teamMap.set(team.id, { track: team.track, members: [] });
  const byUser = new Map(consented.map((r) => [r.user_id, `p_${hash(r.user_id)}`]));
  for (const m of members) {
    const id = byUser.get(m.user_id);
    if (id) teamMap.get(m.team_id)?.members.push(id);
  }
  return {
    people,
    teams: teamMap,
    totals: {
      registrations: registrations.length,
      accepted: accepted.length,
      consented: consented.length,
    },
  };
}
