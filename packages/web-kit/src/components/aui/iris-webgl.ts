/** WebGL 着色器与调色。渲染时序由 iris-motion 负责。 */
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

const RES = 0.35; // drawn at about a third of its size – the blur hides it and every frame costs a tenth
export const IRIS_COLORS = [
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

function linkGradient(gl: WebGLRenderingContext) {
  const shader = (type: number, src: string) => {
    const shaderObject = gl.createShader(type)!;
    gl.shaderSource(shaderObject, src);
    gl.compileShader(shaderObject);
    return shaderObject;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  return program;
}

function gradientUniforms(gl: WebGLRenderingContext, program: WebGLProgram) {
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  return {
    res: uniform("uRes"),
    phase: uniform("uPhase"),
    gain: uniform("uGain"),
    tilt: uniform("uTilt"),
    fade: uniform("uFade"),
    strength: uniform("uStrength"),
    dither: uniform("uDither"),
    colors: [0, 1, 2, 3, 4].map((i) => uniform("uC" + i)),
  };
}

export function prepareGradient(element: HTMLDivElement) {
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
  element.insertBefore(canvas, element.querySelector(".ui-irg-content"));
  const program = linkGradient(gl);
  if (!program) {
    canvas.remove();
    return;
  }
  return { element, canvas, gl, uniforms: gradientUniforms(gl, program) };
}

type GradientContext = NonNullable<ReturnType<typeof prepareGradient>>;

function samplePixels(pixels: Uint8Array, width: number, height: number, paper: number[]) {
  const base = paper.map((v) => v * 255);
  let left = 0,
    right = 0,
    leftCount = 0,
    rightCount = 0;
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      const i = (y * width + x) * 4;
      const contrast =
        (Math.abs(pixels[i] - base[0]) +
          Math.abs(pixels[i + 1] - base[1]) +
          Math.abs(pixels[i + 2] - base[2])) /
        765;
      if (x < width / 2) {
        left += contrast;
        leftCount++;
      } else {
        right += contrast;
        rightCount++;
      }
    }
  }
  left /= leftCount || 1;
  right /= rightCount || 1;
  return { amount: (left + right) / 2, left, right };
}

export class GradientRenderer {
  private paper: [number, number, number] = [1, 1, 1];
  private pixels = new Uint8Array(0);

  constructor(
    readonly context: GradientContext,
    private readonly fade: number,
    private readonly intensity: number,
  ) {}

  resize() {
    const { canvas, gl } = this.context;
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 2) * RES;
    canvas.width = Math.max(2, Math.round(rect.width * scale));
    canvas.height = Math.max(2, Math.round(rect.height * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  // Colours come from CSS variables, so the stylesheet, dark mode and the colors prop decide them
  readColors() {
    const { element, gl, uniforms } = this.context;
    const styles = getComputedStyle(element);
    IRIS_COLORS.forEach((variable, i) => {
      const rgb = toRgb(styles.getPropertyValue(variable) || "#fff");
      if (i === 0) this.paper = rgb;
      gl.uniform3fv(uniforms.colors[i], rgb);
    });
  }

  draw(phase: number, gain: number, tilt: number, frame: number) {
    const { gl, uniforms, canvas } = this.context;
    gl.uniform2f(uniforms.res, canvas.width, canvas.height);
    gl.uniform1f(uniforms.phase, phase);
    gl.uniform1f(uniforms.gain, gain);
    gl.uniform1f(uniforms.tilt, tilt);
    gl.uniform1f(uniforms.fade, this.fade);
    gl.uniform1f(uniforms.strength, Math.max(0, Math.min(1, this.intensity)));
    gl.uniform1f(uniforms.dither, frame % 97);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // How much colour shows in the lower 70 % (the top fades anyway), and on each half – every 4th pixel is plenty
  measure() {
    const { canvas, gl } = this.context;
    const width = canvas.width;
    const height = Math.max(1, Math.round(canvas.height * 0.7));
    if (this.pixels.length !== width * height * 4) this.pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, this.pixels);
    return samplePixels(this.pixels, width, height, this.paper);
  }
}
