import { Artwork, type ArtProps } from "../../outcomes/artwork";

function Orbit({ id }: ArtProps) {
  return (
    <>
      {" "}
      <ellipse cx="197" cy="137" rx="198" ry="151" fill={"url(#" + id + "-glow)"} />
      <ellipse cx="200" cy="263" rx="118" ry="16" fill={"url(#" + id + "-shadow)"} />
      <ellipse
        cx="200"
        cy="142"
        rx="181"
        ry="48"
        transform="rotate(-18 200 142)"
        stroke="#6e47ec"
        strokeOpacity=".35"
        fill="none"
        strokeWidth="2"
      />
      <ellipse
        cx="200"
        cy="140"
        rx="160"
        ry="54"
        transform="rotate(25 200 140)"
        stroke="white"
        fill="none"
        strokeWidth="2"
      />
    </>
  );
}

function Rim({ id }: ArtProps) {
  return (
    <>
      {" "}
      <g transform="translate(200 133) rotate(-12)">
        {" "}
        <circle cy="12" r="106" fill={"url(#" + id + "-ink)"} />
        <circle cy="7" r="106" fill={"url(#" + id + "-violet)"} />
        <circle r="106" fill={"url(#" + id + "-holo)"} stroke="white" strokeWidth="2" />
        <circle
          r="98"
          stroke="#9b7ef3"
          strokeWidth="4"
          strokeDasharray="1.1 7"
          fill="none"
          opacity=".65"
        />
        <circle r="91" fill={"url(#" + id + "-ink)"} stroke="white" strokeWidth="2.5" />
        <circle cy="3" r="88" fill={"url(#" + id + "-violet)"} />
      </g>
    </>
  );
}

function Seal({ id }: ArtProps) {
  return (
    <>
      {" "}
      <g transform="translate(200 133) rotate(-12)">
        {" "}
        <path
          d="M-85-14A86 86 0 0 1 72-47Q-10-52-74 44A80 80 0 0 1-85-14"
          fill="#fff"
          opacity=".12"
        />
        <path
          d="M-75 0A75 75 0 0 1 75 0M-71 24A75 75 0 0 0 71 24"
          stroke="#fff"
          strokeOpacity=".42"
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
        />
        <g fill="none" strokeWidth="23" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-40 4-13 33 47-23" stroke="#331699" opacity=".75" />
          <path d="M-40-3-13 26 47-30" stroke={"url(#" + id + "-leaf)"} />
        </g>
        <path
          d="M-44-7-14 24"
          stroke="white"
          strokeWidth="2.5"
          strokeLinecap="round"
          opacity=".8"
        />
        <use href={"#" + id + "-spark"} transform="translate(-31 -45) scale(0.48)" fill="white" />{" "}
        <use href={"#" + id + "-spark"} transform="translate(38 37) scale(0.6)" fill="white" />
      </g>
    </>
  );
}

function Flares({ id }: ArtProps) {
  return (
    <>
      {" "}
      <path
        d="M31 194C40 233 175 203 245 181C318 158 382 115 372 87"
        stroke="white"
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="78" cy="208" r="8" fill="#5b3df5" />
      <circle cx="317" cy="150" r="11" fill={"url(#" + id + "-leaf)"} />
      <circle cx="345" cy="60" r="5" fill="white" />
      <use href={"#" + id + "-spark"} transform="translate(70 82) scale(1.35)" fill="#5b3df5" />
      <use href={"#" + id + "-spark"} transform="translate(92 55) scale(0.62)" fill="white" />
      <use href={"#" + id + "-spark"} transform="translate(310 54) scale(1.42)" fill="white" />
      <use href={"#" + id + "-spark"} transform="translate(333 222) scale(0.83)" fill="#7440e1" />
      <use href={"#" + id + "-spark"} transform="translate(113 237) scale(0.52)" fill="#6b42ea" />
    </>
  );
}

export function Arrival() {
  return (
    <Artwork>
      {(id) => (
        <>
          <Orbit id={id} />
          <Rim id={id} />
          <Seal id={id} />
          <Flares id={id} />
        </>
      )}
    </Artwork>
  );
}
