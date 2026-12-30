import { Artwork, Platform, type ArtProps } from "../../outcomes/artwork";

function Stage({ id }: ArtProps) {
  return (
    <>
      {" "}
      <ellipse cx="200" cy="152" rx="193" ry="149" fill={"url(#" + id + "-glow)"} />
      <Platform id={id} />
      <g fill="none" strokeWidth="4.5" strokeLinecap="round">
        <path
          d="M70 174Q25 123 70 120C92 119 83 145 69 125Q48 100 83 78"
          stroke={"url(#" + id + "-berry)"}
        />
        <path
          d="M317 193Q370 157 346 135Q334 125 333 140Q331 157 354 141L381 112"
          stroke="#7a54ef"
        />
        <path d="M104 190Q81 168 62 191M304 70L318 51M106 57L94 31" stroke="#fff" strokeWidth="5" />
        <path d="M310 203L325 213M53 62L69 78M341 82L364 67" stroke="#ef5886" strokeWidth="8" />
        <path d="M99 145L110 133M286 120L294 133M131 39L141 34" stroke="#7753eb" strokeWidth="7" />
      </g>
    </>
  );
}

function Opening({ id }: ArtProps) {
  return (
    <>
      {" "}
      <path d="M112 142L197 125L286 144L204 178Z" fill="#432194" />
      <path d="M112 142L197 125L204 178Z" fill="#6841ce" />
      <ellipse cx="201" cy="145" rx="95" ry="57" fill={"url(#" + id + "-glow)"} />
      <g transform="translate(185 126) rotate(-14)">
        <use href={"#" + id + "-star"} fill={"url(#" + id + "-honey)"} />
      </g>
      <use href={"#" + id + "-star"} transform="translate(230 135) scale(0.87)" fill="#ff6da8" />
      <use href={"#" + id + "-spark"} transform="translate(146 124) scale(0.72)" fill="white" />
    </>
  );
}

function Box({ id }: ArtProps) {
  return (
    <>
      {" "}
      <path
        d="M112 142L204 166L286 144V218Q286 224 279 226L207 248Q203 249 199 248L119 225Q112 223 112 217Z"
        fill={"url(#" + id + "-violet)"}
      />
      <path d="M204 166L286 144V218Q286 224 279 226L207 248H204Z" fill={"url(#" + id + "-ink)"} />
      <path
        d="M112 142L204 166L286 144"
        stroke="white"
        strokeOpacity=".7"
        strokeWidth="2"
        fill="none"
      />
      <path d="M145 151L166 156V238L145 232Z" fill={"url(#" + id + "-leaf)"} />
      <path d="M234 158L254 153V234L234 240Z" fill="#c4e54d" />
      <path
        d="M116 149V216Q116 221 121 221L136 225"
        fill="none"
        stroke="#b7aeff"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  );
}

function Lid({ id }: ArtProps) {
  return (
    <>
      {" "}
      <g transform="rotate(12 205 75)">
        <path d="M115 78L203 54L295 77L204 102Z" fill={"url(#" + id + "-holo)"} />
        <path d="M115 78L204 102V125L115 101Z" fill={"url(#" + id + "-violet)"} />
        <path d="M204 102L295 77V100L204 125Z" fill={"url(#" + id + "-ink)"} />
        <path d="M148 110V87L237 62L259 68L170 93V116Z" fill={"url(#" + id + "-leaf)"} />
        <path d="M237 116V93L151 68L173 62L259 86V110Z" fill={"url(#" + id + "-leaf)"} />
        <path
          d="M196 77Q123 80 142 36Q159 2 204 71Q246 3 266 38Q279 78 209 78Z"
          fill={"url(#" + id + "-berry)"}
        />
        <path
          d="M195 69Q151 64 153 45Q157 29 195 69M214 69Q251 30 255 45Q259 61 214 69"
          fill="#ad2e72"
        />
        <path
          d="M204 76Q170 81 160 98L159 84L145 82Q160 68 203 73Q242 70 266 85L252 88L251 100Q235 84 204 76"
          fill="#ff73ac"
        />
        <rect x="191" y="60" width="27" height="23" rx="8" fill={"url(#" + id + "-berry)"} />
      </g>
    </>
  );
}

function Confetti({ id }: ArtProps) {
  return (
    <>
      {" "}
      <use href={"#" + id + "-spark"} transform="translate(77 45) scale(1.2)" fill="white" />
      <use href={"#" + id + "-star"} transform="translate(304 85) scale(1.35)" fill="#ffe168" />
      <use href={"#" + id + "-spark"} transform="translate(338 182) scale(1.3)" fill="white" />
      <use href={"#" + id + "-star"} transform="translate(83 194) scale(1.12)" fill="#ffb731" />
      <use href={"#" + id + "-spark"} transform="translate(309 154) scale(0.65)" fill="#8b58f0" />
      <use href={"#" + id + "-spark"} transform="translate(133 174) scale(0.55)" fill="white" />
    </>
  );
}

export function Reveal() {
  return (
    <Artwork>
      {(id) => (
        <>
          <Stage id={id} />
          <Opening id={id} />
          <Box id={id} />
          <Lid id={id} />
          <Confetti id={id} />
        </>
      )}
    </Artwork>
  );
}
