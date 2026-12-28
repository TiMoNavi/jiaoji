import type { AmberCloud } from "../types";
import {
  bodyOf,
  factData,
  sectionsOf,
  titleOf,
  type AdapterState,
  type AmberOptions,
} from "./shared";

function fitsCloud(words: string[], options: AmberOptions) {
  return (
    words.length >= options.cloudMin &&
    words.length <= options.cloudMax &&
    words.every((w) => [...w].length <= options.cloudWordMax)
  );
}

function addKeywords({ model, options }: AdapterState, clouds: AmberCloud[]) {
  for (const [type, id, label, icon] of [
    ["strengths", "strengths", "能力关键词", "strengths"],
    ["traits", "traits", "个人特点关键词", "heart"],
  ] as const) {
    const section = sectionsOf(model, type)[0];
    if (!section) continue;
    clouds.push({
      id,
      title: titleOf(section, type, options).title,
      label,
      icon,
      words: section.facts.map((fact) => ({
        text: factData<{ word: string }>(fact).word,
        note: factData<{ note?: string }>(fact).note,
      })),
    });
  }
}

function addSeeking({ model, options, lists }: AdapterState, clouds: AmberCloud[]) {
  const seeking = sectionsOf(model, "seeking")[0];
  if (seeking) {
    const titles = seeking.facts.map((fact) => factData<{ title: string }>(fact).title);
    const title = titleOf(seeking, "seeking", options);
    if (fitsCloud(titles, options)) {
      clouds.push({
        id: "seeking",
        title: title.title,
        label: "本场想认识的人",
        icon: "handshake",
        words: seeking.facts.map((fact) => ({
          text: factData<{ title: string }>(fact).title,
          note:
            factData<{ detail?: string }>(fact).detail ??
            bodyOf(fact, factData<{ title: string }>(fact).title),
        })),
      });
    } else {
      lists.push({
        id: "seeking",
        ...title,
        icon: "handshake",
        items: seeking.facts.map((fact) => {
          const item = factData<{ title: string; detail?: string }>(fact);
          return { title: item.title, description: item.detail ?? bodyOf(fact, item.title) };
        }),
      });
    }
  }
}

function addEventNeeds({ lists, context }: AdapterState) {
  const texts = new Set(context.eventNeeds?.map((text) => text.trim()).filter(Boolean));
  if (!texts.size) return;
  lists.push({
    id: "event-needs",
    title: "这场想找",
    icon: "coffee",
    items: [...texts].map((title) => ({ title })),
  });
}

function addPurpose({ model, options, lists }: AdapterState) {
  // 这次来（D22）：一句话 + 想聊的话题；想找什么样的人属于找人模块，不写在页面上
  const purpose = sectionsOf(model, "purpose")[0];
  if (purpose) {
    lists.push({
      id: "purpose",
      ...titleOf(purpose, "purpose", options),
      icon: "handshake",
      items: purpose.facts.map((fact) => {
        const item = factData<{ statement: string; topics?: string[] }>(fact);
        return {
          title: item.statement,
          description: item.topics?.length ? item.topics.join("、") : undefined,
        };
      }),
    });
  }
}

function addQuestions({ model, options, lists }: AdapterState, clouds: AmberCloud[]) {
  const ask = sectionsOf(model, "ask_me")[0];
  if (ask) {
    const items = ask.facts.map((fact) =>
      factData<{ question: string; hint?: string; topic?: string }>(fact),
    );
    const title = titleOf(ask, "ask_me", options);
    if (
      items.every((i) => i.topic) &&
      fitsCloud(
        items.map((i) => i.topic!),
        options,
      )
    ) {
      clouds.push({
        id: "ask-me",
        title: title.title,
        label: "聊天话题",
        icon: "coffee",
        words: items.map((i) => ({ text: i.topic!, note: i.question })),
      });
    } else {
      lists.push({
        id: "ask-me",
        ...title,
        icon: "coffee",
        items: items.map((i) => ({ title: i.question, description: i.hint })),
      });
    }
  }
}

/* 词块与词块式的列表：strengths / traits / seeking / ask_me */
export function addTopics(state: AdapterState) {
  const clouds: AmberCloud[] = [];
  addKeywords(state, clouds);
  if (state.context.eventNeeds) addEventNeeds(state);
  else addSeeking(state, clouds);
  addPurpose(state);
  addQuestions(state, clouds);
  if (clouds.length) state.data.clouds = clouds;
}
