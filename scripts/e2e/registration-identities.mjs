// 仅供本机假登录和同一套虚构 CSV 使用。号码取自北美影视保留号段。
export const phoneLogin = "registration-phone";
export const emailLogin = "registration-email";

export function registrationClaims(login) {
  if (login === phoneLogin) return { phone_number: "+12025550174", phone_number_verified: true };
  if (login === emailLogin)
    return { email: "paper-workshop@example.invalid", email_verified: true };
  return {};
}
