import { book, kite, microphone, record, rocket, voices } from "./scenes.mjs";
import { highFive, message, trophy } from "./illustrations.mjs";

// 评审专用的六种场景。只沿用模板的场景键，不改已发布的美术或海报。
const scenes = {
  "scene-contest": {
    drawing: rocket,
    tide: ["#3048d0", "#ff873d", "#ffdb68"],
    apricot: ["#ff9659", "#e44827", "#ffda68"],
  },
  "scene-casual": {
    drawing: record,
    tide: ["#00685e", "#ffa674", "#ffe074"],
    apricot: ["#ffc170", "#087369", "#ff7451"],
  },
  "scene-forum": {
    drawing: voices,
    tide: ["#25368c", "#8be0ff", "#ffb974"],
    apricot: ["#ffb995", "#177870", "#ffed96"],
  },
  "scene-talk": {
    drawing: microphone,
    tide: ["#8b315e", "#ffa78a", "#ffe77f"],
    apricot: ["#ffad9e", "#c9382a", "#ffead3"],
  },
  "scene-course": {
    drawing: book,
    tide: ["#28538c", "#82e4c6", "#ffb263"],
    apricot: ["#ffe084", "#ed5c37", "#6fd3b6"],
  },
  "scene-other": {
    drawing: kite,
    tide: ["#5334ad", "#ffb04e", "#ffafb8"],
    apricot: ["#fdb28c", "#006961", "#ffdd7f"],
  },
};

const palettes = {
  tide: {
    paper: "#ffffff",
    ink: "#121f40",
    body: "#2b3b5a",
    muted: "#515f78",
    primary: "#2843c9",
    tint: "#eaf0ff",
    rail: "#14224c",
    active: "#354fd1",
    contrast: "#fffef8",
    highlight: "#ffb354",
    border: "#dbe1f0",
    marker: "#b6420a",
  },
  apricot: {
    paper: "#fffdf8",
    ink: "#122e30",
    body: "#253f40",
    muted: "#526463",
    primary: "#b73917",
    tint: "#ffebd6",
    rail: "#0e393a",
    active: "#116661",
    contrast: "#142f32",
    highlight: "#ffb375",
    border: "#e7dfd2",
    marker: "#04635d",
  },
};

export function materials({ palette, art, surface }) {
  const scene = scenes[art.scene] ?? scenes["scene-other"];
  const [banner, accent, sunny] = scene[palette];
  const colors = { ...palettes[palette], banner, accent, sunny };
  const drawing = { home: scene.drawing, team: highFive, contest: trophy, inbox: message };
  return { colors, drawing: drawing[surface] };
}
