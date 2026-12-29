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
    return {
      delay: panel.state === "guest" ? 15_000 : 1_500,
      image: panel.items.some((item) => "ticket" in item),
    };
  }
  return {
    load,
    lock,
    active: (view: LivePanel) => view === current && !view.signal.aborted,
    dispose: () => scope.abort(),
  };
}

// 读取和图片失败共用一次补查。读到凭据不代表图片已加载，持续坏图不能触发循环。
function recovery() {
  let pending = false;
  let imageRetried = false;
  let error: string | undefined;
  function failed(cause: unknown, image = false) {
    const code = cause instanceof ApiFailure ? cause.code : undefined;
    const changed = code === "not_found" || code === "conflict";
    if (!pending && (image ? !imageRetried : changed || code === "network")) {
      pending = true;
      if (image) imageRetried = true;
      return code === "network" ? 5000 : 500;
    }
    error = errorText(cause);
  }
  function accepted(hasImage: boolean) {
    pending = false;
    if (!hasImage) imageRetried = false;
  }
  return {
    failed,
    accepted,
    error: () => error,
    reset() {
      error = undefined;
      accepted(false);
    },
  };
}

function requests() {
  let timer: number | undefined;
  let request: AbortController | undefined;
  function cancel() {
    request?.abort();
    window.clearTimeout(timer);
  }
  return {
    cancel,
    start() {
      cancel();
      request = new AbortController();
      return request.signal;
    },
    later(check: () => Promise<void>, delay: number) {
      timer = window.setTimeout(check, delay);
    },
  };
}

function schedule(controls: ReturnType<typeof readControls>) {
  const queue = requests();
  const retry = recovery();
  let stopped = false;
  function fail(error: unknown, image = false) {
    queue.cancel();
    const delay = retry.failed(error, image);
    controls.lock(retry.error(), true);
    if (delay) queue.later(check, delay);
  }
  async function check() {
    if (stopped || retry.error() || document.hidden || !navigator.onLine) return;
    const signal = queue.start();
    try {
      const { delay, image } = await controls.load(signal);
      if (signal.aborted) return;
      retry.accepted(image);
      queue.later(check, delay);
    } catch (error) {
      if (!signal.aborted) fail(error);
    }
  }
  return {
    check,
    reset: retry.reset,
    imageFailed(view: LivePanel) {
      if (!stopped && controls.active(view))
        fail(new Error("二维码暂时无法查看，请重新核对授权。"), true);
    },
    hide(error?: string, reset?: boolean) {
      queue.cancel();
      controls.lock(error ?? retry.error(), reset);
    },
    stop() {
      stopped = true;
      queue.cancel();
      controls.dispose();
    },
  };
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
    retry() {
      poll.reset();
      resume();
    },
    imageFailed: poll.imageFailed,
    conceal: poll.hide,
    stop() {
      events.abort();
      poll.stop();
    },
  };
}
