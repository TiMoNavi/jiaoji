import { register, step } from "./http.mjs";
import { emailLogin, phoneLogin } from "./registration-identities.mjs";
import { verifyChannels, verifyCodes, verifyManual } from "./registration-roster.mjs";
import { approval, ordinary } from "./registration-forms.mjs";
import { verifyDuties } from "./registration-roles.mjs";

async function participants(host, member) {
  try {
    const phone = await register(phoneLogin, "同名纸友");
    const email = await register(emailLogin, "同名纸友");
    return { host, member, phone, email };
  } catch {
    throw new Error("联调虚构账号注册失败，请检查本机假登录和网关");
  }
}

export async function verifyRegistration(host, member) {
  const actors = await participants(host, member);
  await verifyChannels(actors);
  await verifyCodes(actors);
  await verifyManual(actors);
  step("五种名单核验，同名申请只放一人，错码、重发和换人不泄露预填");
  const event = await ordinary(actors);
  await approval(actors, event);
  step("三类报名题，草稿与并发提交，审批补答，旧版本、停用和复制");
  await verifyDuties(event, actors);
  step("职责边界，工作人员可补签但不能看答卷，评委重新入场不带回任命");
}
