"use strict";

{
  const { stories, phases, state, resolve, row, note, reviewPage, updateReview } = globalThis.wireframe;

  const notebooks = new Map();
  let active = "";
  let position = 0;
  let receipt = "";
  const root = document.getElementById("workspace");
  const keys = Object.keys(stories);
  const help = document.getElementById("help");
  document.getElementById("guide").onclick = () => help.showModal();
  document.getElementById("dismiss").onclick = () => help.close();
  document.querySelector(".skip").onclick = (event) => {
    event.preventDefault();
    root.focus();
  };

  function homePage() {
    const cards = keys.map((key, index) => {
      const story = stories[key];
      const saved = notebooks.get(key);
      const enter = saved?.at === story.steps.length ? "回看" : saved?.at ? "继续" : "开始";
      return `<a class="case" href="#${key}/${saved?.at === story.steps.length ? 0 : saved?.at || 0}">
        <b>0${index + 1}</b>
        <div><strong>${story.type}</strong><small>${story.name}</small></div>
        <span class="summary">${story.summary}</span>
        <span class="enter">${enter} →</span></a>`;
    });
    return `<section class="home"><div class="meta">停点 1 / 五个完整场景</div>
      <h1 tabindex="-1">选一场活动，从邀请走到散场</h1>
      <p>每一步会标明你正扮演谁。可以改选项、试错、返回，或直接跳到想看的页面。
      这里全是虚构数据，不会真的发邀请或调用 AI。</p>
      <div class="cases">${cards.join("")}</div>
      <div class="actions"><span class="meta">第一次建议选黑客松。看完可以汇总选择。</span>
        <a class="button primary" href="#review">查看 10 个问题 →</a></div></section>`;
  }

  function timeline(story, step) {
    const entries = phases.map((label, phase) => {
      const links = story.steps.map((item, index) => item.phase !== phase ? "" :
        `<a href="#${active}/${index}" ${index === position ? 'aria-current="step"' : ""}>
        ${index + 1}. ${item.title}</a>`);
      return `<details ${step.phase === phase ? "open" : ""}>
        <summary>${label}</summary>${links.join("")}</details>`;
    });
    return `<nav aria-label="场景内步骤"><h3>按环节查看</h3>${entries.join("")}</nav>`;
  }

  function mobileMenu(story) {
    const items = story.steps.map((item, index) =>
      `<option value="${index}" ${index === position ? "selected" : ""}>
      ${index + 1} · ${item.role} · ${item.title}</option>`);
    return `<div class="mobile"><select id="jump" aria-label="跳转到角色和步骤">
      ${items.join("")}</select></div>`;
  }

  function sidebar(story, step) {
    const other = keys.filter(key => key !== active)
      .map(key => `<a href="#${key}">${stories[key].type} ↗</a>`);
    const next = story.steps[position + 1];
    return `<aside>
      <div class="section"><h3>正在扮演</h3><strong>${step.role}</strong>
        <p>${step.hint || story.hint}</p></div>
      <div class="section"><h3>操作之后</h3>
        <p>${next ? next.role + " · " + next.title : "查看本场试走小结"}</p></div>
      <div class="section"><h3>换一场试走</h3>${other.join("")}</div>
      <div class="section">所有对话和统计均为示例。刷新后清空输入。</div>
    </aside>`;
  }

  function currentPage(story, step) {
    return `<div class="trail"><a href="#home">← 五个场景</a><strong>${story.name}</strong>
        <button type="button" data-restart>重走本场</button></div>
      ${mobileMenu(story)}
      <div class="layout">
        ${timeline(story, step)}
        <section class="panel">
          <div class="row top"><span class="pill">${step.role}</span>
            <span class="meta">${phases[step.phase]} · ${position + 1} / ${story.steps.length}</span>
          </div>
          <h1 tabindex="-1">${step.title}</h1>
          ${receipt ? `<div class="notice" role="status">${receipt}</div>` : ""}
          <form id="action" autocomplete="off">
            <div class="body">${resolve(step.content)}</div>
            <div id="error" tabindex="-1" role="alert"></div>
            <div class="actions">
              <button type="button" data-back>${position ? "上一步" : "换一场"}</button>
              <button class="primary" type="submit">${resolve(step.action)} →</button>
            </div>
          </form>
        </section>
        ${sidebar(story, step)}
      </div>`;
  }

  function summary(story) {
    const next = keys[(keys.indexOf(active) + 1) % keys.length];
    const visited = notebooks.get(active).completed.size;
    return `<section class="done">
      <div class="meta">${story.type} · ${visited} / ${story.steps.length} 步已操作</div>
      <h1 tabindex="-1">${visited === story.steps.length ? "本场试走完成" : "已到本场末尾"}</h1>
      ${receipt ? note(receipt) : ""}
      ${row(story.name, story.summary, "仅在浏览器内演示，没有产生真实记录。")}
      <p>${story.check}</p>
      <a href="#home">返回五个场景</a> · <a href="#review">查看评审选择</a>
      <div class="actions"><button data-restart>重走本场</button>
      <a class="button primary" href="#${next}">下一场 · ${stories[next].type} →</a></div>
    </section>`;
  }

  function render(refocus = true) {
    if (location.hash === "#review") {
      document.title = "评审选择 · 交集";
      root.innerHTML = reviewPage();
      window.scrollTo(0, 0);
      root.querySelector("h1").focus({ preventScroll: true });
      return;
    }
    const story = stories[active];
    const step = story?.steps[position];
    document.title = (step?.title || story?.name || "五场活动试走") + " · 交集线框";
    root.innerHTML = !story ? homePage() : step ? currentPage(story, step) : summary(story);
    if (refocus) {
      window.scrollTo(0, 0);
      root.querySelector("h1").focus({ preventScroll: true });
    }
  }

  function openHash() {
    const [key, number] = location.hash.slice(1).split("/");
    active = keys.includes(key) ? key : "";
    const index = Number(number || 0);
    position = active && Number.isInteger(index) && index >= 0 && index <= stories[active].steps.length ? index : 0;
    if (active) {
      if (!notebooks.has(key)) notebooks.set(key, { values: {}, completed: new Set() });
      const book = notebooks.get(key);
      book.at = position;
      state.answers = book.values;
      receipt = book.resultAt === position ? book.receipt : "";
      book.resultAt = -1;
    }
    render();
  }

  function navigate(index) {
    const hash = "#" + active + "/" + index;
    if (location.hash === hash) openHash();
    else location.hash = hash;
  }

  function storeField(input) {
    if (input.name === "phase" && input.value !== state.answers.phase) delete state.answers.card;
    if (input.name) state.answers[input.name] = input.type === "checkbox" ? input.checked : input.value;
  }

  function refreshInside(input) {
    const y = window.scrollY;
    const field = input?.name;
    render(false);
    const candidate = field && [...root.querySelectorAll("input")].find(item =>
      item.name === field && (item.type === "checkbox" || item.checked));
    const focus = candidate || root.querySelector("h1");
    focus.focus({ preventScroll: true });
    window.scrollTo(0, y);
  }

  root.addEventListener("input", event => {
    if (!active) return;
    storeField(event.target);
    const error = document.getElementById("error");
    if (error) {
      error.className = "";
      error.textContent = "";
    }
  });
  root.addEventListener("change", event => {
    const input = event.target;
    if (input.hasAttribute("data-question")) return updateReview(input);
    if (input.id === "jump") return navigate(Number(input.value));
    storeField(input);
    if (input.hasAttribute("data-refresh")) refreshInside(input);
  });

  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.id === "select-response") {
      const summary = document.getElementById("summary");
      summary.focus();
      summary.select();
      return;
    }
    if (button.hasAttribute("data-back")) {
      if (position) navigate(position - 1);
      else location.hash = "home";
    }
    if (button.hasAttribute("data-restart")) {
      notebooks.delete(active);
      navigate(0);
    }
    if (button.dataset.set) {
      state.answers[button.dataset.set] = button.dataset.value;
      refreshInside();
    }
  });

  root.addEventListener("submit", event => {
    event.preventDefault();
    const step = stories[active].steps[position];
    const controls = [...event.target.elements];
    controls.filter(el => el.type !== "radio" || el.checked).forEach(storeField);
    const blank = controls.some(el => el.required && !el.value.trim());
    const problem = blank ? "请填完必填内容，不能只用空格。" : step.validate?.();
    if (problem) {
      const alert = document.getElementById("error");
      alert.className = "notice-error";
      alert.textContent = problem;
      alert.focus();
      return;
    }
    const book = notebooks.get(active);
    book.completed.add(position);
    book.resultAt = position + 1;
    book.receipt = resolve(step.result);
    navigate(position + 1);
  });

  window.addEventListener("hashchange", openHash);
  openHash();
}
