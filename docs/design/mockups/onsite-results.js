// 插画只用本页的颜色和路径。所有标题、时间、名单和名次均由 HTML 排版。
const paint = `
  <linearGradient id="violet" x2=".85" y2="1">
    <stop stop-color="#af99ff"/><stop offset=".38" stop-color="#7852fa"/>
    <stop offset=".72" stop-color="#5531ed"/><stop offset="1" stop-color="#4021b5"/>
  </linearGradient>
  <linearGradient id="berry" x1=".25" y1="0" x2=".8" y2="1">
    <stop stop-color="#ffe2f2"/><stop offset=".32" stop-color="#ff86c1"/>
    <stop offset=".7" stop-color="#ee438b"/><stop offset="1" stop-color="#ae2464"/>
  </linearGradient>
  <linearGradient id="leaf" x1="0" y1="0" x2=".9" y2=".9">
    <stop stop-color="#ffffdf"/><stop offset=".48" stop-color="#e5ff84"/>
    <stop offset="1" stop-color="#bfe835"/>
  </linearGradient>
  <linearGradient id="holo" x1=".18" y1="0" x2=".7" y2="1">
    <stop stop-color="#fff"/><stop offset=".18" stop-color="#f6edff"/>
    <stop offset=".48" stop-color="#bfafff"/><stop offset=".74" stop-color="#f6e3ff"/>
    <stop offset="1" stop-color="#a6dbff"/>
  </linearGradient>
  <linearGradient id="gold">
    <stop stop-color="#d8752c"/><stop offset=".12" stop-color="#ffbc36"/>
    <stop offset=".34" stop-color="#ffea8c"/><stop offset=".48" stop-color="#fff4bd"/>
    <stop offset=".68" stop-color="#ffbf40"/><stop offset=".86" stop-color="#f5922e"/>
    <stop offset="1" stop-color="#ffd979"/>
  </linearGradient>
  <linearGradient id="honey" x2=".12" y2="1">
    <stop stop-color="#fff5bd"/><stop offset=".62" stop-color="#ffbb3c"/>
    <stop offset="1" stop-color="#e9772a"/>
  </linearGradient>
  <linearGradient id="ink" x2=".9" y2=".8">
    <stop stop-color="#7c59f8"/><stop offset=".56" stop-color="#4220b5"/>
    <stop offset="1" stop-color="#2c196b"/>
  </linearGradient>
  <radialGradient id="glow">
    <stop stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="shadow">
    <stop stop-color="#4820ad" stop-opacity=".28"/>
    <stop offset="1" stop-color="#4820ad" stop-opacity="0"/>
  </radialGradient>
  <path id="spark" d="M0-20Q1-3 16 0Q1 3 0 20Q-2 3-16 0Q-2-3 0-20"/>
  <path id="star" d="M0-21 6-7 21-6 10 4 13 19 0 11-13 19-10 4-21-6-6-7Z"/>
  <path id="branch" d="M0 0C-14-3-27-15-29-33C-10-28-2-15 0 0"/>
  <g id="plinth">
    <ellipse cx="200" cy="264" rx="135" ry="19" fill="url(#shadow)"/>
    <ellipse cx="200" cy="251" rx="123" ry="18" fill="url(#holo)"/>
    <ellipse cx="200" cy="245" rx="123" ry="18" fill="#faf6ff" stroke="white" stroke-width="2"/>
    <ellipse cx="200" cy="245" rx="101" ry="15" fill="url(#shadow)"/>
  </g>
`;

function gleam(x, y, scale, fill = "white", id = "spark") {
  return `<use href="#${id}" transform="translate(${x} ${y}) scale(${scale})" fill="${fill}"/>`;
}

