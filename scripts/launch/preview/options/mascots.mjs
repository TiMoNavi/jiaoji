// 各自保留醒目的轮廓和固定配色。32 像素时收掉细小的高光和点缀，保留表情、手势和五官。
const pupils = {
  hello: `<ellipse cx="44" cy="63" rx="6" ry="10"/><ellipse cx="84" cy="63" rx="6" ry="10"/>
    <path class="detail" stroke="white" d="M43 59v1m40-1v1"/>`,
  think: `<ellipse cx="48" cy="60" rx="6" ry="9"/><ellipse cx="87" cy="60" rx="6" ry="9"/>
    <path d="M38 49q6-5 13-2m23-3q6-7 15-5" fill="none" stroke-width="4"/>`,
  yay: `<path d="M33 64q10-19 21 0m20 0q10-19 21 0" fill="none" stroke-width="7"/>`,
  oops: `<path d="m33 54 16 8-16 7m62-15-16 8 16 7" fill="none" stroke-width="6"/>`,
};
const mouths = {
  hello: `<path d="M54 71q10 4 20 0-1 15-10 15T54 71Z"/>`,
  think: `<path d="M58 76h12" stroke-width="5"/>`,
  yay: `<path d="M49 70q15 4 30 0-2 21-15 21T49 70Z"/><path d="M55 84q9-9 18 0-9 10-18 0Z" fill="#ff8c77" stroke="none"/>`,
  oops: `<ellipse cx="64" cy="79" rx="6" ry="8"/>`,
};
const gestures = {
  hello: `<path d="M105 27l7-9m1 17 11-3" stroke="#ed591e"/>`,
  think: `<path d="M102 16c3-13 23-8 17 3-3 5-10 3-10 11m0 8v1" stroke-width="6"/>`,
  yay: `<path stroke="#ff6637" d="m104 14 3 10m7 7 8-4"/>`,
  oops: `<path d="M109 19q-20 24 0 25 19-2 0-25Z" fill="#65d8ff"/>`,
};

function face(mood) {
  return `<g fill="#121d36">${pupils[mood]}${mouths[mood]}</g>`;
}

const wings = {
  hello: `<path d="M94 80q9-9 13-24c3-8 13-7 12 6 7 6 4 20-4 28q-14 13-24 7"/>
    <path d="M25 74Q2 87 12 101q6 8 25-3"/>`,
  think: `<path d="M91 99q18-8 12-22M28 83Q6 111 46 108q27-4 20-18-4-7-14-2l-10 2"/>`,
  yay: `<path d="M30 77C20 71 21 48 8 55c-6 2-6 22 6 33q10 11 21 7"/>
    <path d="M97 77c10-6 10-30 22-22 8 7 4 27-8 35-5 4-11 5-17 5"/>`,
  oops: `<path d="M24 101C3 77 23 69 36 82Q51 98 39 105M102 101c21-24 1-32-12-19q-15 16-3 23"/>`,
};

function bird(mood) {
  const beak = {
    hello: "M48 74q15-18 32 0-14 20-32 0Z",
    think: "M52 74q12-16 30-3l-12 9Z",
    yay: "M46 73Q64 55 82 73q-18 35-36 0Z",
    oops: "M55 78a9 10 0 1 0 18 0 9 10 0 1 0-18 0",
  };
  const feet = mood === "yay" ? "M42 110 27 117l-4-8m61 1 14 6 5-8" : "M46 107v12H35m45-12v12h12";
  return `<path d="${feet}" stroke-width="6" fill="none"/>
    <g fill="#ffc725">
      <path d="M17 71Q17 28 55 25C35 12 49 0 61 17c10-27 29-9 12 8 27 3 38 23 38 49
        q0 39-47 39T17 71Z"/>
      <path class="detail" d="M31 49q5-12 18-14" fill="none" stroke="#fff4ad" stroke-width="6"/>
      <g fill="#121d36">${pupils[mood]}</g>
      <path d="${beak[mood]}" fill="#ff682a"/>
      ${mood === "oops" ? "" : '<path d="M55 75q9 3 17-1" fill="none" stroke-width="3"/>'}
      <path class="detail" d="M28 76h7m58 0h7" stroke="#ff8749" stroke-width="6"/>
      <g fill="#ffa516">${wings[mood]}</g>
    </g>`;
}

