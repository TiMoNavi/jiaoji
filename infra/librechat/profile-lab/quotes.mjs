// 核对 quote 是不是本人在对话里真说过的话。
// 实验台只有一个试跑账号、同一时间只跑一场，所以取最近一条用户消息所在的那场对话。
// 正式实现里由 API 服务按当前会话的对话记录核对（模型看到的是去掉联系方式后的文本，核对也用同一份）。
import { MongoClient } from "mongodb";

let client;
async function userTexts() {
  if (!process.env.MONGO_URI) return null;
  client ??= new MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 });
  const messages = client.db().collection("messages");
  const latest = await messages
    .find({ isCreatedByUser: true })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
  if (!latest) return [];
  const all = await messages
    .find(
      { conversationId: latest.conversationId, isCreatedByUser: true },
      { projection: { text: 1 } },
    )
    .toArray();
  return all.map((m) => m.text ?? "");
}

/** 本人最近一次发消息的时间；拿不到时返回 null */
export async function latestUserMessageAt() {
  try {
    if (!process.env.MONGO_URI) return null;
    client ??= new MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 });
    const latest = await client
      .db()
      .collection("messages")
      .find({ isCreatedByUser: true })
      .sort({ createdAt: -1 })
      .limit(1)
      .next();
    return latest ? new Date(latest.createdAt) : null;
  } catch {
    return null;
  }
}

// 只比文字本身：去掉空白和标点，全角半角统一
const normalize = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");

/** 找不到对话记录时（没配 MONGO_URI）不拦，返回 true */
export async function quoteIsVerbatim(quote) {
  try {
    const texts = await userTexts();
    if (texts === null) return true;
    const q = normalize(quote);
    return q.length > 0 && texts.some((t) => normalize(t).includes(q));
  } catch {
    return true;
  }
}