const arrival = `
  <g id="arrival">
    <ellipse cx="197" cy="137" rx="198" ry="151" fill="url(#glow)"/>
    <ellipse cx="200" cy="263" rx="118" ry="16" fill="url(#shadow)"/>
    <ellipse cx="200" cy="142" rx="181" ry="48" transform="rotate(-18 200 142)" stroke="#6e47ec" stroke-opacity=".35" fill="none" stroke-width="2"/>
    <ellipse cx="200" cy="140" rx="160" ry="54" transform="rotate(25 200 140)" stroke="white" fill="none" stroke-width="2"/>
    <g transform="translate(200 133) rotate(-12)">
      <circle cy="12" r="106" fill="url(#ink)"/>
      <circle cy="7" r="106" fill="url(#violet)"/>
      <circle r="106" fill="url(#holo)" stroke="white" stroke-width="2"/>
      <circle r="98" stroke="#9b7ef3" stroke-width="4" stroke-dasharray="1.1 7" fill="none" opacity=".65"/>
      <circle r="91" fill="url(#ink)" stroke="white" stroke-width="2.5"/>
      <circle cy="3" r="88" fill="url(#violet)"/>
      <path d="M-85-14A86 86 0 0 1 72-47Q-10-52-74 44A80 80 0 0 1-85-14" fill="#fff" opacity=".12"/>
      <path d="M-75 0A75 75 0 0 1 75 0M-71 24A75 75 0 0 0 71 24" stroke="#fff" stroke-opacity=".42" stroke-width="2" stroke-linecap="round" fill="none"/>
      <g fill="none" stroke-width="23" stroke-linecap="round" stroke-linejoin="round">
        <path d="M-40 4-13 33 47-23" stroke="#331699" opacity=".75"/>
        <path d="M-40-3-13 26 47-30" stroke="url(#leaf)"/>
      </g>
      <path d="M-44-7-14 24" stroke="white" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>
      ${gleam(-31, -45, 0.48)} ${gleam(38, 37, 0.6)}
    </g>
    <path d="M31 194C40 233 175 203 245 181C318 158 382 115 372 87" stroke="white" fill="none" stroke-width="3" stroke-linecap="round"/>
    <circle cx="78" cy="208" r="8" fill="#5b3df5"/>
    <circle cx="317" cy="150" r="11" fill="url(#leaf)"/>
    <circle cx="345" cy="60" r="5" fill="white"/>
    ${gleam(70, 82, 1.35, "#5b3df5")}${gleam(92, 55, 0.62)}
    ${gleam(310, 54, 1.42)}${gleam(333, 222, 0.83, "#7440e1")}
    ${gleam(113, 237, 0.52, "#6b42ea")}
  </g>
`;
const reveal = `
  <g id="reveal">
    <ellipse cx="200" cy="152" rx="193" ry="149" fill="url(#glow)"/>
    <use href="#plinth"/>
    <g fill="none" stroke-width="4.5" stroke-linecap="round">
      <path d="M70 174Q25 123 70 120C92 119 83 145 69 125Q48 100 83 78" stroke="url(#berry)"/>
      <path d="M317 193Q370 157 346 135Q334 125 333 140Q331 157 354 141L381 112" stroke="#7a54ef"/>
      <path d="M104 190Q81 168 62 191M304 70L318 51M106 57L94 31" stroke="#fff" stroke-width="5"/>
      <path d="M310 203L325 213M53 62L69 78M341 82L364 67" stroke="#ef5886" stroke-width="8"/>
      <path d="M99 145L110 133M286 120L294 133M131 39L141 34" stroke="#7753eb" stroke-width="7"/>
    </g>
    <path d="M112 142L197 125L286 144L204 178Z" fill="#432194"/>
    <path d="M112 142L197 125L204 178Z" fill="#6841ce"/>
    <ellipse cx="201" cy="145" rx="95" ry="57" fill="url(#glow)"/>
    <g transform="translate(185 126) rotate(-14)"><use href="#star" fill="url(#honey)"/></g>
    ${gleam(230, 135, 0.87, "#ff6da8", "star")}${gleam(146, 124, 0.72, "white")}
    <path d="M112 142L204 166L286 144V218Q286 224 279 226L207 248Q203 249 199 248L119 225Q112 223 112 217Z" fill="url(#violet)"/>
    <path d="M204 166L286 144V218Q286 224 279 226L207 248H204Z" fill="url(#ink)"/>
    <path d="M112 142L204 166L286 144" stroke="white" stroke-opacity=".7" stroke-width="2" fill="none"/>
    <path d="M145 151L166 156V238L145 232Z" fill="url(#leaf)"/>
    <path d="M234 158L254 153V234L234 240Z" fill="#c4e54d"/>
    <path d="M116 149V216Q116 221 121 221L136 225" fill="none" stroke="#b7aeff" stroke-width="2" stroke-linecap="round"/>
    <g transform="rotate(12 205 75)">
      <path d="M115 78L203 54L295 77L204 102Z" fill="url(#holo)"/>
      <path d="M115 78L204 102V125L115 101Z" fill="url(#violet)"/>
      <path d="M204 102L295 77V100L204 125Z" fill="url(#ink)"/>
      <path d="M148 110V87L237 62L259 68L170 93V116Z" fill="url(#leaf)"/>
      <path d="M237 116V93L151 68L173 62L259 86V110Z" fill="url(#leaf)"/>
      <path d="M196 77Q123 80 142 36Q159 2 204 71Q246 3 266 38Q279 78 209 78Z" fill="url(#berry)"/>
      <path d="M195 69Q151 64 153 45Q157 29 195 69M214 69Q251 30 255 45Q259 61 214 69" fill="#ad2e72"/>
      <path d="M204 76Q170 81 160 98L159 84L145 82Q160 68 203 73Q242 70 266 85L252 88L251 100Q235 84 204 76" fill="#ff73ac"/>
      <rect x="191" y="60" width="27" height="23" rx="8" fill="url(#berry)"/>
    </g>
    ${gleam(77, 45, 1.2)}${gleam(304, 85, 1.35, "#ffe168", "star")}
    ${gleam(338, 182, 1.3)}${gleam(83, 194, 1.12, "#ffb731", "star")}
    ${gleam(309, 154, 0.65, "#8b58f0")}${gleam(133, 174, 0.55)}
  </g>
`;

