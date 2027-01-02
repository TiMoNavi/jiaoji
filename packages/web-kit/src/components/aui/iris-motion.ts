import { GradientRenderer, prepareGradient } from "./iris-webgl";

const TAU = Math.PI * 2;

class GradientMotion {
  private target = 0;
  private gain = 1;
  private tilt = 0;
  private elapsed = 0;
  private last = 0;
  private drawn = 0;
  private frames = 0;
  private raf = 0;
  private visible = false;

  constructor(
    private readonly renderer: GradientRenderer,
    private readonly speed: number,
    private readonly still: boolean,
  ) {}

  // The average over one whole loop is what the regulator holds on to
  private calibrate() {
    let sum = 0;
    for (let i = 0; i < 24; i++) {
      this.renderer.draw((i / 24) * TAU, 1, 0, i);
      sum += this.renderer.measure().amount;
    }
    this.target = sum / 24;
  }

  private regulate() {
    const measurement = this.renderer.measure();
    const amount = Math.max(measurement.amount, 0.005);
    this.gain = Math.max(0.7, Math.min(1.4, this.gain * (1 + (this.target / amount - 1) * 0.5)));
    this.tilt = Math.max(
      -0.9,
      Math.min(0.9, this.tilt - ((measurement.right - measurement.left) / amount) * 0.5),
    );
  }

  // A still frame, settled by the regulator, for reduced motion, speed 0 and every resize or theme change while paused
  private settle() {
    const phase = this.speed > 0 ? (this.elapsed / this.speed) * TAU : 0;
    for (let i = 0; i < 12; i++) {
      this.renderer.draw(phase, this.gain, this.tilt, i);
      this.regulate();
    }
    this.renderer.draw(phase, this.gain, this.tilt, 0);
    this.renderer.context.element.setAttribute("data-ready", "");
  }

  private restart() {
    this.renderer.resize();
    this.renderer.readColors();
    this.calibrate();
    this.gain = 1;
    this.tilt = 0;
    this.settle();
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    // Slow and blurred – 30 frames a second look the same as 60
    if (now - this.drawn < 32) return;
    this.elapsed += this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.drawn = now;
    this.frames++;
    this.renderer.draw((this.elapsed / this.speed) * TAU, this.gain, this.tilt, this.frames);
    if (this.frames % 3 === 0) this.regulate();
  };

  private play() {
    cancelAnimationFrame(this.raf);
    this.last = 0;
    if (this.visible && !this.still) this.raf = requestAnimationFrame(this.tick);
  }

  private observeSize() {
    const { canvas } = this.renderer.context;
    let sized = false;
    const observer = new ResizeObserver(() => {
      if (!sized) {
        sized = true;
        return;
      } // the first call is the size this.restart() already used
      this.renderer.resize();
      if (this.still || !this.visible) this.settle();
    });
    observer.observe(canvas);
    return observer;
  }

  private observeTheme() {
    // Dark mode switches on <html> or <body>: read the colours again
    const observer = new MutationObserver(() => {
      this.restart();
      this.play();
    });
    for (const node of [document.documentElement, document.body]) {
      observer.observe(node, {
        attributes: true,
        attributeFilter: ["class", "data-theme", "style"],
      });
    }
    return observer;
  }

  private observeVisibility() {
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "undefined") {
      this.visible = true;
      this.play();
    } else {
      observer = new IntersectionObserver(([e]) => {
        this.visible = e.isIntersecting;
        this.play();
      });
      observer.observe(this.renderer.context.element);
    }
    return observer;
  }

  attach() {
    const { element, gl, canvas } = this.renderer.context;
    this.restart();
    const size = this.observeSize();
    const theme = this.observeTheme();
    const visibility = this.observeVisibility();

    return () => {
      cancelAnimationFrame(this.raf);
      visibility?.disconnect();
      size.disconnect();
      theme.disconnect();
      element.removeAttribute("data-ready");
      // Browsers allow only a handful of WebGL contexts – give this one back right away
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    };
  }
}

export function animateGradient(
  element: HTMLDivElement,
  speed: number,
  fade: number,
  intensity: number,
) {
  const context = prepareGradient(element);
  if (!context) return;
  const renderer = new GradientRenderer(context, fade, intensity);
  const still = speed <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return new GradientMotion(renderer, speed, still).attach();
}
