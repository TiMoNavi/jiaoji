import { createHmac } from "node:crypto";
import * as oidc from "openid-client";
import { AppError } from "@jiaoji/server";
import type { Identity } from "../account/service";

export type LoginFlow = {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
};

export type OidcSettings = {
  issuer: URL;
  callback: URL;
  clientId: string;
  clientSecret: string;
  identityKey: string;
  activateWechat: boolean;
  wechatTargets: { mp: string; open: string };
};

type UpstreamClaims = {
  sub: string;
  phone_number?: unknown;
  phone_number_verified?: unknown;
  email?: unknown;
  email_verified?: unknown;
  identities?: unknown;
};

export function identifierDigest(key: string, type: string, value: string) {
  return createHmac("sha256", key).update(type).update("\0").update(value).digest("hex");
}

/** 国内手机号可以不写区号；不像手机号返回 null */
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/[\s()-]/g, "");
  const e164 = /^1\d{10}$/.test(digits) ? `+86${digits}` : digits;
  const full = e164.startsWith("+") ? e164 : `+${e164}`;
  return /^\+[1-9]\d{6,14}$/.test(full) ? full : null;
}

function wechatIdentities(
  claims: UpstreamClaims,
  settings: Pick<OidcSettings, "activateWechat" | "wechatTargets">,
  hash: (type: string, value: string) => string,
) {
  const result: Identity[] = [];
  if (settings.activateWechat && claims.identities && typeof claims.identities === "object") {
    const social = claims.identities as Record<
      string,
      { userId?: unknown; details?: Record<string, unknown> }
    >;
    for (const [provider, target] of [
      ["wechat_mp", settings.wechatTargets.mp],
      ["wechat_open", settings.wechatTargets.open],
    ] as const) {
      const identity = Object.hasOwn(social, target) ? social[target] : null;
      if (!identity || typeof identity.userId !== "string" || !identity.userId) continue;
      const union = identity.details?.unionId ?? identity.details?.unionid;
      result.push({
        provider,
        subject: hash(provider, identity.userId),
        ...(typeof union === "string" && union ? { unionId: hash("wechat_union", union) } : {}),
      });
    }
  }
  return result;
}

export function verifiedIdentities(
  claims: UpstreamClaims,
  settings: Pick<OidcSettings, "issuer" | "identityKey" | "activateWechat" | "wechatTargets">,
) {
  const hash = (type: string, value: string) => identifierDigest(settings.identityKey, type, value);
  const result: Identity[] = [
    { provider: "logto", subject: hash("logto", `${settings.issuer}:${claims.sub}`) },
  ];
  const phone =
    typeof claims.phone_number === "string" ? claims.phone_number.replace(/[\s()-]/g, "") : "";
  const e164 = phone.startsWith("+") ? phone : `+${phone}`;
  if (claims.phone_number_verified === true && /^\+[1-9]\d{6,14}$/.test(e164)) {
    result.push({ provider: "phone", subject: hash("phone", e164) });
  }
  if (
    claims.email_verified === true &&
    typeof claims.email === "string" &&
    claims.email.includes("@")
  ) {
    result.push({ provider: "email", subject: hash("email", claims.email.trim().toLowerCase()) });
  }
  result.push(...wechatIdentities(claims, settings, hash));
  return result;
}

function configurationLoader(settings: OidcSettings) {
  let config: Promise<oidc.Configuration> | undefined;
  const load = () => {
    config ??= oidc
      .discovery(
        settings.issuer,
        settings.clientId,
        {
          redirect_uris: [settings.callback.href],
          id_token_signed_response_alg: "ES384",
        },
        oidc.ClientSecretBasic(settings.clientSecret),
        {
          timeout: 10,
          execute:
            settings.issuer.protocol === "http:"
              ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
              : [oidc.enableNonRepudiationChecks],
        },
      )
      .catch((error: unknown) => {
        config = undefined;
        throw error;
      });
    return config;
  };
  return load;
}

function loginStart(settings: OidcSettings, load: ReturnType<typeof configurationLoader>) {
  return {
    async start(returnTo: string, loginHint?: string) {
      const flow: LoginFlow = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        verifier: oidc.randomPKCECodeVerifier(),
        returnTo,
      };
      const endpoint = await load();
      const url = oidc.buildAuthorizationUrl(endpoint, {
        redirect_uri: settings.callback.href,
        scope: [
          "openid",
          "profile",
          "phone",
          "email",
          ...(settings.activateWechat ? ["identities"] : []),
        ].join(" "),
        state: flow.state,
        nonce: flow.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
        code_challenge_method: "S256",
        ...(loginHint ? { login_hint: loginHint } : {}),
        ui_locales: "zh-CN",
        prompt: "login",
      });
      return { flow, url };
    },
  };
}

export function createLogto(settings: OidcSettings) {
  const load = configurationLoader(settings);
  return {
    ...loginStart(settings, load),
    async finish(query: string, flow: LoginFlow) {
      try {
        const endpoint = await load();
        const current = new URL(settings.callback);
        current.search = query;
        const response = await oidc.authorizationCodeGrant(endpoint, current, {
          pkceCodeVerifier: flow.verifier,
          expectedNonce: flow.nonce,
          expectedState: flow.state,
          idTokenExpected: true,
        });
        const claims = response.claims();
        if (!claims?.sub) throw new Error("Missing subject");
        const userInfo = await oidc.fetchUserInfo(endpoint, response.access_token, claims.sub);
        return verifiedIdentities(userInfo, settings);
      } catch {
        throw new AppError("unauthorized", "登录验证失败，请重新登录");
      }
    },
  };
}
