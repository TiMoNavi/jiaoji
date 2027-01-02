import { api, ApiFailure } from "@jiaoji/api-client";
import { Uuid } from "@jiaoji/schema";
import { LOGOUT_SIGNAL, matchesPageAccount } from "@jiaoji/web-kit/lib/session";

export class WrongOwner extends Error {
  constructor() {
    super("未能确认当前账号的资料，请重新打开画像。");
  }
}

export function checkOwner(expected: string | undefined, actual: unknown) {
  if (!Uuid.safeParse(expected).success || actual !== expected) throw new WrongOwner();
}

export type AccountState = "ready" | "checking" | "changed" | "failed";
type Notify = (status: AccountState) => void;

function observeAccount(
  pause: () => void,
  resume: () => void,
  discard: () => void,
  blur: () => void,
) {
  function visibility() {
    if (document.hidden) pause();
    else resume();
  }
  function restore(event: PageTransitionEvent) {
    if (event.persisted) visibility();
  }
  function storage(event: StorageEvent) {
    if (event.key === LOGOUT_SIGNAL && event.newValue) discard();
    else if (!event.key || event.key.startsWith("jiaoji-account")) visibility();
  }
  window.addEventListener("storage", storage);
  window.addEventListener("jiaoji-account", visibility);
  window.addEventListener("blur", blur);
  window.addEventListener("focus", resume);
  window.addEventListener("pageshow", restore);
  window.addEventListener("pagehide", pause);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener("jiaoji-account", visibility);
    window.removeEventListener("blur", blur);
    window.removeEventListener("focus", resume);
    window.removeEventListener("pageshow", restore);
    window.removeEventListener("pagehide", pause);
    document.removeEventListener("visibilitychange", visibility);
  };
}

export class PreviewAccount {
  private lifetime = new AbortController();
  private writes = new AbortController();
  private checking?: AbortController;
  private closed = false;

  constructor(
    readonly id: string,
    private readonly notify: Notify,
  ) {}

  get signal() {
    return this.lifetime.signal;
  }

  watch() {
    if (this.closed) return;
    if (this.signal.aborted) {
      this.lifetime = new AbortController();
      this.writes = new AbortController();
    }
    const off = observeAccount(
      this.pause,
      this.resume,
      () => this.discard("changed"),
      () => {
        if (this.checking) this.pause();
      },
    );
    if (document.hidden) this.pause();
    else if (!matchesPageAccount(this.id) || !Uuid.safeParse(this.id).success)
      this.discard("changed");
    return () => {
      off();
      this.checking?.abort();
      this.checking = undefined;
      this.lifetime.abort();
      this.writes.abort();
    };
  }

  discard(status: "changed" | "failed") {
    if (this.closed || this.signal.aborted) return;
    this.closed = true;
    this.checking?.abort();
    this.lifetime.abort();
    this.writes.abort();
    this.notify(status);
  }

  private pause = () => {
    if (this.signal.aborted) return;
    this.checking?.abort();
    this.checking = undefined;
    this.writes.abort();
    this.notify("checking");
  };

  private resume = () => {
    if (document.hidden || this.checking || this.signal.aborted) return;
    this.pause();
    const check = (this.checking = new AbortController());
    void this.verify(check.signal).then(
      () => {
        if (check.signal.aborted || this.signal.aborted) return;
        this.checking = undefined;
        this.writes = new AbortController();
        this.notify("ready");
      },
      () => {
        if (!check.signal.aborted) this.discard("failed");
      },
    );
  };

  async verify(signal: AbortSignal) {
    const limit = AbortSignal.any([signal, this.signal, AbortSignal.timeout(15_000)]);
    limit.throwIfAborted();
    try {
      const current = await api<{ id: string }>("/account/me", "GET", undefined, limit);
      limit.throwIfAborted();
      checkOwner(this.id, current?.id);
      if (!matchesPageAccount(this.id)) throw new WrongOwner();
    } catch (error) {
      if (!signal.aborted && !this.signal.aborted) {
        const changed =
          error instanceof WrongOwner ||
          (error instanceof ApiFailure && error.code === "unauthorized");
        this.discard(changed ? "changed" : "failed");
      }
      throw error;
    }
  }

  // 失焦后仍可保留已选项。核对中、回到前台前或换号后都不能继续尚未提交的动作。
  async write<T>(signal: AbortSignal, submit: (current: AbortSignal) => Promise<T>) {
    const active = AbortSignal.any([this.signal, this.writes.signal, signal]);
    if (document.hidden || active.aborted) throw new WrongOwner();
    try {
      await this.verify(active);
      active.throwIfAborted();
      const result = await submit(active);
      active.throwIfAborted();
      await this.verify(active);
      active.throwIfAborted();
      return result;
    } catch (error) {
      if (!active.aborted && error instanceof WrongOwner) this.discard("changed");
      if (
        !active.aborted &&
        error instanceof ApiFailure &&
        ["conflict", "unauthorized"].includes(error.code)
      )
        await this.verify(active);
      if (active.aborted) throw new WrongOwner();
      throw error;
    }
  }
}
