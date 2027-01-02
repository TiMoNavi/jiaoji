"use client";

import type { ReactNode } from "react";
import { Cloud, SkyImage } from "@jiaoji/web-kit/sky";
import { goLogin } from "@jiaoji/web-kit/lib/session";
import { useRegistration, type Registration } from "./use-registration";
import { RegistrationFields } from "./registration/fields";
import "./registration/registration.css";

function Status({ source, loadError, retry, retryTarget, leaving }: Registration) {
  if (source === "expired")
    return (
      <>
        <h1 className="tp-title">登录已经过期了</h1>
        <p className="tp-sub">请用原来的账号重新登录。</p>
        <button type="button" className="tp-primary sky-press" onClick={() => goLogin(retryTarget)}>
          重新登录
        </button>
      </>
    );
  if (loadError)
    return (
      <>
        <h1 className="tp-title">暂时无法加载注册信息</h1>
        <p role="alert" className="tp-sub">
          {loadError}
        </p>
        <button type="button" className="tp-primary sky-press" onClick={retry}>
          重试
        </button>
      </>
    );
  return (
    <p role="status" className="tp-sub">
      {leaving ? "注册好了，正在前往下一页…" : "正在读取注册进度…"}
    </p>
  );
}

function Navigation({ form, source, back, busy, recovery, leaving }: Registration) {
  const editing = source && source !== "expired" && !leaving && !recovery;
  const number = form.step + 1;
  return (
    <header className="tp-onboard-top">
      {editing && form.step > 0 ? (
        <button type="button" className="tp-ghost" onClick={back} disabled={busy}>
          上一步
        </button>
      ) : (
        <a href="/" className="tp-logo">
          交集
        </a>
      )}
      {editing && (
        <>
          <div
            className="tp-signup-progress"
            role="progressbar"
            aria-label="注册进度"
            aria-valuemin={1}
            aria-valuemax={3}
            aria-valuenow={number}
            aria-valuetext={`第 ${number} 步，共 3 步`}
          >
            {[1, 2, 3].map((index) => (
              <i key={index} data-done={index <= number} />
            ))}
          </div>
          <span className="tp-signup-count" aria-hidden>
            {number} / 3
          </span>
        </>
      )}
    </header>
  );
}

function Actions({ ready, busy, label, error, recovery }: Registration) {
  return (
    <footer className="tp-onboard-foot">
      {error && (
        <p className="tp-register-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="tp-primary sky-press" disabled={!ready || busy}>
        {label}
      </button>
      {recovery && !busy && (
        <a className="tp-signup-manage" href="/me#contacts">
          去管理联系方式
        </a>
      )}
    </footer>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <main className="tp-onboard tp-signup">
      <div className="tp-signup-scene" aria-hidden="true">
        <SkyImage className="sky-float" name="extra-puff" />
        <SkyImage className="sky-float" name="world-home" />
      </div>
      {children}
    </main>
  );
}

export function Register() {
  const current = useRegistration();
  const { data, form, busy, leaving, next } = current;
  return (
    <Screen>
      <Navigation {...current} />
      {data && !leaving ? (
        <form className="tp-onboard-body" onSubmit={next} noValidate>
          <section className="tp-step" key={form.step}>
            <fieldset className="tp-signup-page" disabled={busy}>
              <RegistrationFields {...current} />
            </fieldset>
          </section>
          <Actions {...current} />
        </form>
      ) : (
        <section className="tp-step tp-register-note">
          <Cloud
            pose={leaving ? "cheer" : current.loadError ? "find" : "sleep"}
            className="sky-float"
          />
          <Status {...current} />
        </section>
      )}
    </Screen>
  );
}
