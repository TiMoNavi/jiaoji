"use client";

/*
 * 语音输入：用浏览器自带的语音识别（中文）。
 * 有些浏览器没有这个能力或连不上识别服务，这时放一段示例文字，让流程还能走通，并告诉用户。
 */

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  abort: () => void;
};

const SAMPLE = "上个月我做了一个帮室友分摊账单的小工具，现在宿舍里几个人都在用";

function createSample(onText: (text: string) => void, onUnavailable: (reason: string) => void) {
  let timer = 0;
  const sample = (reason: string) => {
    onUnavailable(reason);
    let length = 0;
    timer = window.setInterval(() => {
      length += 2;
      onText(SAMPLE.slice(0, length));
      if (length >= SAMPLE.length) window.clearInterval(timer);
    }, 140);
  };
  return {
    sample,
    active: () => Boolean(timer),
    stop: () => window.clearInterval(timer),
  };
}

function browserRecognition() {
  const scope = window as unknown as {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

export function startDictation(
  onText: (text: string) => void,
  onUnavailable: (reason: string) => void,
): () => void {
  const { sample, active, stop } = createSample(onText, onUnavailable);
  const Engine = browserRecognition();
  if (!Engine) {
    sample("这个浏览器不支持语音识别，下面是示例文字");
    return stop;
  }

  const engine = new Engine();
  engine.lang = "zh-CN";
  engine.interimResults = true;
  engine.continuous = true;
  engine.onresult = (event) => onText(Array.from(event.results, (r) => r[0].transcript).join(""));
  engine.onerror = (event) => {
    if (event.error === "aborted" || event.error === "no-speech" || active()) return;
    sample(
      event.error === "not-allowed"
        ? "没有拿到麦克风权限，下面是示例文字"
        : "语音识别暂时连不上，下面是示例文字",
    );
  };
  try {
    engine.start();
  } catch {
    sample("语音识别启动不了，下面是示例文字");
  }

  return () => {
    engine.onresult = null;
    engine.onerror = null;
    engine.abort();
    stop();
  };
}
