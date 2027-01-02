type Review<T> = {
  read: (signal: AbortSignal) => Promise<T>;
  accept: (result: T) => boolean;
  fail: (error: unknown) => void;
  conceal: () => void;
  initialDelay?: number;
  once?: boolean;
};

export function inViewport(element: Element) {
  const rect = element.getBoundingClientRect();
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.right > 0 &&
    rect.left < window.innerWidth &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight
  );
}

function onVisibility(restore: () => void, hide: () => void) {
  const change = () => (document.hidden ? hide() : restore());
  const back = (event: PageTransitionEvent) => {
    if (event.persisted) change();
  };
  document.addEventListener("visibilitychange", change);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", back);
  return () => {
    document.removeEventListener("visibilitychange", change);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", back);
  };
}

// 等本次读取完成后再计时。后台或换页即取消，晚到的成功和错误都不再影响新页面。
export function reviewVisible<T>(review: Review<T>) {
  let timer: number | undefined;
  let current: AbortController | undefined;
  let suspended = false;
  function cancel() {
    current?.abort();
    current = undefined;
    window.clearTimeout(timer);
  }
  function hide() {
    suspended = true;
    cancel();
    review.conceal();
  }
  async function check() {
    if (!review.once && document.hidden) return hide();
    suspended = false;
    const request = (current = new AbortController());
    try {
      const fresh = await review.read(request.signal);
      if (!request.signal.aborted && review.accept(fresh) && !review.once)
        timer = window.setTimeout(check, 30_000);
    } catch (error) {
      if (!request.signal.aborted) review.fail(error);
    }
  }
  const stop = review.once
    ? undefined
    : onVisibility(() => {
        if (suspended) void check();
      }, hide);
  if (review.initialDelay && !document.hidden)
    timer = window.setTimeout(check, review.initialDelay);
  else void check();
  return () => {
    stop?.();
    cancel();
  };
}
