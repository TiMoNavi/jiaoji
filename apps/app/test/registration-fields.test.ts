import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { RegistrationFields, type Fields } from "../components/flow/registration/fields";
import { initialForm, type Form } from "../components/flow/registration/steps";

vi.mock("@jiaoji/web-kit/components/flow/cloud", () => ({ Cloud: () => null }));

function screen(step: Form["step"], options: Partial<Fields> = {}) {
  return renderToStaticMarkup(
    createElement(RegistrationFields, {
      form: { ...initialForm(), name: "平舟", step, kind: "email", value: "forest@example.test" },
      agreed: { terms: false, privacy: false },
      setAgreed: vi.fn(),
      change: vi.fn(),
      retryInvite: vi.fn(),
      askCode: true,
      recovery: false,
      invite: { status: "idle" },
      ...options,
    }),
  );
}

it("一屏只出现当步内容；确认页不重复显示称呼和联系方式", () => {
  const name = screen(0);
  expect(name).toContain("大家怎么称呼你？");
  expect(name).not.toMatch(/填写邮箱|手机号|微信|邀请码|example.test|隐私政策/);
  const contact = screen(1);
  expect(contact).toContain("平舟，很高兴认识你");
  for (const label of ["微信", "手机号", "邮箱", "填写邮箱", "双方同意交换后", "推荐也不会读取"])
    expect(contact).toContain(label);
  expect(contact).not.toMatch(/邀请码|隐私政策/);
  const confirm = screen(2);
  expect(confirm).toContain("邀请码（选填）");
  expect(confirm.match(/type="checkbox"/g)).toHaveLength(2);
  expect(confirm).not.toMatch(/checked=|example.test|平舟/);
});

it("原活动已有入口不再问邀请码，补存时不重复注册或要求重新同意", () => {
  const confirm = screen(2, { askCode: false });
  expect(confirm).toContain("报名或名单核验仍由你确认");
  expect(confirm).toContain("隐私政策");
  expect(confirm).not.toMatch(/邀请码|example.test|平舟/);
  const recovery = screen(1, { recovery: true });
  expect(recovery).toContain("账号已创建");
  expect(recovery).toContain("填写邮箱");
  expect(recovery).not.toMatch(/邀请码|平舟|隐私政策/);
});

it("错误可见，核对邀请码时提示申请是否需要审批", () => {
  const bad = screen(1, { form: { ...initialForm(), step: 1, kind: "email", value: "forest" } });
  expect(bad).toContain("邮箱格式不对");
  expect(bad).toContain('aria-invalid="true"');
  const approved = screen(2, { invite: { status: "ok", title: "麦田观察会", approval: true } });
  expect(approved).toContain("「麦田观察会」，需要主办方通过");
  const retry = screen(2, { invite: { status: "bad", message: "请重试" } });
  expect(retry).toContain("重新查找");
});
