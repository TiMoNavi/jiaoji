import { expect, it, vi } from "vitest";
import { createShareService } from "../src/service";

function fixture() {
  const counts = vi.fn(async () => ({ items: [] }));
  const membership = vi.fn(async () => ({ member: null }));
  const events = {
    invite: async () => ({ invite: null }),
    poster: vi.fn(),
    readPoster: vi.fn(),
    setPoster: vi.fn(),
  };
  const service = createShareService({ events, signups: { counts, membership } });
  return { service, counts, membership, events };
}
it("失效邀请不再查询报名或人数", async () => {
  const { service, counts, membership } = fixture();
  await expect(service.publicByCode("expired", "visitor")).rejects.toThrow("邀请码无效");
  expect(counts).not.toHaveBeenCalled();
  expect(membership).not.toHaveBeenCalled();
});
it("图片服务没开通时不改已保存的海报", async () => {
  const { service, events } = fixture();
  await expect(service.replacePoster("主办方", "展览")).rejects.toThrow("图片存储暂不可用");
  expect(events.setPoster).not.toHaveBeenCalled();
});
