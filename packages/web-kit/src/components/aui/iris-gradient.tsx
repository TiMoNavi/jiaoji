"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/*
 * Iris Gradient – a soft, dreamy backdrop of warped colour drawn live in WebGL, in a single self-contained file.
 * Noise is warped twice into soft folded bands, coloured with five tones (paper, light, mid, deep, accent),
 * rendered at a third of the size and blurred, and faded into the paper colour towards the top.
 * Every moving offset travels on a small closed orbit, so one loop always returns to where it started and the
 * field never drifts into an uneven corner. A small regulator keeps the colour evenly spread: it measures how much
 * colour shows, and how it splits left and right, and nudges the strength back towards the loop's average.
 * Runs only while on screen; prefers-reduced-motion and speed 0 keep a still frame; without WebGL a CSS gradient
 * in the same colours stands in.
 */

export type IrisGradientProps = {
  /** Content rendered above the gradient */
  children?: ReactNode;
  /** Own colours: [paper, light, mid, deep, accent] – paper should match the background */
  colors?: [string, string, string, string, string];
  /** Seconds per loop; 0 keeps a still frame */
  speed?: number;
  /** How strongly the colour fades into the paper towards the top, 0–1 */
  fade?: number;
  /** How strong the colour is, 0–1 */
  intensity?: number;
  className?: string;
  style?: CSSProperties;
};

/* ---------- Shader ---------- */

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uPhase, uGain, uTilt, uFade, uStrength, uDither;
uniform vec3 uC0, uC1, uC2, uC3, uC4;

