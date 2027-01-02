import type { RefObject } from "react";
export const ROW_HEIGHT = 44;
const DEGREES_PER_ROW = 20; // degrees between two rows on the drum
const RADIUS = ROW_HEIGHT / 2 / Math.tan(((DEGREES_PER_ROW / 2) * Math.PI) / 180);
const VISIBLE_ROWS_PER_SIDE = 4; // rows above and below the middle that are drawn

type WheelRows = RefObject<(HTMLDivElement | null)[]>;

export function placeRows(element: HTMLDivElement, rows: WheelRows, offset: number, count: number) {
  rows.current.forEach((row, index) => {
    if (!row) return;
    let relative = (((index - offset) % count) + count) % count;
    if (relative > count / 2) relative -= count;
    const angle = relative * DEGREES_PER_ROW;
    const hidden = Math.abs(relative) > VISIBLE_ROWS_PER_SIDE;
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

/*
 * One spring moves the drum: it pulls the offset towards the nearest row like a magnet,
 * overshoots a touch and settles. Dragging sets the offset directly; letting go keeps the
 * swing going and the spring locks onto the row it lands closest to.
 */
export class WheelMotion {
  private velocity = 0;
  private target = 0;
  private stiffness = 0;
  private damping = 0;
  private frame = 0;
  private lastFrame = 0;
  private timer = 0;
  private visible = false;
  private hovered = false;
  private drag: { y: number; offset: number; lastMove: number } | null = null;
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private readonly element: HTMLDivElement,
    private readonly rows: WheelRows,
    private readonly count: number,
    private readonly hold: number,
    public offset: number,
  ) {}

  private place() {
    placeRows(this.element, this.rows, this.offset, this.count);
  }

  private setSpring(stiffness: number, dampingRatio: number) {
    this.stiffness = stiffness;
    this.damping = 2 * Math.sqrt(stiffness) * dampingRatio;
  }

  private tick = (now: number) => {
    const elapsed = Math.min(0.032, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (!this.drag) {
      const force = this.stiffness * (this.target - this.offset) - this.damping * this.velocity;
      this.velocity += force * elapsed;
      this.offset += this.velocity * elapsed;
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
    this.frame = requestAnimationFrame(this.tick);
  };

  private run = () => {
    if (this.frame) return;
    this.lastFrame = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  };

  // Auto turn: a slow, soft spring to the next row
  private schedule = () => {
    window.clearTimeout(this.timer);
    if (this.reduced || !this.visible || document.hidden || this.hovered || this.drag) return;
    this.timer = window.setTimeout(() => {
      // Turns downwards: the model above rolls into the middle
      this.target = Math.round(this.offset) - 1;
      this.setSpring(70, 0.66);
      this.run();
    }, this.hold);
  };

  private onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    event.preventDefault(); // no text selection or native drag while spinning
    window.clearTimeout(this.timer);
    this.element.setPointerCapture(event.pointerId);
    this.element.setAttribute("data-dragging", "");
    this.drag = { y: event.clientY, offset: this.offset, lastMove: performance.now() };
    this.velocity = 0;
    this.run();
  };

  private onMove = (event: PointerEvent) => {
    if (!this.drag) return;
    // The button was released somewhere we didn't hear about (outside the window, another frame) – let go now
    if (event.buttons === 0) return this.onUp();
    const now = performance.now();
    const raw = this.drag.offset + (this.drag.y - event.clientY) / ROW_HEIGHT;
    // Detents while dragging: each row pulls the wheel in a little, so it ticks from model to model
    const next = raw - Math.sin(2 * Math.PI * raw) * 0.07;
    // Smoothed speed, so a quick flick keeps spinning after the release
    const instant = (next - this.offset) / Math.max(0.008, (now - this.drag.lastMove) / 1000);
    this.velocity = this.velocity * 0.6 + instant * 0.4;
    this.offset = next;
    this.drag.lastMove = now;
  };

  private onUp = () => {
    if (!this.drag) return;
    this.drag = null;
    this.element.removeAttribute("data-dragging");
    // Throw: the swing carries on a little, then the magnet locks the closest row
    this.target = Math.round(this.offset + this.velocity * 0.22);
    this.setSpring(140, 0.68);
    this.run();
  };

  private visibility = () => {
    if (document.hidden) {
      window.clearTimeout(this.timer);
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else {
      this.target = Math.round(this.offset);
      this.setSpring(140, 0.68);
      this.run();
      this.schedule();
    }
  };

  private enter = () => {
    this.hovered = true;
    window.clearTimeout(this.timer);
  };

  private leave = () => {
    this.hovered = false;
    this.schedule();
  };

  start() {
    document.addEventListener("visibilitychange", this.visibility);
    const observer = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      if (this.visible) this.schedule();
      else {
        window.clearTimeout(this.timer);
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
    });
    observer.observe(this.element);
    this.element.addEventListener("pointerenter", this.enter);
    this.element.addEventListener("pointerleave", this.leave);
    this.element.addEventListener("pointerdown", this.onDown);
    this.element.addEventListener("pointermove", this.onMove);
    this.element.addEventListener("pointerup", this.onUp);
    this.element.addEventListener("pointercancel", this.onUp);
    // Releasing outside the wheel or losing the capture always ends the spin
    this.element.addEventListener("lostpointercapture", this.onUp);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("blur", this.onUp);
    return () => this.stop(observer);
  }

  private stop(observer: IntersectionObserver) {
    document.removeEventListener("visibilitychange", this.visibility);
    observer.disconnect();
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.timer);
    this.element.removeEventListener("pointerenter", this.enter);
    this.element.removeEventListener("pointerleave", this.leave);
    this.element.removeEventListener("pointerdown", this.onDown);
    this.element.removeEventListener("pointermove", this.onMove);
    this.element.removeEventListener("pointerup", this.onUp);
    this.element.removeEventListener("pointercancel", this.onUp);
    this.element.removeEventListener("lostpointercapture", this.onUp);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("blur", this.onUp);
  }
}
