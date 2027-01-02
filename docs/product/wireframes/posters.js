"use strict";

{
  const app = globalThis.wireframe;
  const { state, shown, stories } = app;

  // 沿用产品方 event-home.html 的海报图形和导航图标。同一场的邀请和主页共用海报。
  const TOOLS = [
    ["日程", "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4"],
    ["签到", "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12.5l3 3l5.5-6"],
    ["组队", "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7zM3 20c.4-4 2.8-6 6-6s5.6 2 6 6M16 4.5a3.5 3.5 0 0 1 0 6.5M17.5 14.5c2 .8 3.2 2.6 3.5 5.5"],
    ["作品", "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5l8-4.5M12 12v9"],
    ["投票", "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1.5 4.5 3.5 4.5M17 6h3c0 3-1.5 4.5-3.5 4.5M12 14v4M8 20h8"],
    ["打卡", "M6 21V4h12l-3 4.5l3 4.5H6"],
    ["抽奖", "M5 11h14v9H5zM4 7h16v4H4zM12 7v13M12 7c-1-3-5-4-5.5-1.8C6.2 7 9 7 12 7c3 0 5.8 0 5.5-1.8C17 3 13 4 12 7"],
    ["广场", "M4 5h16v11H11l-5 4v-4H4zM8.5 10.5h7"],
  ];
  const TABS = [
    ["主页", "M4 11l8-7l8 7v9h-5v-6H9v6H4z"],
    ["找人", "M10.5 17a6.5 6.5 0 1 0 0-13a6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20"],
    ["消息", "M4 5h16v11H11l-5 4v-4H4z"],
    ["我的", "M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8zM4.5 20c.6-4 3.5-6 7.5-6s6.9 2 7.5 6"],
  ];
  const posters = {
    H: ["把一条陌生的路，变成走得通的原型", "1 月 16 日 · 周六", "创作工坊 · 一楼", "09:00–18:00", "120 人 · 审批入场"],
    S: ["在第一堂课里，和新同学做点东西", "2 月 27 日 · 周六", "教学楼 · 甲教室", "09:30–11:30", "180 人 · 名单入场"],
    C: ["听见街区里的声音，记下城市的变化", "2 月 20 日 · 周六", "人文中心 · 一楼", "09:30–12:10", "平行报告 · 分场签到"],
    F: ["从一只纸箱出发，聊聊它的下一程", "3 月 6 日 · 周六", "会议中心 · 主厅", "08:30–13:00", "凭邀请或审批入场"],
    P: ["给你一张纸，能搭起多长的桥？", "1 月 17 日 · 周日", "纸艺教室", "14:00–16:15", "30 人 · 直接加入"],
    X: ["沿着一条旧街，找到三处老招牌", "3 月 13 日 · 周六", "旧车站 · 北广场", "14:00–16:00", "城市观察 · 直接加入"]
  };

  function artwork(id) {
    return `<svg class="deco" viewBox="0 0 390 400" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">
      <defs>
        <radialGradient id="${id}-orb" cx=".32" cy=".28" r=".85"><stop offset="0" stop-color="#fff"/><stop offset=".34" stop-color="#cbbcff"/><stop offset=".7" stop-color="#8d6cff"/><stop offset="1" stop-color="#ee73bb"/></radialGradient>
        <linearGradient id="${id}-peach" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd48a"/><stop offset="1" stop-color="#ff8fb4"/></linearGradient>
        <linearGradient id="${id}-aqua" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8ee8e0"/><stop offset="1" stop-color="#7fa8ff"/></linearGradient>
      </defs>
      <g fill="none" stroke="#fff" stroke-width="1.4"><circle cx="306" cy="120" r="78" stroke-opacity=".95"/><circle cx="306" cy="120" r="108" stroke-opacity=".7"/><circle cx="306" cy="120" r="140" stroke-opacity=".45"/></g>
      <circle cx="306" cy="120" r="55" fill="url(#${id}-orb)"/>
      <ellipse cx="306" cy="120" rx="88" ry="24" fill="none" stroke="#5b3df5" stroke-opacity=".55" stroke-width="1.4" transform="rotate(-22 306 120)"/>
      <circle cx="384" cy="84" r="5.5" fill="#5b3df5"/>
      <circle cx="158" cy="104" r="17" fill="url(#${id}-peach)"/>
      <path d="M172 72a20 20 0 0 1 40 0z" fill="url(#${id}-aqua)" transform="rotate(-28 192 72)"/>
      <path d="M30 116q9-9 18 0t18 0t18 0t18 0" fill="none" stroke="#e4489b" stroke-width="2.4" stroke-linecap="round" stroke-opacity=".7"/>
      <path d="M112 78q2 10 12 12q-10 2-12 12q-2-10-12-12q10-2 12-12z" fill="#fff"/>
    </svg>`;
  }

  function icon(d, size = 24) {
    return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  }

  function posterInfo() {
    const key = state.scene;
    const [tagline, date, venue, hours, rule] = posters[key];
    const name = stories[key].name;
    const title = key==="H" ? shown("title",name) : key==="P" ? shown("game",name) : name;
    const room = key==="H" ? shown("venue",venue) : venue;
    const when = key==="P" && app.value("place") ? shown("place") : date+"<br>"+room;
    return { title, tagline, when, hours, rule, type: stories[key].type };
  }

  function controls(unread) {
    return `<div class="poster-bar">
      <button type="button" class="glass switch" data-popup="switch">切换活动 ${icon("M6 9l6 6l6-6",14)}</button>
      <button type="button" class="glass bell" data-popup="news" aria-label="通知，${unread} 条未读">
        ${icon("M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4",22)}${unread ? `<b>${unread}</b>` : ""}
      </button></div>`;
  }

  function eventPoster(kind, unread = 0) {
    const { title, tagline, when, hours, rule, type } = posterInfo();
    const cover = kind==="cover";
    return `<div class="event-poster skin-${state.scene}">
      ${artwork(kind)}
      ${cover ? controls(unread) : `<div class="poster-stamp">交集 / 2027 · ${type}</div>`}
      <div class="poster-text">
        <${cover ? 'h1 tabindex="-1"' : "h2"}>${title}<span>${type}</span></${cover ? "h1" : "h2"}>
        <p class="sub">${tagline}</p>
        <div class="when"><p>${when}</p>
        ${cover ? '<button type="button" class="full" data-popup="poster">完整海报</button>' : ""}</div>
        ${cover ? "" : `<div class="poster-detail">${hours}<br>${rule}</div>`}
      </div></div>`;
  }

  Object.assign(app,{tools:TOOLS,tabs:TABS,icon,eventPoster});
}
