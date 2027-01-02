"use strict";

{
  // 页面只在内存里保留虚构选择。刷新、重走都不依赖 cookie 或后端。
  const stories = {};
  const phases = ["活动前", "到场", "进行中", "收尾", "活动后"];
  const state = { answers: {} };

  function stepView(phase, role, title, action, result, content, extra = {}) {
    return { phase, role, title, action, result, content, ...extra };
  }

  function resolve(value) {
    return typeof value === "function" ? value() : value;
  }

  function escapeValue(value) {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return String(value).replace(/[&<>"']/g, (symbol) => entities[symbol]);
  }

  function storeFor(key) {
    return key.startsWith("cv") ? state.person.draft : state.answers;
  }

  function value(key, initial = "") {
    return storeFor(key)[key] ?? initial;
  }

  function shown(key, initial) {
    return escapeValue(value(key, initial));
  }

  function row(title, body, detail = "") {
    return `<div class="box"><strong>${title}</strong><p>${body}</p>
      ${detail ? `<small>${detail}</small>` : ""}</div>`;
  }

  function note(text) {
    return `<div class="info">${text}</div>`;
  }

  function lead(text) {
    return `<p>${text}</p>`;
  }

  function pair(...elements) {
    return `<div class="pair">${elements.join("")}</div>`;
  }

  function metric(label, amount) {
    return `<div class="metric">${label}<b>${amount}</b></div>`;
  }

  function details(title, body) {
    return `<details><summary>${title}</summary>${body}</details>`;
  }

  function retry(reason, next) {
    return details("试试其他情况 · " + reason, note(next));
  }

  function field(key, label, initial, options = {}) {
    const required = options.optional ? "" : "required";
    const attrs = `name="${key}" maxlength="100" autocomplete="off" ${required}`;
    const data = shown(key, initial);
    const control = options.long
      ? `<textarea ${attrs}>${data}</textarea>`
      : `<input ${attrs} value="${data}" type="text">`;
    return `<label>${label}${control}</label>`;
  }

  function choice(key, prompt, options, first = options[0]) {
    const current = value(key, first);
    const buttons = options.map((item) => `<label class="pick">
      <input type="radio" data-refresh name="${key}" value="${item}"
      ${item === current ? "checked" : ""}>${item}</label>`);
    return `<fieldset><legend>${prompt}</legend><div class="choices">${buttons.join("")}</div></fieldset>`;
  }

  function toggle(key, text, initial = true) {
    return `<label class="pick"><input name="${key}" type="checkbox" data-refresh
      ${value(key, initial) ? "checked" : ""}>${text}</label>`;
  }

  function setChoice(key, data, label) {
    return `<button type="button" data-set="${key}" data-value="${data}">${label}</button>`;
  }

  function invitationCover() {
    return '<div class="venue invitation">'+globalThis.wireframe.eventPoster("invite")+'</div>';
  }

  function invite(title, where, rule) {
    return invitationCover() + row("邀请预览 · " + title, where, rule) +
      note("这里用“打开邀请”代替扫码。二维码和链接为占位，不会生成真实邀请。");
  }

  function checkin(person, site) {
    const method = value("scan", "扫码");
    const copy = {
      "扫码": "二维码有效，正要记录一次到场。",
      "过期码": "二维码已更新。请重新扫描大屏，或找工作人员补签。",
      "重复扫码": "你已签到，重复操作不会增加到场人数。",
      "人工补签": "工作人员核对名单后补录，保留补签来源。"
    };
    return row(site, person + " · " + copy[method]) +
      choice("scan", "模拟签到方式", Object.keys(copy)) +
      (method === "过期码" ? setChoice("scan", "扫码", "换用有效码") : "");
  }

  function scanCheck() {
    if (value("scan") === "过期码") return "签到码已过期。请换用有效码或选择人工补签。";
  }

  function opinion() {
    return choice("opinion", "这场活动怎么样？", ["值得再来", "还可以", "需要改善", "暂不回答"], "暂不回答") +
      choice("topic", "最希望改进哪一项？", ["流程", "场地", "找人", "没有意见"], "没有意见") +
      note("主办方只看分组汇总，暂不回答不计入满意度。此处不收集可识别身份的文字。");
  }

  function connectionReport() {
    return pair(metric("签到人数", "28 人"), metric("聊过且有帮助", "少于 5")) +
      note("虚构汇总 · 同一人只计一次。样本较小，隐藏比例和可反推的分项，不提供名单。");
  }

  globalThis.wireframe = {
    stories, phases, state, storeFor, stepView, resolve, escapeValue, value, shown, row, note, lead, pair, metric, details, retry, field, choice, toggle, setChoice, invite, invitationCover, checkin, scanCheck, opinion, connectionReport
  };
}
