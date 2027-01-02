// 插图像同一叠套色印刷品，深色描边，纸色高光。均留出纸边，可跨过题头下沿。
const glints = `
  <path d="M52 77q4 20 20 22-17 4-20 24-4-20-20-24 17-4 20-22Z" fill="#fffaf0"/>
  <path d="M327 132q3 16 17 18-13 3-17 19-3-15-16-19 13-2 16-18Z" fill="var(--paint-sunny)"/>
  <circle cx="304" cy="64" r="6" fill="#fffaf0"/>
  <path d="M45 179 32 198M327 189l15 13M70 49 55 38" stroke="var(--paint-contrast)" stroke-width="6" />
`;

export function panorama(drawing) {
  return `<svg class="print-scene" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 250"
      aria-hidden="true" focusable="false" stroke-linejoin="round" stroke-linecap="round">
    <path d="M26 158C0 52 379 33 357 114S72 239 83 63" fill="none"
      stroke="var(--paint-contrast)" stroke-width="2" opacity=".38" stroke-dasharray="8 10"/>
    <g fill="none">${glints}</g>
    <g stroke="var(--paint-ink)" stroke-width="4.5" fill="#fffaf0">${drawing}</g>
  </svg>`;
}

export const highFive = `
  <path stroke="none" fill="var(--paint-sunny)" d="M152 56 98 35l31 48-32 14 49 22-7 27 74-11
    32 22 4-33 52-24-30-17 20-54-57 30-17-46-24 37-24-28Z"/>
  <g fill="none" stroke="var(--paint-ink)" stroke-width="6">
    <path d="M192 45v-20M176 50l-11-14M207 49l10-14"/>
  </g>
  <g transform="rotate(-8 130 130)">
    <path fill="#ffbd83" d="m62 181 54-46c9-8 11-15 12-24l4-25c1-9 12-10 14-1l2 14 26-33
       c6-8 16 0 11 8l-10 15 14-14c7-7 15 1 10 8l-14 18 12-10c6-5 12 2 7 9l-15 20
       c5-5 15-2 10 6-21 28-36 29-45 34l-44 55Z"/>
    <path fill="none" d="M148 99q13 11 3 26m24-36-8 11m18 1-8 9m12 10-5 5"/>
    <path fill="var(--paint-ink)" d="M50 170 107 135q36 17 44 48l-41 53-55-17Z"/>
    <path d="M89 146q38 18 47 55l-11 13q-11-41-51-58Zm-34 23q39 15 52 62l-15-5q-12-33-39-43Z"/>
  </g>
  <g transform="rotate(8 257 142)">
    <path fill="#f48b59" d="m299 169-31-32q-16-13-17-32l-3-21c0-10-12-10-14-2l-3 16-26-36
       c-6-8-16-1-11 8l11 16-13-14c-7-7-15 0-10 8l13 18-10-9c-7-5-13 3-8 10l14 18
       c-7-6-15 0-9 8q19 25 46 35l34 50Z"/>
    <path fill="none" d="M231 98q-13 10-4 27m-22-39 8 11m-18 1 9 10m-13 9 6 6"/>
    <path fill="var(--paint-accent)" d="m228 178 37-44 62 38-13 44-51 18Z"/>
    <path d="M217 174q9-30 43-46l20 15q-37 17-50 49Z"/>
    <path fill="none" d="M255 205q14-24 35-35m-23 47q13-18 32-28"/>
  </g>
`;

export const trophy = `
  <g transform="rotate(9 186 128)">
    <path fill="var(--paint-accent)" d="M119 69Q55 56 95 118q20 27 61 17l-8-15q-40 2-46-27
      q-3-13 19-7Zm136 0q67-14 26 49-20 27-60 17l7-15q41 2 47-27 3-13-20-7Z"/>
    <path fill="var(--paint-sunny)" d="M173 139q5 45-23 49v13h77v-13q-30-6-24-50Z"/>
    <path fill="var(--paint-sunny)" d="M115 53q7 104 73 106 66-2 73-106Z"/>
    <path d="M160 147q69 8 76-93h24q-6 106-73 104-16 0-27-11Z" fill="var(--paint-accent)" stroke="none"/>
    <path d="M115 53q7 104 73 106 66-2 73-106" fill="none"/>
    <rect x="104" y="40" width="168" height="23" rx="10" fill="var(--paint-sunny)"/>
    <path d="M120 49h71M137 78q4 25 17 40" fill="none" stroke="white" stroke-width="7"/>
    <path d="m189 76 10 18 20 3-15 15 3 20-18-10-19 10 4-20-15-15 21-3Z"/>
    <path d="M136 196h102l10 27H126Z" fill="var(--paint-ink)"/>
    <path d="M163 205h48" stroke="var(--paint-sunny)" stroke-width="7"/>
  </g>
  <path d="M77 155q23 30 4 54l-22 5 3-23q18-6 15-36ZM273 148q-10 13 1 29l22 16-5-25Z"
    fill="var(--paint-accent)"/>
  <path d="M116 12l-14 12m187 12-13-15" stroke="#fffaf0" stroke-width="8"/>
`;

export const message = `
  <g transform="rotate(-11 180 136)">
    <path d="m81 103 96-72q8-6 18 0l95 72v110H81Z" fill="var(--paint-accent)"/>
    <g transform="rotate(17 173 124)">
      <rect x="124" y="46" width="138" height="132" rx="8"/>
      <path d="M147 99h83m-83 15h63" fill="none"/>
      <path d="M193 87c-54-29-4-43 0-25 7-19 53-4 0 25Z" fill="var(--paint-accent)"/>
    </g>
    <path d="M81 103 185 167 290 103V209q0 9-10 9H91q-10 0-10-9Z" fill="var(--paint-sunny)"/>
    <path d="m84 207 85-56q15-10 31 0l87 56" fill="none"/>
    <path d="m89 118 48 30" stroke="white" stroke-width="7"/>
    <circle cx="185" cy="161" r="24" fill="var(--paint-accent)"/>
    <path d="m172 161 9 8 16-17" fill="none" stroke="white" stroke-width="6"/>
  </g>
  <path d="M31 46q22-1 51 18m-67 7q24-3 53 10" stroke="#fffaf0" fill="none" stroke-width="7"/>
  <path d="M279 89q14-40 76-52l-27 59-8-22-20 22-13-7Z"/>
  <path d="m353 39-33 35-26-3" fill="none"/>
`;

export const identity = `<svg class="print-id" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 132 122"
    stroke="var(--paint-ink)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"
    aria-hidden="true" focusable="false">
  <g transform="rotate(-11 62 65)">
    <rect x="12" y="33" width="105" height="77" rx="9" fill="var(--paint-highlight)"/>
    <rect x="15" y="27" width="105" height="77" rx="9" fill="#fffaf0"/>
    <rect x="26" y="43" width="44" height="47" rx="3" fill="var(--paint-tint)"/>
    <circle cx="48" cy="60" r="10" fill="var(--paint-accent)"/>
    <path d="M33 88c1-22 29-22 30 0Z" fill="var(--paint-accent)"/>
    <path d="M80 56h28M80 67h22M80 78h12"/>
    <path d="M58 32V19h21v13q-10 6-21 0Z" fill="var(--paint-ink)"/>
    <path d="M66 18 57 3m16 15L83 3" stroke="var(--paint-primary)" stroke-width="7"/>
  </g>
  <path d="M107 75q3 16 18 19-14 2-18 17-4-15-18-17 15-3 18-19Z" fill="var(--paint-highlight)"/>
</svg>`;
