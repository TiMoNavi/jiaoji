import { Artwork, Platform, type ArtProps } from "../../outcomes/artwork";

function Branches({ id }: ArtProps) {
  return (
    <>
      <defs>
        <path id={id + "-branch"} d="M0 0C-14-3-27-15-29-33C-10-28-2-15 0 0" />
        <g id={id + "-laurel"}>
          <path d="M110 218Q48 174 75 87" fill="none" stroke="#7753df" strokeWidth="3" />
          {[
            ["translate(69 117) rotate(24) scale(.73)", "#9d8bf9"],
            ["translate(68 144) rotate(7) scale(.75)", "#8565e8"],
            ["translate(76 171) rotate(-15) scale(.82)", "#9d88f5"],
            ["translate(91 196) rotate(-21) scale(.79)", "#8964ed"],
            ["translate(69 126) rotate(78) scale(.68)", "#bbadff"],
            ["translate(71 153) rotate(84) scale(.65)", "#a592ff"],
            ["translate(83 182) rotate(54) scale(.77)", "#7953db"],
            ["translate(100 206) rotate(53) scale(.71)", "#a283f3"],
          ].map(([transform, fill]) => (
            <use key={transform} href={"#" + id + "-branch"} transform={transform} fill={fill} />
          ))}{" "}
        </g>
        <g id={id + "-handle"} strokeLinecap="round" fill="none">
          <path d="M141 85Q99 56 104 97Q111 143 165 150" stroke="#d57d27" strokeWidth="15" />
          <path
            d="M141 82Q99 53 104 94Q111 140 165 147"
            stroke={"url(#" + id + "-gold)"}
            strokeWidth="12"
          />
          <path d="M122 71Q97 64 103 95" stroke="#fff4a7" strokeWidth="3" />
        </g>
      </defs>
    </>
  );
}

function Stage({ id }: ArtProps) {
  return (
    <>
      {" "}
      <ellipse cx="200" cy="142" rx="200" ry="153" fill={"url(#" + id + "-glow)"} />
      <Platform id={id} />
      <use href={"#" + id + "-laurel"} />
      <use href={"#" + id + "-laurel"} transform="translate(400) scale(-1 1)" />
      <use href={"#" + id + "-handle"} />
      <use href={"#" + id + "-handle"} transform="translate(400) scale(-1 1)" />
    </>
  );
}

function Base({ id }: ArtProps) {
  return (
    <>
      {" "}
      <path
        d="M137 213Q137 207 200 207Q263 207 263 213V238Q263 248 200 248Q137 248 137 238Z"
        fill={"url(#" + id + "-ink)"}
      />
      <ellipse cx="200" cy="213" rx="63" ry="8" fill="#9577ff" />
      <rect x="170" y="225" width="60" height="15" rx="3" fill={"url(#" + id + "-gold)"} />
      <path
        d="M185 154H215V178Q215 199 245 205V212Q194 220 155 212V205Q185 200 185 178Z"
        fill={"url(#" + id + "-gold)"}
      />
      <path d="M163 205Q200 209 237 205" fill="none" stroke="#fffbcb" strokeWidth="2.5" />
      <rect x="182" y="170" width="36" height="10" rx="5" fill={"url(#" + id + "-gold)"} />
    </>
  );
}

function Cup({ id }: ArtProps) {
  return (
    <>
      {" "}
      <path
        d="M122 57H278Q272 147 218 165Q200 172 182 165Q128 147 122 57"
        fill={"url(#" + id + "-gold)"}
      />
      <path d="M128 63Q138 151 201 167Q146 167 125 88Z" fill="#e59b32" opacity=".5" />
      <path
        d="M149 81Q150 110 166 130"
        fill="none"
        stroke="#fffbd9"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <ellipse cx="200" cy="58" rx="81" ry="14" fill="#fff4b2" />
      <ellipse cx="200" cy="57" rx="75" ry="10" fill="#de8123" />
      <ellipse cx="200" cy="60" rx="67" ry="7" fill={"url(#" + id + "-honey)"} />
    </>
  );
}

function Details({ id }: ArtProps) {
  return (
    <>
      {" "}
      <use href={"#" + id + "-star"} transform="translate(201 117) scale(1.25)" fill="#d78420" />
      <use href={"#" + id + "-star"} transform="translate(201 113) scale(1.2)" fill="#fffaf0" />
      <use href={"#" + id + "-spark"} transform="translate(110 52) scale(1.35)" fill="white" />
      <use href={"#" + id + "-spark"} transform="translate(291 43) scale(1)" fill="#5b3df5" />
      <use href={"#" + id + "-spark"} transform="translate(333 58) scale(0.63)" fill="white" />
      <use href={"#" + id + "-spark"} transform="translate(85 212) scale(0.7)" fill="white" />
      <use href={"#" + id + "-spark"} transform="translate(257 90) scale(0.65)" fill="white" />
      <use href={"#" + id + "-spark"} transform="translate(285 186) scale(1)" fill="white" />
      <circle cx="165" cy="23" r="5" fill="#d9f85f" />
      <circle cx="250" cy="26" r="4" fill="#fff" />
    </>
  );
}

export function Trophy() {
  return (
    <Artwork>
      {(id) => (
        <>
          <Branches id={id} />
          <Stage id={id} />
          <Base id={id} />
          <Cup id={id} />
          <Details id={id} />
        </>
      )}
    </Artwork>
  );
}
