// 这份代码是隔离页唯一的脚本。窗口程序在独立线程中运行，不能接触消息端口或页面。
const object = (v) =>
  v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;
const subset = (v, keys) => object(v) && Object.keys(v).every((key) => keys.includes(key));
const text = (v, limit) => typeof v === "string" && v.length <= limit;
const line = (v, limit) => text(v, limit) && !!v.trim();
const ticket = (v) => typeof v === "string" && /^[0-9a-f]{32}$/.test(v);

export function validBoot(event, source, site) {
  const m = event.data;
  return (
    event.source === source &&
    event.origin === site.parent &&
    event.ports.length === 1 &&
    subset(m, ["protocol", "type", "nonce", "version", "digest"]) &&
    m.protocol === 1 &&
    m.type === "boot" &&
    ticket(m.nonce) &&
    m.version === Number(site.version) &&
    m.digest === site.digest
  );
}

function permittedPart(data, keys, prefix, permissions) {
  return (
    subset(data, keys) && Object.keys(data).every((k) => permissions.includes(prefix + "." + k))
  );
}

function validSelf(person, permissions) {
  if (!permittedPart(person, ["nickname", "avatar"], "self", permissions)) return false;
  if ("nickname" in person && !line(person.nickname, 80)) return false;
  if (!("avatar" in person)) return true;
  return text(person.avatar, 16384) && /^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(person.avatar);
}

function validRecords(rows, names) {
  const choice = (s) => line(s, 60);
  const answer = (v) => text(v, 500) || (Array.isArray(v) && v.length <= 20 && v.every(choice));
  return (
    Array.isArray(rows) &&
    rows.length <= 20 &&
    rows.every((row) => subset(row, names) && Object.values(row).every(answer))
  );
}

export function validInput(v, site) {
  const permissions = site.permissions.split(",");
  if (!subset(v, ["event", "self", "records", "theme"])) return false;
  if (
    "event" in v &&
    (!permittedPart(v.event, ["title", "time", "phase"], "event", permissions) ||
      !Object.values(v.event).every((s) => line(s, 160)))
  )
    return false;
  if ("self" in v && !validSelf(v.self, permissions)) return false;
  if (
    "records" in v &&
    (!permissions.includes("records.read") ||
      !validRecords(v.records, site.fields.split(",").filter(Boolean)))
  )
    return false;
  if (
    "theme" in v &&
    (!permissions.includes("theme") ||
      !subset(v.theme, ["color", "font", "size"]) ||
      v.theme.color !== "#5430be" ||
      v.theme.font !== "system-ui" ||
      v.theme.size !== 16)
  )
    return false;
  return JSON.stringify(v).length <= 49152;
}

export function parseCard(value) {
  if (!text(value, 4096)) return;
  let card;
  try {
    card = JSON.parse(value);
  } catch {
    return;
  }
  if (
    subset(card, ["title", "text", "button"]) &&
    line(card.title, 60) &&
    line(card.text, 500) &&
    (!("button" in card) || line(card.button, 24))
  )
    return card;
}

// 通过 Blob 继承隔离页的 CSP，不给脚本网络、跨窗口通信、持久化和继续开线程的接口。
function isolated(render) {
  const send = self.postMessage.bind(self);
  const encode = JSON.stringify;
  const deny = [
    "Worker",
    "SharedWorker",
    "BroadcastChannel",
    "WebSocket",
    "EventSource",
    "WebTransport",
    "RTCPeerConnection",
    "XMLHttpRequest",
    "fetch",
    "importScripts",
    "postMessage",
    "indexedDB",
    "caches",
    "navigator",
    "console",
  ];
  for (const key of deny) Object.defineProperty(self, key, { value: undefined });
  self.onmessage = ({ data }) => {
    try {
      const json = encode(render(data.input, data.step));
      send(typeof json === "string" && json.length <= 4096 ? json : "");
    } catch {
      send("");
    }
  };
}

function workerUrl(code) {
  const bytes = Uint8Array.from(atob(code), (c) => c.charCodeAt(0));
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const parts = [
    '"use strict";(',
    isolated.toString(),
    ")(function(input, step){\n",
    source,
    "\n});",
  ];
  return URL.createObjectURL(new Blob(parts, { type: "text/javascript" }));
}

function execute(program, input, step, deliver, fail) {
  const url = workerUrl(program);
  let worker;
  try {
    worker = new Worker(url);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  const timer = setTimeout(fail, 1200);
  const stop = () => {
    clearTimeout(timer);
    worker.terminate();
    URL.revokeObjectURL(url);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    fail();
  };
  worker.onmessageerror = fail;
  worker.onmessage = (event) => {
    stop();
    const card = event.currentTarget === worker && !event.ports.length && parseCard(event.data);
    if (!card) return fail();
    deliver(card);
  };
  worker.postMessage({ input, step });
  return stop;
}

function render(card, next) {
  document.querySelector("h2").textContent = card.title;
  document.querySelector("p").textContent = card.text;
  const button = document.querySelector("button");
  button.hidden = !card.button;
  button.textContent = card.button ?? "";
  button.disabled = false;
  button.onclick = () => {
    button.disabled = true;
    next();
  };
}

function play(input, site, notify) {
  let stop;
  let closed = false;
  const close = () => {
    closed = true;
    stop?.();
    document.querySelector("main").textContent = "暂时用不了，请稍后重试。";
  };
  const fail = () => {
    if (!closed) notify("error");
    close();
  };
  function draw(step) {
    if (closed) return;
    const update = (card) => {
      if (closed) return;
      render(card, () => draw(step + 1));
      if (step === 0) notify("rendered");
    };
    try {
      stop = execute(site.program, input, step, update, fail);
    } catch {
      fail();
    }
  }
  if (input.theme) document.body.dataset.theme = "true";
  draw(0);
  return close;
}

function listen() {
  const site = document.body.dataset;
  function bind(event) {
    if (window === window.parent || !validBoot(event, window.parent, site)) return;
    window.removeEventListener("message", bind);
    const [port] = event.ports;
    const { nonce } = event.data;
    const notify = (type) => port.postMessage({ protocol: 1, type, nonce });
    let close;
    const fail = () => {
      close?.();
      notify("error");
      port.close();
    };
    port.onmessageerror = fail;
    port.onmessage = ({ data, ports }) => {
      if (
        close ||
        ports.length ||
        !subset(data, ["type", "protocol", "nonce", "input"]) ||
        data.type !== "start" ||
        data.nonce !== nonce ||
        data.protocol !== 1
      )
        return fail();
      try {
        if (!validInput(data.input, site)) return fail();
        close = play(data.input, site, notify);
      } catch {
        fail();
      }
    };
    window.addEventListener("pagehide", fail, { once: true });
    notify("ready");
  }
  window.addEventListener("message", bind);
}
if (typeof window !== "undefined") listen();