const ear = {
  hello: "M34 46C11 6 35-16 51 30l4 9M71 39c4-36 29-33 30-15l-4 19",
  think: "M31 41C-6 29 13-4 41 23l15 14M71 39C66 2 100-15 94 30l-1 13",
  yay: "M33 46C17 8 38-12 51 23l4 19M72 40C74 2 104-14 95 27l-3 20",
  oops: "M34 48C-10 35 16-1 44 28l12 15M67 42C75-2 111 8 94 39l-1 7",
};
const paws = {
  hello: `<path d="M90 100q18-7 17-24c-2-12 11-15 14-4q6 24-17 36l-14 3"/>
    <path d="M37 100Q17 88 14 100q-1 11 20 12"/>`,
  think: `<path d="M94 104Q73 123 53 102q-3-10 10-8l21 1"/>
    <path d="M42 112Q27 92 52 84q17-3 11 8L53 106"/>`,
  yay: `<path d="M34 97Q16 74 8 84q-6 13 24 26M94 97q20-26 26-11 4 12-26 24"/>`,
  oops: `<path d="M33 106Q8 83 26 76q14-5 19 25m48 5q25-23 7-30-14-5-19 25"/>`,
};

function bunny(mood) {
  return `<g fill="#ff6354">
      <path d="M33 95Q24 124 49 121l15-5 13 5q28 2 17-29Z"/>
      <path d="${ear[mood]}"/>
      <path d="M16 72Q13 30 62 30q49-1 49 44-1 26-47 26T16 72Z"/>
      ${mood === "hello" ? '<path d="M73 30Q78 9 99 16q18 9 7 28-6 6-14-3l-6-12Z"/>' : ""}
      <path d="M25 73q0-29 24-29 15 6 30 0 24 0 24 29 0 22-39 22T25 73Z" fill="#fff7e2" stroke="none"/>
      ${face(mood)}
      <path class="detail" d="M31 74h6m54 0h6" stroke="#ffa49c" stroke-width="5"/>
      ${paws[mood]}
    </g>`;
}

const handles = {
  hello: "M28 87q-24 2-16 25M97 91q28-7 23-42",
  think: "M30 92q-4 26 26 5M101 94Q87 124 67 93",
  yay: "M24 87Q-1 64 12 47m92 40q25-23 12-40",
  oops: "M22 97Q-9 86 18 73m88 24q31-11 4-24",
};

function radio(mood) {
  const angle = { hello: -6, think: 6, yay: -8, oops: 0 }[mood];
  return `<path d="M42 101v14h-9m52-14v14h9" fill="none" stroke-width="10"/>
    <g transform="rotate(${angle} 64 66)">
      <path d="M47 39 31 13m36 24 9-18"/>
      <circle cx="30" cy="13" r="8" fill="#ff663f"/>
      <rect x="12" y="35" width="104" height="71" rx="20" fill="#087b7b"/>
      <rect x="12" y="29" width="104" height="70" rx="20" fill="#3ce0c3"/>
      <rect x="24" y="40" width="80" height="48" rx="14" fill="#fffce7"/>
      <g transform="translate(0 3) scale(1 .89)">${face(mood)}</g>
      <path class="detail" d="M40 94h6m6 0h6m6 0h6" stroke-width="3"/>
    </g>
    <g fill="none"><path d="${handles[mood]}" stroke-width="11"/>
      <path d="${handles[mood]}" stroke="#3ce0c3" stroke-width="5"/></g>`;
}

export function mascot(character, mood, size) {
  const draw = { a: bird, b: bunny, c: radio }[character];
  const star = `<path fill="#ffce31" transform="translate(${character === "c" ? "35 -11" : "0 0"})"
    d="M17 14q2 10 11 13-10 3-11 13-3-11-12-13 9-3 12-13Z"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" data-mascot="${size}"
      fill="none" stroke="#121d36" stroke-linejoin="round" stroke-linecap="round" stroke-width="4"
      aria-hidden="true" focusable="false">
    ${draw(mood)}
    <g class="${mood === "hello" || mood === "yay" ? "detail" : "expression"}">
      ${gestures[mood]}
      ${mood === "yay" ? star : ""}
    </g>
  </svg>`;
}
