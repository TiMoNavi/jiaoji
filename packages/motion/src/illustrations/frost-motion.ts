// 来源：references/homepage/components/illustrations/frost-cloud.tsx（AffectUI Frost Cloud）。
import type { RefObject } from "react";

/** Two wide pills, close together, a little below the middle */
export const EYES = { y: 106, w: 18, h: 31, left: 96.5, right: 127.5 };
export const CX = 120;
export const CY = 120;
const BOTTOM = 180;

/** Idle glances: straight, left, right, up and to the side, down and to the side */
const GLANCES = [
  { x: 0, y: 0 },
  { x: -1, y: 0.05 },
  { x: 1, y: -0.05 },
  { x: 0, y: 0 },
  { x: 0.65, y: -0.55 },
  { x: -0.7, y: 0.35 },
];

export const about = (x: number, y: number, t: string) =>
  `translate(${x} ${y}) ${t} translate(${-x} ${-y})`;

const blinkScale = (since: number, length = 0.16) =>
  since < 0 || since > length ? 1 : 1 - 0.9 * Math.sin((since / length) * Math.PI);

type Group = RefObject<SVGGElement | null>;
export type CloudRefs = {
  floatRef: Group;
  turnRef: Group;
  eyesRef: Group;
  leftEye: Group;
  rightEye: Group;
  shineRef: RefObject<SVGEllipseElement | null>;
  shadowRef: RefObject<SVGEllipseElement | null>;
};

export class FrostMotion {
  private readonly look = { x: 0, y: 0, vx: 0, vy: 0 };
  private readonly target = { x: 0, y: 0 };
  private readonly squish = { position: 0, velocity: 0 };

  private pointer = false;
  private nextGlance = 1.2;
  private nextBlink = 1.8;
  private blinkAt = -1;
  private blinkTwice = false;
  private winkAt = -1;
  private frame = 0;
  private last = 0;
  private time = 0;

  constructor(
    private readonly element: HTMLDivElement,
    private readonly refs: CloudRefs,
    private readonly still: boolean,
    private readonly followPointer: boolean,
  ) {}

  attach() {
    const observer = new IntersectionObserver(([entry]) =>
      entry?.isIntersecting ? this.start() : this.stop(),
    );
    observer.observe(this.element);
    this.element.addEventListener("pointermove", this.onMove);
    this.element.addEventListener("pointerleave", this.onLeave);
    this.element.addEventListener("pointerdown", this.onDown);
    this.draw();

    return () => {
      this.stop();
      observer.disconnect();
      this.element.removeEventListener("pointermove", this.onMove);
      this.element.removeEventListener("pointerleave", this.onLeave);
      this.element.removeEventListener("pointerdown", this.onDown);
    };
  }

  private draw() {
    const { still, time, squish } = this;
    const { floatRef, shadowRef } = this.refs;
    const float = still ? 0 : Math.sin(time * 1.1) * 5;
    const breathe = still ? 0 : Math.sin(time * 1.1 + Math.PI / 2) * 0.012;
    const sy = 1 + breathe - squish.position * 0.12;
    const sx = 1 - breathe + squish.position * 0.1;
    floatRef.current?.setAttribute(
      "transform",
      `translate(0 ${float.toFixed(2)}) ${about(CX, BOTTOM, `scale(${sx.toFixed(4)} ${sy.toFixed(4)})`)}`,
    );
    this.turn();
    this.blink();
    // The shadow shrinks and fades as the cloud rises
    const lift = (float + 5) / 10;
    shadowRef.current?.setAttribute(
      "transform",
      about(CX, 210, `scale(${(1 - lift * 0.12).toFixed(3)} 1)`),
    );
    shadowRef.current?.setAttribute("opacity", (0.34 - lift * 0.1).toFixed(3));
  }

  private turn() {
    const { look } = this;
    const { turnRef, eyesRef, shineRef } = this.refs;
    // Turning: the body shifts and tilts a little, the eyes move further, the shine slides the other way
    turnRef.current?.setAttribute(
      "transform",
      `translate(${(look.x * 4).toFixed(2)} ${(look.y * 2).toFixed(2)}) ${about(CX, CY, `rotate(${(look.x * 2.5).toFixed(2)}) scale(${(1 - Math.abs(look.x) * 0.025).toFixed(4)} 1)`)}`,
    );
    eyesRef.current?.setAttribute(
      "transform",
      `translate(${(look.x * 12).toFixed(2)} ${(look.y * 7).toFixed(2)})`,
    );
    shineRef.current?.setAttribute(
      "transform",
      `translate(${(-look.x * 7).toFixed(2)} ${(-look.y * 3).toFixed(2)})`,
    );
  }

  private blink() {
    const { blinkAt, blinkTwice, winkAt, time } = this;
    const { leftEye, rightEye } = this.refs;
    const both =
      blinkAt < 0
        ? 1
        : Math.min(blinkScale(time - blinkAt), blinkTwice ? blinkScale(time - blinkAt - 0.26) : 1);
    const wink = blinkScale(time - winkAt, 0.34);
    const eyeY = EYES.y + EYES.h / 2;
    leftEye.current?.setAttribute(
      "transform",
      about(EYES.left + EYES.w / 2, eyeY, `scale(1 ${both.toFixed(3)})`),
    );
    rightEye.current?.setAttribute(
      "transform",
      about(EYES.right + EYES.w / 2, eyeY, `scale(1 ${Math.min(both, wink).toFixed(3)})`),
    );
  }

  private tick = (now: number) => {
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    this.time += dt;
    this.idle();
    this.spring(dt);
    this.draw();
    this.frame = requestAnimationFrame(this.tick);
  };

  private idle() {
    const { target, time } = this;
    if (!this.pointer && time > this.nextGlance) {
      const glance = GLANCES[Math.floor(Math.random() * GLANCES.length)];
      target.x = glance?.x ?? 0;
      target.y = glance?.y ?? 0;
      this.nextGlance = time + 1.4 + Math.random() * 2.2;
    }
    if (time > this.nextBlink) {
      this.blinkAt = time;
      this.blinkTwice = Math.random() < 0.25;
      this.nextBlink = time + 2.4 + Math.random() * 3;
    }
  }

  private spring(dt: number) {
    const { look, target, squish } = this;

    // Springs: the gaze settles softly, the bounce wobbles out
    look.vx += ((target.x - look.x) * 70 - look.vx * 13) * dt;
    look.vy += ((target.y - look.y) * 70 - look.vy * 13) * dt;
    look.x += look.vx * dt;
    look.y += look.vy * dt;
    squish.velocity += (-squish.position * 220 - squish.velocity * 9) * dt;
    squish.position += squish.velocity * dt;
  }

  private start() {
    if (this.frame || this.still) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private stop = () => {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  };

  private onMove = (event: PointerEvent) => {
    if (!this.followPointer) return;
    const box = this.element.getBoundingClientRect();
    this.pointer = true;
    this.target.x = Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width - 0.5) * 2.4));
    this.target.y = Math.max(-1, Math.min(1, ((event.clientY - box.top) / box.height - 0.5) * 2.4));
  };

  private onLeave = () => {
    this.pointer = false;
    this.target.x = 0;
    this.target.y = 0;
    this.nextGlance = this.time + 1.2;
  };

  private onDown = () => {
    this.squish.position = 0.9;
    this.squish.velocity = 0;
    this.winkAt = this.time + 0.12;
    if (this.still) {
      this.start();
      window.setTimeout(this.stop, 1200);
    }
  };
}
