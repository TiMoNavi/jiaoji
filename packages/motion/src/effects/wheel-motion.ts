// 动效来源：references/homepage/components/effects/model-wheel.tsx.
export const ROW = 44;
const STEP = 20; // degrees between two rows on the drum
const RADIUS = ROW / 2 / Math.tan(((STEP / 2) * Math.PI) / 180);
const VISIBLE = 4; // rows above and below the middle that are drawn

export type WheelRows = { current: (HTMLDivElement | null)[] };
type Drag = { y: number; offset: number; t: number };

export class WheelMotion {
  private velocity = 0;
  private target = 0;
  private stiffness = 0;
  private damping = 0;
  private frame = 0;
  private last = 0;
  private timer = 0;
  private visible = false;
  private hovered = false;
  private drag: Drag | null = null;
  private still = false;

  constructor(
    private readonly element: HTMLDivElement,
    private readonly rows: WheelRows,
    private readonly count: number,
    private readonly hold: number,
    public offset: number,
  ) {}

  attach(paused: boolean) {
    this.place();
    if (paused) return;
    this.still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.addEventListener("visibilitychange", this.onVisibility);
    const observer = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? false;
      if (this.visible) this.schedule();
      else this.stop();
    });
    observer.observe(this.element);
    this.listen();
    return () => {
      document.removeEventListener("visibilitychange", this.onVisibility);
      observer.disconnect();
      cancelAnimationFrame(this.frame);
      window.clearTimeout(this.timer);
      this.unlisten();
    };
  }

  // Places every row on the drum for the current offset
  private place() {
    const { rows, count, element } = this;
    rows.current.forEach((row, index) => {
      if (!row) return;
      let relative = (((index - this.offset) % count) + count) % count;
      if (relative > count / 2) relative -= count;
      const angle = relative * STEP;
      const hidden = Math.abs(relative) > VISIBLE;
      row.style.transform = `translateZ(${-RADIUS}px) rotateX(${-angle}deg) translateZ(${RADIUS}px)`;
      row.style.opacity = hidden
        ? "0"
        : String(Math.max(0, Math.cos((angle * Math.PI) / 180)) ** 1.6);
      const active = Math.abs(relative) < 0.5;
      if (active && !row.hasAttribute("data-active")) {
        // The fill grows or shrinks to the new model's name
        element.style.setProperty(
          "--ui-mw-fill-w",
          `${row.querySelector(".ui-mw-label")!.getBoundingClientRect().width + 28}px`,
        );
      }
      row.toggleAttribute("data-active", active);
    });
  }

  private spring(stiffness: number, ratio: number) {
    this.stiffness = stiffness;
    this.damping = 2 * Math.sqrt(stiffness) * ratio;
  }

  // 行进量按每秒经过的行数积分，防止从后台恢复时单帧跨越太多行。
  private loop = (now: number) => {
    const dt = Math.min(0.032, (now - this.last) / 1000);
    this.last = now;
    if (!this.drag) {
      const force = this.stiffness * (this.target - this.offset) - this.damping * this.velocity;
      this.velocity += force * dt;
      this.offset += this.velocity * dt;
      if (Math.abs(this.target - this.offset) < 0.0005 && Math.abs(this.velocity) < 0.01) {
        this.offset = this.target = ((this.target % this.count) + this.count) % this.count;
        this.velocity = 0;
        this.place();
        this.frame = 0;
        this.schedule();
        return;
      }
    }
    this.place();
    this.frame = requestAnimationFrame(this.loop);
  };

  private run() {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.loop);
  }

  private stop() {
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private schedule() {
    window.clearTimeout(this.timer);
    if (this.still || !this.visible || document.hidden || this.hovered || this.drag) return;
    this.timer = window.setTimeout(() => {
      this.target = Math.round(this.offset) - 1;
      this.spring(70, 0.66);
      this.run();
    }, this.hold);
  }

  private onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    event.preventDefault();
    window.clearTimeout(this.timer);
    this.element.setPointerCapture(event.pointerId);
    this.element.setAttribute("data-dragging", "");
    this.drag = { y: event.clientY, offset: this.offset, t: performance.now() };
    this.velocity = 0;
    this.run();
  };

  private onMove = (event: PointerEvent) => {
    if (!this.drag) return;
    if (event.buttons === 0) return this.onUp();
    const now = performance.now();
    const raw = this.drag.offset + (this.drag.y - event.clientY) / ROW;
    // 整行附近轻微吸附，再平滑速度，保留松手时的惯性。
    const next = raw - Math.sin(2 * Math.PI * raw) * 0.07;
    const instant = (next - this.offset) / Math.max(0.008, (now - this.drag.t) / 1000);
    this.velocity = this.velocity * 0.6 + instant * 0.4;
    this.offset = next;
    this.drag.t = now;
  };

  private onUp = () => {
    if (!this.drag) return;
    this.drag = null;
    this.element.removeAttribute("data-dragging");
    this.target = Math.round(this.offset + this.velocity * 0.22);
    this.spring(140, 0.68);
    this.run();
  };

  private onVisibility = () => {
    if (document.hidden) this.stop();
    else {
      this.target = Math.round(this.offset);
      this.spring(140, 0.68);
      this.run();
      this.schedule();
    }
  };

  private onEnter = () => {
    this.hovered = true;
    window.clearTimeout(this.timer);
  };

  private onLeave = () => {
    this.hovered = false;
    this.schedule();
  };

  private listen() {
    this.element.addEventListener("pointerenter", this.onEnter);
    this.element.addEventListener("pointerleave", this.onLeave);
    this.element.addEventListener("pointerdown", this.onDown);
    this.element.addEventListener("pointermove", this.onMove);
    this.element.addEventListener("pointerup", this.onUp);
    this.element.addEventListener("pointercancel", this.onUp);
    // Releasing outside the wheel or losing the capture always ends the spin
    this.element.addEventListener("lostpointercapture", this.onUp);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("blur", this.onUp);
  }

  private unlisten() {
    this.element.removeEventListener("pointerenter", this.onEnter);
    this.element.removeEventListener("pointerleave", this.onLeave);
    this.element.removeEventListener("pointerdown", this.onDown);
    this.element.removeEventListener("pointermove", this.onMove);
    this.element.removeEventListener("pointerup", this.onUp);
    this.element.removeEventListener("pointercancel", this.onUp);
    this.element.removeEventListener("lostpointercapture", this.onUp);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("blur", this.onUp);
  }
}
