import { api } from "@jiaoji/api-client";
import { MatchAnswer, type DiscoveryPerson } from "@jiaoji/schema";
import { changed } from "./requests";

export const cloudExamples = ["适合跟我组队吗", "能帮我什么", "第一句说什么"];
export const holdDuration = 650;

export function asksForPeople(question: string, name?: string) {
  if (!name) return true;
  const text = question.replace(/\s+/gu, "");
  if (
    /还有谁|^(?:请|能否|能不能|可以)?(?:帮我找|给我推荐|找个|找位|想认识|我想找|我在找|我需要|有没有人|谁会|谁能)/u.test(
      text,
    )
  )
    return true;
  if (text.includes(name) || /(?<![a-z])ta(?![a-z])|这位|这个人|他|她/iu.test(text)) return false;
  return /有没有|谁会|谁能|谁懂|谁擅长|哪位|哪些人|想找|想认识|找人|找个|换个人|^推荐|推荐给我|推荐一|推荐几|推荐个|^找(?:会|能|懂)/u.test(
    text,
  );
}

export async function askAboutCard(
  event: string,
  person: DiscoveryPerson,
  question: string,
  signal: AbortSignal,
) {
  const path =
    "/match/events/" + event + "/recommendations/" + person.recommendation_id + "/question";
  const body = { ids: [person.id], question };
  const limit = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
  const result = await api<unknown>(path, "POST", body, limit);
  const answer = MatchAnswer.strict().safeParse(result);
  if (!answer.success || !answer.data.answer.trim()) throw changed();
  const { grounded, answer: text } = answer.data;
  // 云朵每次只核对一个人。将模型开头的匿名编号还原为代称，保留引用原文。
  return {
    grounded,
    answer: grounded ? text.replace(/^第1位(?=在|做|能|曾|有|擅长|负责|可以)/u, "TA ") : text,
  };
}
