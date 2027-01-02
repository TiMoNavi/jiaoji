import { book, kite, microphone, record, rocket, voices } from "./scenes.mjs";
import { highFive, message, trophy } from "./illustrations.mjs";

import scenes from "./artwork.json" with { type: "json" };

const illustrations = { book, kite, microphone, record, rocket, voices };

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
  const drawing = {
    home: illustrations[scene.drawing],
    team: highFive,
    contest: trophy,
    inbox: message,
  };
  return { colors, drawing: drawing[surface] };
}
