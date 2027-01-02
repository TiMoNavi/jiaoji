import { createElement, Fragment } from "react";
import { it, expect } from "vitest";
import { Arrival } from "../src/modules/checkin/arrival";
import { Reveal } from "../src/modules/lottery/reveal";
import { Trophy } from "../src/modules/contest/trophy";
import { render } from "./outcome-samples";

it("同页多场结果的手绘插画独立引用自己的渐变、光点和轮廓", () => {
  const all = render(
    createElement(
      Fragment,
      null,
      createElement(Arrival),
      createElement(Reveal),
      createElement(Trophy),
      createElement(Arrival),
    ),
  );
  const graphics = Array.from(all.matchAll(/<svg\b[^>]*>[\s\S]*?<\/svg>/gu), (match) => match[0]);
  expect(graphics).toHaveLength(4);
  const seen = new Set<string>();
  for (const graphic of graphics) {
    const ids = Array.from(graphic.matchAll(/\bid="([^"]+)"/gu), (match) => match[1]);
    const references = Array.from(
      graphic.matchAll(/(?:url\(#|href="#)([^")]+)/gu),
      (match) => match[1],
    );
    expect(graphic).toContain('aria-hidden="true"');
    expect(graphic).not.toMatch(/<image|<script|https?:\/\//u);
    expect(references.length).toBeGreaterThan(8);
    for (const reference of references) expect(ids).toContain(reference);
    for (const id of ids) {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
  }
});
