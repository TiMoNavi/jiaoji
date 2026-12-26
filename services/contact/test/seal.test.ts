import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createSealer } from "../src/seal";

it("保存后能按原样读回中文和换行", () => {
  const sealer = createSealer(randomUUID());
  const value = "联系小禾\nhello@example.com";
  expect(sealer.open(sealer.seal(value))).toBe(value);
});
