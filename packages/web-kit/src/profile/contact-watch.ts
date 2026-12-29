import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { ProfileContactSection } from "@jiaoji/schema";
import { maskedItems } from "./contact-access";
import { contactChangeSignal } from "./contact-events";

export type LivePanel = {
  panel: ProfileContactSection;
  signal: AbortSignal;
};
export type ContactSnapshot = {
  current?: LivePanel;
  masked: ReturnType<typeof maskedItems>;
  error?: string;
};

type Review = {
  read: (signal: AbortSignal) => Promise<ProfileContactSection>;
  update: (state: ContactSnapshot) => void;
};

// 同一张图的短期凭据也会轮换。照常使用新地址，只在授权或文字有变化时中断操作。
function permissions(panel: ProfileContactSection) {
  return JSON.stringify(panel, (key, value) => (key === "ticket" ? true : value));
}

function readControls({ read, update }: Review) {
  let current: LivePanel | undefined;
  let viewer: string | null | undefined;
  let scope = new AbortController();
  let masked: ContactSnapshot["masked"] = [];
  function lock(error?: string, reset = false) {
    scope.abort();
    current = undefined;
    if (reset) masked = [];
    update({ masked, error });
  }
  async function load(signal: AbortSignal) {
    const panel = await read(signal);
    signal.throwIfAborted();
    if (viewer !== undefined && viewer !== (panel.viewer_id ?? null)) {
      masked = [];
      throw new ApiFailure("unauthorized", "登录账号已变化，请重新打开主页。");
    }
    viewer = panel.viewer_id ?? null;
    if (!current || JSON.stringify(current.panel) !== JSON.stringify(panel)) {
      if (!current || permissions(current.panel) !== permissions(panel)) {
        scope.abort();
        scope = new AbortController();
      }
      current = { panel, signal: scope.signal };
      masked = maskedItems(panel);
      update({ current, masked: [] });
    }
    return panel.state === "guest" ? 15_000 : 1_500;
  }
  return { load, lock, dispose: () => scope.abort() };
}

function schedule(controls: ReturnType<typeof readControls>) {
  let timer: number | undefined;
  let request: AbortController | undefined;
  let stopped = false;
  function cancel() {
    request?.abort();
    window.clearTimeout(timer);
  }
  async function check() {
    cancel();
    if (stopped || document.hidden || !navigator.onLine) return;
    const running = (request = new AbortController());
    try {
      const delay = await controls.load(running.signal);
      if (!running.signal.aborted) timer = window.setTimeout(check, delay);
    } catch (error) {
      if (running.signal.aborted) return;
      controls.lock(errorText(error), error instanceof ApiFailure && error.code !== "network");
      if (error instanceof ApiFailure && error.code === "network")
        timer = window.setTimeout(check, 5_000);
    }
  }
  function hide(error?: string, reset?: boolean) {
    cancel();
    controls.lock(error, reset);
  }
  function stop() {
    stopped = true;
    cancel();
    controls.dispose();
  }
  return { check, hide, stop };
}

function permissionEvents(
  poll: ReturnType<typeof schedule>,
  resume: () => void,
  options: AddEventListenerOptions,
) {
  const account = () => poll.hide("登录账号已变化，请重新打开主页。", true);
  window.addEventListener("jiaoji-account", account, options);
  window.addEventListener(
    "storage",
    (event) => {
      if (!event.key || event.key.startsWith("jiaoji-account")) return account();
      if (event.key !== contactChangeSignal) return;
      poll.hide();
      resume();
    },
    options,
  );
}

function visibility(poll: ReturnType<typeof schedule>, options: AddEventListenerOptions) {
  let blurred = false;
  const resume = () => {
    if (!blurred && !document.hidden && navigator.onLine) void poll.check();
  };
  const blur = () => {
    blurred = true;
    poll.hide();
  };
  const focus = () => {
    blurred = false;
    resume();
  };
  const offline = () => poll.hide("网络已断开，连接后会重新核对。");
  window.addEventListener("blur", blur, options);
  window.addEventListener("focus", focus, options);
  window.addEventListener("pagehide", blur, options);
  window.addEventListener("pageshow", focus, options);
  window.addEventListener("offline", offline, options);
  window.addEventListener("online", resume, options);
  permissionEvents(poll, resume, options);
  document.addEventListener(
    "visibilitychange",
    () => (document.hidden ? blur() : focus()),
    options,
  );
  if (navigator.onLine) resume();
  else offline();
  return resume;
}

/** 后台页、断线和切换账号立即移除明文、临时地址和弹层，恢复时先按当前身份重读。 */
export function watchContacts(review: Review) {
  const poll = schedule(readControls(review));
  const events = new AbortController();
  const resume = visibility(poll, { signal: events.signal });
  return {
    retry: resume,
    conceal: poll.hide,
    stop() {
      events.abort();
      poll.stop();
    },
  };
}
