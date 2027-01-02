// 入口图案跟着已有 props 名称走，包括浏览器稍后才加载的小图。
const paths = {
  book: "M3 5q5-2 9 1 5-3 9-1v14q-5-2-9 1-4-3-9-1ZM12 6V20",
  calendar: "M4 5h16v15H4ZM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2M8 17h2",
  camera: "M3 7h5l1-3h6l1 3h5v13H3Zm13 6a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z",
  card: "M2 5h20v14H2Zm8 5a2 2 0 1 0-4 0 2 2 0 0 0 4 0ZM5 16q3-5 6 0m4-6h4m-4 4h3",
  chat: "M3 4h16v12H9l-5 4v-4H3Zm4 5h8M7 12h5",
  cube: "m12 2 9 5v10l-9 5-9-5V7ZM3 7l9 5 9-5m-9 5v10",
  dice: "M4 4h16v16H4Zm4 4h.1m3.9 4h.1m3.9 4h.1",
  flagGoal: "M5 22V4q4-2 8 0t7 0v10q-3 2-7 0t-8 0",
  form: "M8 5H5v16h14V5h-3m-7-2h6v4H9Zm0 9h6m-6 4h4",
  gift: "M3 8h18v4H3Zm2 4v9h14v-9m-7 9V8C1 9 6-3 12 8c6-11 11 1 0 0",
  hands: "M12 20C-7 9 7-1 12 7c6-8 19 2 0 13Zm-4-8 3 3 5-5",
  hourglass: "M5 3h14v4l-5 5 5 5v4H5v-4l5-5-5-5Zm0 6",
  map: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15",
  mic: "M8 6a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0ZM5 10a7 7 0 0 0 14 0m-7 7v5m-3 0h6",
  pencil: "M4 16 17 3l4 4L8 20l-5 1Zm10-10 4 4M4 16l4 4",
  rocket: "M6 13Q11 3 21 3q0 11-10 15Zm0 0H2l4-5 4 .2M11 18v4l5-4v-4M4 17l-2 4 5-2m8-10h.1",
  search: "M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0Zm-2 5 6 6",
  team: "M12 8a4 4 0 1 0-8 0 4 4 0 0 0 8 0ZM2 20q0-6 6-6t6 6m2-15q7 3 0 7m1 3q5 1 5 5",
  ticket: "M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4Zm5 7 3 3 5-6",
  trophy: "M6 4h12q0 11-6 11T6 4Zm0 2H2q0 6 6 6m10-6h4q0 6-6 6m-4 3v5m-4 1h8",
  vote: "m6 9 8-7 5 6-8 7ZM4 12l-2 4h20l-2-4M2 16v5h20v-5",
};

function svgUrl(svg) {
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
}

function sign(colors) {
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 38 36"
    fill="none" stroke-width="5"><g transform="rotate(-24 19 18)">
    <circle cx="13" cy="18" r="10" stroke="#fff"/>
    <circle cx="25" cy="18" r="10" stroke="${colors.highlight}"/>
    <path d="M13 8a10 10 0 0 1 10 10" stroke="#fff"/></g>
  </svg>`);
}

function pictogram(path, colors) {
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 30 30">
    <circle cx="18" cy="8" r="8.5" fill="${colors.highlight}"/>
    <path stroke="${colors.ink}" stroke-width="2" stroke-linecap="round"
      stroke-linejoin="round" fill="none" d="${path}"/>
  </svg>`);
}

export function iconStyles(colors) {
  const symbols = Object.entries(paths).map(
    ([name, path]) =>
      `html[data-sample="home"] .mh-slot img[src$="/props-${name}.webp"] {
      content: ${pictogram(path, colors)};
    }`,
  );
  return [`html[data-sample]{--paint-sign:${sign(colors)}}`, ...symbols].join("\n");
}
