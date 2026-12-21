/**
 * 默认配图的插画：来自 prototypes/assets/profile-visual/ 的五幅扁平插画（淡紫 + 暖沙色调），
 * 没有照片 / 截图的位置用它们占位。它们只是占位，不冒充本人的照片或作品截图（带 data-placeholder）。
 * 每幅图里的渐变 id 加了前缀，同一页里放多幅也不会互相覆盖。内容是我们自己放进来的静态标记，不含脚本。
 */
export type ArtName = "cycling" | "coffee" | "exhibition" | "notebook" | "product";

export const SCENE_ART: Record<ArtName, { viewBox: string; inner: string }> = {
  cycling: {
    viewBox: "0 0 600 420",
    inner:
      '<defs><linearGradient id="jp-pic-cycling-sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#d9e8e9"/><stop offset="1" stop-color="#f7e8d6"/></linearGradient></defs><rect width="600" height="420" fill="url(#jp-pic-cycling-sky)"/><circle cx="483" cy="86" r="44" fill="#e9c38f"/><path d="M0 260 115 152l78 76 121-137 95 116 84-70 107 103v180H0V260Z" fill="#859f91"/><path d="m0 316 132-91 90 55 106-84 101 115 87-76 84 58v127H0V316Z" fill="#607e70"/><path d="M0 366c138-66 293-71 600-7v61H0v-54Z" fill="#c9b79e"/><path d="M94 420c126-108 244-110 412-6" stroke="#f4eee5" stroke-width="25"/><path d="m300 280 72 88m-72-88-73 88m73-88 95-23m-95 23-62-32m62 32 24 91m-24-91-99 0" stroke="#313a42" stroke-width="8" stroke-linecap="round"/><circle cx="226" cy="371" r="38" stroke="#313a42" stroke-width="7"/><circle cx="371" cy="371" r="38" stroke="#313a42" stroke-width="7"/><circle cx="300" cy="280" r="7" fill="#c47762"/>',
  },
  coffee: {
    viewBox: "0 0 600 420",
    inner:
      '<defs><linearGradient id="jp-pic-coffee-table" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#dfd1c0"/><stop offset="1" stop-color="#bfa98f"/></linearGradient></defs><rect width="600" height="420" fill="#e9e1d5"/><path d="M0 0h600v227H0z" fill="#d6e0db"/><path d="M36 35h172v156H36z" fill="#f4eee2"/><path d="M53 53h138v120H53z" fill="#b6c5bc"/><path d="M0 229h600v191H0z" fill="url(#jp-pic-coffee-table)"/><ellipse cx="307" cy="294" rx="117" ry="24" fill="#8e7b68" fill-opacity=".25"/><path d="M230 188h154l-18 121c-3 21-17 32-36 32h-49c-20 0-32-12-35-32l-16-121Z" fill="#f6f0e6"/><path d="M382 211h34c29 0 38 21 31 46-7 26-27 39-61 34" stroke="#f6f0e6" stroke-width="15"/><ellipse cx="307" cy="190" rx="77" ry="19" fill="#b88e66"/><ellipse cx="307" cy="189" rx="59" ry="12" fill="#f0d7b9"/><path d="M269 184c13-12 31-12 40 1 9-13 28-13 39-1-13 16-26 24-39 24-14 0-28-8-40-24Z" fill="#a67556"/><path d="M427 110c-22-35-15-62 15-79 4 32 1 55-15 79Zm33 20c-4-35 15-57 47-57-10 28-23 46-47 57Z" fill="#728772"/>',
  },
  exhibition: {
    viewBox: "0 0 600 420",
    inner:
      '<rect width="600" height="420" fill="#eee8df"/><path d="M0 0h600v45H0z" fill="#ddd4c8"/><path d="M62 45v375m476-375v375" stroke="#d4c8b8" stroke-width="4"/><rect x="114" y="76" width="166" height="220" fill="#fff"/><rect x="131" y="94" width="132" height="184" fill="#d8c4a6"/><circle cx="198" cy="156" r="43" fill="#a8a5ba"/><path d="M131 250c32-47 72-66 132-31v59H131v-28Z" fill="#786c7d"/><rect x="322" y="96" width="160" height="194" fill="#f8f4eb"/><path d="m336 248 44-82 26 42 24-66 41 106H336Z" fill="#b98b77"/><path d="M0 344h600v76H0z" fill="#d1c4b2"/><path d="M280 0v48m40-48v48" stroke="#f7f1e8" stroke-width="3"/>',
  },
  notebook: {
    viewBox: "0 0 600 420",
    inner:
      '<rect width="600" height="420" fill="#e9e3ef"/><path d="M0 322 212 185l101 58 166-152 121 72v257H0V322Z" fill="#c7bad7"/><path d="M104 0h1v420m60-420v420" stroke="#fff" stroke-opacity=".55" stroke-width="3"/><g transform="rotate(-8 310 220)"><rect x="193" y="79" width="244" height="286" rx="8" fill="#fffaf0"/><rect x="218" y="109" width="105" height="8" rx="4" fill="#967bb4"/><rect x="218" y="134" width="188" height="4" rx="2" fill="#d8d0de"/><rect x="218" y="150" width="161" height="4" rx="2" fill="#d8d0de"/><rect x="218" y="181" width="185" height="89" rx="5" fill="#eee7f1"/><path d="M231 251c27-39 44-43 63-24 16 16 23-34 44-34 18 0 22-16 51-34" stroke="#7451a1" stroke-width="4" stroke-linecap="round"/><rect x="218" y="291" width="153" height="4" rx="2" fill="#d8d0de"/><rect x="218" y="307" width="181" height="4" rx="2" fill="#d8d0de"/></g><circle cx="496" cy="91" r="31" fill="#e4c689"/>',
  },
  product: {
    viewBox: "0 0 760 470",
    inner:
      '<defs><linearGradient id="jp-pic-product-bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f2eafa"/><stop offset="1" stop-color="#e4edf5"/></linearGradient><linearGradient id="jp-pic-product-sun" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f3d7a9"/><stop offset="1" stop-color="#e7af8c"/></linearGradient></defs><rect width="760" height="470" fill="url(#jp-pic-product-bg)"/><circle cx="604" cy="93" r="53" fill="url(#jp-pic-product-sun)"/><path d="M0 344 172 243l106 56 148-149 159 142 96-78 79 55v201H0V344Z" fill="#b8b4d0"/><path d="m0 374 151-68 131 48 143-106 172 121 83-48 80 24v125H0V374Z" fill="#8d8cae"/><path d="M0 405h760v65H0z" fill="#d7c7b8"/><path d="M48 0h1v470M107 0h1v470" stroke="#fff" stroke-opacity=".3" stroke-width="2"/><g transform="translate(289 118)"><rect width="370" height="235" rx="9" fill="#fff" fill-opacity=".9" stroke="#fff" stroke-width="5"/><path d="M0 38h370" stroke="#e7e1ec"/><circle cx="20" cy="19" r="4" fill="#db9b9b"/><circle cx="34" cy="19" r="4" fill="#e9ca8b"/><circle cx="48" cy="19" r="4" fill="#9dbb9a"/><rect x="20" y="60" width="102" height="151" rx="6" fill="#f7f4fa"/><rect x="37" y="77" width="69" height="6" rx="3" fill="#b9a8cf"/><rect x="37" y="93" width="54" height="5" rx="2" fill="#ded8e5"/><rect x="37" y="121" width="65" height="45" rx="5" fill="#e7def0"/><path d="m41 155 17-14 11 8 12-17 17 21" stroke="#7954aa" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="143" y="60" width="207" height="13" rx="5" fill="#ece7f1"/><rect x="143" y="84" width="133" height="6" rx="3" fill="#d7d0df"/><path d="M149 186c30-16 39-31 65-27 23 4 36-39 61-30 23 8 34-22 61-34" stroke="#6830db" stroke-width="4" stroke-linecap="round"/><path d="M149 194c30-9 42 0 66-7 31-10 33-22 58-18 27 5 44-17 63-15" stroke="#76a6ac" stroke-width="3" stroke-linecap="round"/></g>',
  },
};