// 两侧的杯耳和月桂枝镜像绘制。
const laurel = `
  <g id="laurel">
    <path d="M110 218Q48 174 75 87" fill="none" stroke="#7753df" stroke-width="3"/>
    <use href="#branch" transform="translate(69 117) rotate(24) scale(.73)" fill="#9d8bf9"/>
    <use href="#branch" transform="translate(68 144) rotate(7) scale(.75)" fill="#8565e8"/>
    <use href="#branch" transform="translate(76 171) rotate(-15) scale(.82)" fill="#9d88f5"/>
    <use href="#branch" transform="translate(91 196) rotate(-21) scale(.79)" fill="#8964ed"/>
    <use href="#branch" transform="translate(69 126) rotate(78) scale(.68)" fill="#bbadff"/>
    <use href="#branch" transform="translate(71 153) rotate(84) scale(.65)" fill="#a592ff"/>
    <use href="#branch" transform="translate(83 182) rotate(54) scale(.77)" fill="#7953db"/>
    <use href="#branch" transform="translate(100 206) rotate(53) scale(.71)" fill="#a283f3"/>
  </g>
  <g id="handle" stroke-linecap="round" fill="none">
    <path d="M141 85Q99 56 104 97Q111 143 165 150" stroke="#d57d27" stroke-width="15"/>
    <path d="M141 82Q99 53 104 94Q111 140 165 147" stroke="url(#gold)" stroke-width="12"/>
    <path d="M122 71Q97 64 103 95" stroke="#fff4a7" stroke-width="3"/>
  </g>
`;
const podium = `
  <g id="podium">
    <ellipse cx="200" cy="142" rx="200" ry="153" fill="url(#glow)"/>
    <use href="#plinth"/>
    <use href="#laurel"/>
    <use href="#laurel" transform="translate(400) scale(-1 1)"/>
    <use href="#handle"/>
    <use href="#handle" transform="translate(400) scale(-1 1)"/>
    <path d="M137 213Q137 207 200 207Q263 207 263 213V238Q263 248 200 248Q137 248 137 238Z" fill="url(#ink)"/>
    <ellipse cx="200" cy="213" rx="63" ry="8" fill="#9577ff"/>
    <rect x="170" y="225" width="60" height="15" rx="3" fill="url(#gold)"/>
    <path d="M185 154H215V178Q215 199 245 205V212Q194 220 155 212V205Q185 200 185 178Z" fill="url(#gold)"/>
    <path d="M163 205Q200 209 237 205" fill="none" stroke="#fffbcb" stroke-width="2.5"/>
    <rect x="182" y="170" width="36" height="10" rx="5" fill="url(#gold)"/>
    <path d="M122 57H278Q272 147 218 165Q200 172 182 165Q128 147 122 57" fill="url(#gold)"/>
    <path d="M128 63Q138 151 201 167Q146 167 125 88Z" fill="#e59b32" opacity=".5"/>
    <path d="M149 81Q150 110 166 130" fill="none" stroke="#fffbd9" stroke-width="8" stroke-linecap="round"/>
    <ellipse cx="200" cy="58" rx="81" ry="14" fill="#fff4b2"/>
    <ellipse cx="200" cy="57" rx="75" ry="10" fill="#de8123"/>
    <ellipse cx="200" cy="60" rx="67" ry="7" fill="url(#honey)"/>
    <use href="#star" transform="translate(201 117) scale(1.25)" fill="#d78420"/>
    <use href="#star" transform="translate(201 113) scale(1.2)" fill="#fffaf0"/>
    ${gleam(110, 52, 1.35)}${gleam(291, 43, 1, "#5b3df5")}${gleam(333, 58, 0.63)}
    ${gleam(85, 212, 0.7)}${gleam(257, 90, 0.65)}${gleam(285, 186, 1)}
    <circle cx="165" cy="23" r="5" fill="#d9f85f"/>
    <circle cx="250" cy="26" r="4" fill="#fff"/>
  </g>
`;
document.querySelector(".library").innerHTML =
  `<defs>${paint}${laurel}${arrival}${reveal}${podium}</defs>`;

const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const nameOf = (tab) => tab.id.slice(4);

function showCurrent() {
  const active = tabs.find((tab) => nameOf(tab) === location.hash.slice(1)) ?? tabs[0];
  for (const tab of tabs) {
    const selected = tab === active;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    const page = document.getElementById(tab.getAttribute("aria-controls"));
    page.hidden = !selected;
    if (selected)
      document.title = page.querySelector("h1").textContent + " · 智能硬件黑客松 · 交集";
  }
}

function activate(tab) {
  tab.focus({ preventScroll: true });
  location.hash = nameOf(tab);
}

function chooseByKey(event, index) {
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  const last = tabs.length - 1;
  const next = {
    ArrowLeft: index === 0 ? last : index - 1,
    ArrowRight: index === last ? 0 : index + 1,
    Home: 0,
    End: last,
  }[event.key];
  if (!Number.isInteger(next)) return;
  event.preventDefault();
  activate(tabs[next]);
}

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => activate(tab));
  tab.addEventListener("keydown", (event) => chooseByKey(event, index));
});
window.addEventListener("hashchange", showCurrent);
showCurrent();
