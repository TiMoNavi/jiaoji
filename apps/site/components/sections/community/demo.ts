import { useEffect, useRef, useState, type FormEvent } from "react";
import { useInView } from "motion/react";
import { useMotionPreference } from "@jiaoji/web-kit/components/motion-preference";
import { people } from "@jiaoji/web-kit/lib/people";

// Signalry features.tsx supplies the section scale, 64/36 split and card theme.
// Soho chats-view/chat-content supply the list → thread → composer structure.
// Everything here is a local, fictional demonstration, with no API calls.
export type DemoMessage = {
  id: string;
  name: string;
  text: string;
  role?: string;
  own?: boolean;
};
type Room = {
  id: string;
  title: string;
  topic: string;
  members: string;
  messages: DemoMessage[];
};

function member(memberNumber: number) {
  const { name, role } = people[memberNumber - 1];
  return { name, role };
}

export const rooms: Room[] = [
  {
    id: "city",
    title: "城市漫游计划",
    topic: "让每一次散步，都有新发现",
    members: "4 位伙伴 · 演示样例",
    messages: [
      { id: "c1", ...member(2), text: "想做一个帮人发现城市小店的地图，周末一起试试？" },
      { id: "c2", ...member(1), text: "我来做地图界面！正好一直想做个有意思的小产品。" },
      { id: "c3", ...member(3), text: "那我负责交互。先让用户选一个心情，再生成散步路线。" },
      { id: "c4", ...member(2), text: "先画一条路线试试？我来整理沿途的小店。" },
      { id: "c5", ...member(4), text: "我住老街附近，明早可以去实地走一遍。" },
      { id: "c6", ...member(1), text: "就这么定了。今晚先把第一个版本跑起来 🙌" },
    ],
  },
  {
    id: "garden",
    title: "开源小花园",
    topic: "给第一次开源，多一点陪伴",
    members: "3 位伙伴 · 演示样例",
    messages: [
      { id: "g1", ...member(4), text: "想做一个帮新手找到第一个开源 issue 的小工具。" },
      { id: "g2", ...member(2), text: "我第一次提 PR 的时候也很迷茫。可以从熟悉的技术栈开始选。" },
      { id: "g3", ...member(5), text: "我可以做个交互式的新手引导，让第一步更有意思。" },
      { id: "g4", ...member(4), text: "那我先选几个项目，看看哪些有适合新手的任务。" },
      { id: "g5", ...member(2), text: "清单做好以后我来试用，顺便补一份贡献指南。" },
    ],
  },
];

function useChatElements() {
  const stage = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const followBottom = useRef(true);
  const chatHeading = useRef<HTMLHeadingElement>(null);
  const nextMessageId = useRef(0);
  const inView = useInView(stage, { amount: 0.2 });
  const { reduced: reducedMotion, paused: globalPaused } = useMotionPreference();
  return {
    stage,
    viewport,
    followBottom,
    chatHeading,
    nextMessageId,
    inView,
    reducedMotion,
    globalPaused,
  };
}

function useRoomMessages() {
  const [roomId, setRoomId] = useState("city");
  const [counts, setCounts] = useState<Record<string, number>>({ city: 2, garden: 2 });
  const [localMessages, setLocalMessages] = useState<Record<string, DemoMessage[]>>({
    city: [],
    garden: [],
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({ city: "", garden: "" });
  const [showList, setShowList] = useState(false);
  const [paused, setPaused] = useState(false);
  return {
    roomId,
    setRoomId,
    counts,
    setCounts,
    localMessages,
    setLocalMessages,
    drafts,
    setDrafts,
    showList,
    setShowList,
    paused,
    setPaused,
  };
}

function useCommunityState() {
  const elements = useChatElements();
  const roomMessages = useRoomMessages();
  const { reducedMotion, globalPaused } = elements;
  const { roomId, counts, localMessages, paused } = roomMessages;
  const [joined, setJoined] = useState(false);
  const [notice, setNotice] = useState("");
  const room = rooms.find((item) => item.id === roomId)!;
  const visibleCount = reducedMotion ? room.messages.length : counts[roomId];
  const messages = [...room.messages.slice(0, visibleCount), ...localMessages[roomId]];
  const motionPaused = paused || globalPaused || !!reducedMotion;
  const playing = !motionPaused && visibleCount < room.messages.length;
  const nextMessage = room.messages[visibleCount];
  return {
    ...elements,
    ...roomMessages,
    joined,
    setJoined,
    notice,
    setNotice,
    room,
    messages,
    motionPaused,
    playing,
    nextMessage,
  };
}

type CommunityState = ReturnType<typeof useCommunityState>;

function useChatPlayback(state: CommunityState) {
  const { room, roomId, inView, playing, messages, viewport, followBottom, setCounts } = state;
  useEffect(() => {
    if (!inView || !playing) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.documentElement.dataset.motion === "paused") return;
      setCounts((current) => ({
        ...current,
        [roomId]: Math.min(current[roomId] + 1, room.messages.length),
      }));
    }, 3300);
    return () => window.clearInterval(timer);
  }, [inView, playing, roomId, room.messages.length]);

  useEffect(() => {
    const container = viewport.current;
    if (container && followBottom.current)
      container.scrollTo({ top: container.scrollHeight, behavior: "instant" });
  }, [roomId, messages.length]);
}

function roomControls(state: CommunityState) {
  const {
    roomId,
    stage,
    chatHeading,
    followBottom,
    setRoomId,
    setShowList,
    setNotice,
    setCounts,
    setPaused,
    setLocalMessages,
  } = state;
  function selectRoom(id: string) {
    followBottom.current = true;
    setRoomId(id);
    setShowList(false);
    setNotice("");
    if (window.matchMedia("(max-width: 767px)").matches) {
      window.requestAnimationFrame(() => chatHeading.current?.focus());
    }
  }

  function openList() {
    setShowList(true);
    window.requestAnimationFrame(() => {
      stage.current?.querySelector<HTMLButtonElement>(`[data-room-id="${roomId}"]`)?.focus();
    });
  }
  function replayRoom() {
    setCounts((current) => ({ ...current, [roomId]: 2 }));
    setPaused(false);
    setLocalMessages((current) => ({ ...current, [roomId]: [] }));
    setNotice("已重置当前演示对话。");
  }
  return { selectRoom, openList, replayRoom };
}

function messageControls(state: CommunityState) {
  const {
    roomId,
    room,
    nextMessageId,
    followBottom,
    drafts,
    setDrafts,
    setCounts,
    setNotice,
    setLocalMessages,
  } = state;
  function appendMessage(message: Omit<DemoMessage, "id">) {
    nextMessageId.current += 1;
    const id = `local-${nextMessageId.current}`;
    followBottom.current = true;
    setLocalMessages((current) => ({
      ...current,
      [roomId]: [...current[roomId], { ...message, id }],
    }));
  }

  function send(event: FormEvent) {
    event.preventDefault();
    const text = drafts[roomId].trim();
    if (!text) return;
    setCounts((current) => ({ ...current, [roomId]: room.messages.length }));
    appendMessage({ name: "你", text, own: true });
    setDrafts((current) => ({ ...current, [roomId]: "" }));
    setNotice("消息已显示在本地演示中，未发送到服务器。");
  }

  return { send };
}

export function useCommunityDemo() {
  const state = useCommunityState();
  useChatPlayback(state);
  return { ...state, ...roomControls(state), ...messageControls(state) };
}

export type CommunityDemo = ReturnType<typeof useCommunityDemo>;
export type DemoProps = { demo: CommunityDemo };