float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
vec2 grad(vec2 i){ float h = hash(i)*6.2831853; return vec2(cos(h), sin(h)); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*f*(f*(f*6.-15.)+10.);
  float a = dot(grad(i), f), b = dot(grad(i+vec2(1,0)), f-vec2(1,0));
  float c = dot(grad(i+vec2(0,1)), f-vec2(0,1)), d = dot(grad(i+vec2(1,1)), f-vec2(1,1));
  return .5 + .7*mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
float fbm(vec2 p){
  float v = 0., a = .5;
  mat2 r = mat2(.8,.6,-.6,.8);
  for(int i=0;i<2;i++){ v += a*noise(p); p = r*p*2.02 + 17.; a *= .4; }
  return v/.7;
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  // where this gradient sits in the noise field – its own shapes
  vec2 p = (gl_FragCoord.xy - .5*uRes) / uRes.y * .75 + vec2(3.7, 1.9);
  float ph = uPhase;

  // a gentle swirl around a centre that circles near the middle
  vec2 c = vec2(sin(ph)*.25, cos(ph)*.18);
  float d = length(p-c);
  float ang = .5 * exp(-d*d*.6) * sin(ph+1.);
  p = c + mat2(cos(ang),-sin(ang),sin(ang),cos(ang)) * (p-c);

  // two levels of domain warping; each offset moves on a closed orbit
  vec2 o1 = .35*vec2(cos(ph), sin(ph));
  vec2 o2 = .35*vec2(sin(ph+1.3), cos(2.*ph)*.6);
  vec2 o3 = .35*vec2(cos(ph+2.1), sin(ph+.4));
  vec2 o4 = .35*vec2(sin(2.*ph+.7)*.6, cos(ph+3.));
  vec2 q = vec2(fbm(p + o1), fbm(p + vec2(5.2,1.3) + o2));
  vec2 r = vec2(fbm(p + 2.8*q + vec2(1.7,9.2) + o3), fbm(p + 2.8*q + vec2(8.3,2.8) + o4));
  float f = fbm(p + 2.8*r);

  float fc = smoothstep(0., 1., clamp((f-.5)*2.6 + .5 + (.45-uv.y)*.3, 0., 1.));
  float rc = smoothstep(0., 1., clamp((r.x-.5)*2.6 + .5, 0., 1.));

  // the ramp turns lighter again at the very top – no flat plateau of full colour
  vec3 col = uC0;
  col = mix(col, uC1, smoothstep(.12,.42, fc));
  col = mix(col, uC2, smoothstep(.38,.66, fc) * (1. - .35*smoothstep(.9,1.,fc)));
  col = mix(col, uC4, smoothstep(.5,.85, rc) * (1.-smoothstep(.55,.85,fc)) * .7);
  col = mix(col, uC3, smoothstep(.66,.84, fc) * (1. - .55*smoothstep(.9,1.,fc)) * .85);

  // soft paper-coloured creases where the warped field crosses an iso-line
  float crease = (1. - smoothstep(0., .13, abs(f - .52))) * smoothstep(.2,.6, fc*rc + .3);
  col = mix(col, uC0, crease * .9);

  // the regulator: scale the colour's distance from paper, leaning left or right
  col = clamp(uC0 + (col - uC0) * uStrength * uGain * (1. + (uv.x-.5)*uTilt), 0., 1.);

  col = mix(col, uC0, smoothstep(.3, .82, uv.y) * uFade);
  col += (hash(gl_FragCoord.xy + uDither) - .5) / 255.;
  gl_FragColor = vec4(col, 1.);
}`;

const TAU = Math.PI * 2;
const RES = 0.35; // drawn at about a third of its size – the blur hides it and every frame costs a tenth
const VARS = [
  "--ui-irg-paper",
  "--ui-irg-light",
  "--ui-irg-mid",
  "--ui-irg-deep",
  "--ui-irg-accent",
];

/** "#rrggbb" or "rgb(r, g, b)" → [0–1, 0–1, 0–1] */
function toRgb(value: string): [number, number, number] {
  const v = value.trim();
  if (v.startsWith("#")) {
    const h = v.length === 4 ? v.replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3") : v;
    return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
  }
  const m = v.match(/[\d.]+/g);
  return m ? [+m[0] / 255, +m[1] / 255, +m[2] / 255] : [1, 1, 1];
}

export function IrisGradient({
  children,
  colors,
  speed = 20,
  fade = 1,
  intensity = 0.75,
  className,
  style,
}: IrisGradientProps) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    // A fresh canvas per run: the old one's context is handed back on cleanup and can't be used again
    const canvas = document.createElement("canvas");
    canvas.className = "ui-irg-canvas";
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) return; // the CSS gradient underneath stays
    el.insertBefore(canvas, el.querySelector(".ui-irg-content"));

    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      canvas.remove();
      return;
    }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    const u = {
      res: U("uRes"),
      phase: U("uPhase"),
      gain: U("uGain"),
      tilt: U("uTilt"),
      fade: U("uFade"),
      strength: U("uStrength"),
      dither: U("uDither"),
      c: [0, 1, 2, 3, 4].map((i) => U("uC" + i)),
    };

    // Colours come from CSS variables, so the stylesheet, dark mode and the colors prop decide them
    let paper: [number, number, number] = [1, 1, 1];
    const readColors = () => {
      const cs = getComputedStyle(el);
      VARS.forEach((v, i) => {
        const rgb = toRgb(cs.getPropertyValue(v) || "#fff");
        if (i === 0) paper = rgb;
        gl.uniform3fv(u.c[i], rgb);
      });
    };

    const draw = (phase: number, gain: number, tilt: number, n: number) => {
      gl.uniform2f(u.res, canvas.width, canvas.height);
      gl.uniform1f(u.phase, phase);
      gl.uniform1f(u.gain, gain);
      gl.uniform1f(u.tilt, tilt);
      gl.uniform1f(u.fade, fade);
      gl.uniform1f(u.strength, Math.max(0, Math.min(1, intensity)));
      gl.uniform1f(u.dither, n % 97);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    // How much colour shows in the lower 70 % (the top fades anyway), and on each half – every 4th pixel is plenty
    let px = new Uint8Array(0);
    const measure = () => {
      const w = canvas.width;
      const h = Math.max(1, Math.round(canvas.height * 0.7));
      if (px.length !== w * h * 4) px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const p0 = paper.map((v) => v * 255);
      let left = 0,
        right = 0,
        nl = 0,
        nr = 0;
      for (let y = 0; y < h; y += 4) {
        for (let x = 0; x < w; x += 4) {
          const i = (y * w + x) * 4;
          const a =
            (Math.abs(px[i] - p0[0]) + Math.abs(px[i + 1] - p0[1]) + Math.abs(px[i + 2] - p0[2])) /
            765;
          if (x < w / 2) {
            left += a;
            nl++;
          } else {
            right += a;
            nr++;
          }
        }
      }
      left /= nl || 1;
      right /= nr || 1;
      return { amount: (left + right) / 2, left, right };
    };

    let target = 0;
    let gain = 1;
    let tilt = 0;
    // The average over one whole loop is what the regulator holds on to
    const calibrate = () => {
      let sum = 0;
      for (let i = 0; i < 24; i++) {
        draw((i / 24) * TAU, 1, 0, i);
        sum += measure().amount;
      }
      target = sum / 24;
    };
    const regulate = () => {
      const m = measure();
      const a = Math.max(m.amount, 0.005);
      gain = Math.max(0.7, Math.min(1.4, gain * (1 + (target / a - 1) * 0.5)));
      tilt = Math.max(-0.9, Math.min(0.9, tilt - ((m.right - m.left) / a) * 0.5));
    };

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 2) * RES;
      canvas.width = Math.max(2, Math.round(r.width * scale));
      canvas.height = Math.max(2, Math.round(r.height * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const still = speed <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let elapsed = 0;
    let last = 0;
    let drawn = 0;
    let frames = 0;
    let raf = 0;
    let visible = false;

    // A still frame, settled by the regulator, for reduced motion, speed 0 and every resize or theme change while paused
    const settle = () => {
      const phase = speed > 0 ? (elapsed / speed) * TAU : 0;
      for (let i = 0; i < 12; i++) {
        draw(phase, gain, tilt, i);
        regulate();
      }
      draw(phase, gain, tilt, 0);
      el.setAttribute("data-ready", "");
    };
    const restart = () => {
      resize();
      readColors();
      calibrate();
      gain = 1;
      tilt = 0;
      settle();
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      // Slow and blurred – 30 frames a second look the same as 60
      if (now - drawn < 32) return;
      elapsed += last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      drawn = now;
      frames++;
      draw((elapsed / speed) * TAU, gain, tilt, frames);
      if (frames % 3 === 0) regulate();
    };
    const play = () => {
      cancelAnimationFrame(raf);
      last = 0;
      if (visible && !still) raf = requestAnimationFrame(tick);
    };

    restart();

    let sized = false;
    const ro = new ResizeObserver(() => {
      if (!sized) {
        sized = true;
        return;
      } // the first call is the size restart() already used
      resize();
      if (still || !visible) settle();
    });
    ro.observe(canvas);

    // Dark mode switches on <html> or <body>: read the colours again
    const mo = new MutationObserver(() => {
      restart();
      play();
    });
    for (const node of [document.documentElement, document.body]) {
      mo.observe(node, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    }

    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "undefined") {
      visible = true;
      play();
    } else {
      io = new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        play();
      });
      io.observe(el);
    }

    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
      ro.disconnect();
      mo.disconnect();
      el.removeAttribute("data-ready");
      // Browsers allow only a handful of WebGL contexts – give this one back right away
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    };
    // colors changes the CSS variables – a fresh start reads them again
  }, [speed, fade, intensity, colors?.join()]);

  const own = colors
    ? (Object.fromEntries(VARS.map((v, i) => [v, colors[i]])) as CSSProperties)
    : undefined;

  return (
    <div
      ref={root}
      className={["ui-irg", className].filter(Boolean).join(" ")}
      style={{ ...own, ...style }}
    >
      {/* React 19 hoists this into <head> once, no matter how many instances render */}
      <style href="ui-iris-gradient" precedence="default">
        {css}
      </style>
      <div className="ui-irg-fallback" aria-hidden="true" />
      {/* The WebGL canvas is added here by the effect */}
      {children != null && <div className="ui-irg-content">{children}</div>}
    </div>
  );
}

/* ---------- Styles ---------- */

const css = /* css */ `
.ui-irg {
  position: relative;
  container-type: inline-size;
  overflow: hidden;
  isolation: isolate;
  background: var(--ui-irg-paper);
}
/* Colours: paper, light, mid, deep, accent */
.ui-irg { --ui-irg-paper: #f8f7ff; --ui-irg-light: #ddd7ff; --ui-irg-mid: #ac9df6; --ui-irg-deep: #6a50df; --ui-irg-accent: #f3b6e3; }
:where(.dark, [data-theme="dark"]) .ui-irg { --ui-irg-paper: #111113; --ui-irg-light: #1f1a3d; --ui-irg-mid: #6a52d6; --ui-irg-deep: #b3a4ff; --ui-irg-accent: #c1509f; }

/* Stands in until the first frame, and stays when WebGL is missing */
.ui-irg-fallback {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(72% 80% at 14% 100%, color-mix(in srgb, var(--ui-irg-mid) 70%, transparent), transparent 72%),
    radial-gradient(60% 72% at 86% 100%, color-mix(in srgb, var(--ui-irg-accent) 55%, transparent), transparent 74%),
    radial-gradient(40% 50% at 50% 100%, color-mix(in srgb, var(--ui-irg-deep) 35%, transparent), transparent 70%);
}
/* Bigger than the box, so the blur leaves no soft edge; the blur grows with the width */
.ui-irg-canvas {
  position: absolute;
  inset: -8%;
  width: 116%;
  height: 116%;
  display: block;
  filter: blur(clamp(5px, 1.7cqw, 22px));
  opacity: 0;
  transition: opacity 0.4s ease-out;
}
.ui-irg[data-ready] .ui-irg-canvas { opacity: 1; }
.ui-irg-content { position: relative; z-index: 1; height: 100%; }

@media (prefers-reduced-motion: reduce) {
  .ui-irg-canvas { transition: none; }
}
`;
