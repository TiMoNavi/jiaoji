import type { Opened } from "./access";

type Local = Pick<Location, "hostname" | "protocol" | "port">;
type Address = Pick<Opened, "approval"> & { kind: string };
type Target = Address & { read: () => Promise<Opened["input"]> };
type Status = "ready" | "rendered" | "error";
type Notify = () => void;

export function windowUrl({ hostname, protocol, port }: Local, target: Address) {
  if (
    protocol !== "http:" ||
    !port ||
    port === "4873" ||
    !["127.0.0.1", "localhost"].includes(hostname)
  )
    throw new Error("仅支持本机运行");
  const host = hostname === "127.0.0.1" ? "localhost" : "127.0.0.1";
  const { version, digest } = target.approval;
  if (
    !/^[a-z][a-z0-9_]*$/.test(target.kind) ||
    !Number.isSafeInteger(version) ||
    version <= 0 ||
    !/^[a-f0-9]{64}$/.test(digest)
  )
    throw new Error("请核对窗口版本");
  return `http://${host}:4873/window/${target.kind}/${version}/${digest}`;
}

export function signalType(value: unknown, nonce: string): Status {
  if (
    !value ||
    typeof value !== "object" ||
    Object.keys(value).length !== 3 ||
    !("protocol" in value && "type" in value && "nonce" in value) ||
    value.protocol !== 1 ||
    value.nonce !== nonce
  )
    return "error";
  return value.type === "ready" || value.type === "rendered" ? value.type : "error";
}

function challenge() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

function bind(frame: HTMLIFrameElement, target: Target, done: () => void, fail: () => void) {
  const peer = frame.contentWindow;
  if (!peer) throw new Error("窗口已关闭");
  const { port1, port2 } = new MessageChannel();
  const nonce = challenge();
  let expected: Status | "reading" | "closed" = "ready";
  const live = () => !document.hidden && frame.isConnected && frame.contentWindow === peer;
  async function start() {
    expected = "reading";
    const input = await target.read();
    if (expected !== "reading" || !live()) return fail();
    expected = "rendered";
    port1.postMessage({ protocol: 1, type: "start", nonce, input });
  }
  port1.onmessageerror = fail;
  port1.onmessage = ({ data, ports }) => {
    const type = signalType(data, nonce);
    if (!live() || ports.length || type === "error" || type !== expected) return fail();
    if (type === "ready") {
      void start().catch(fail);
    } else {
      expected = "error";
      done();
    }
  };
  // 沙箱没有同源能力，只向拿到的那一个窗口移交空信道。个人资料等握手确认后才走端口。
  const { version, digest } = target.approval;
  peer.postMessage({ protocol: 1, type: "boot", nonce, version, digest }, "*", [port2]);
  return () => {
    expected = "closed";
    port1.close();
  };
}

function isolatedFrame(src: string) {
  const frame = document.createElement("iframe");
  frame.title = "外部小窗口";
  frame.sandbox.add("allow-scripts");
  frame.referrerPolicy = "no-referrer";
  frame.setAttribute("credentialless", "");
  frame.allow =
    "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'";
  frame.src = src;
  return frame;
}

export function mountWindow(host: HTMLElement, target: Target, ready: Notify, failure: Notify) {
  const frame = isolatedFrame(windowUrl(window.location, target));
  let unbind: (() => void) | undefined;
  let closed = false;
  const stop = () => {
    closed = true;
    clearTimeout(deadline);
    frame.onload = frame.onerror = null;
    unbind?.();
    frame.remove();
  };
  const fail = () => {
    if (closed) return;
    stop();
    failure();
  };
  let deadline = setTimeout(fail, 5000);
  const read = () => {
    clearTimeout(deadline);
    deadline = setTimeout(fail, 13000);
    return target.read();
  };
  const done = () => {
    clearTimeout(deadline);
    if (!closed) ready();
  };
  frame.onload = () => {
    if (closed || unbind) return fail();
    try {
      unbind = bind(frame, { ...target, read }, done, fail);
    } catch {
      fail();
    }
  };
  frame.onerror = fail;
  host.append(frame);
  return stop;
}
