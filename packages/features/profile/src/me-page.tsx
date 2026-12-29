"use client";

import type { MyHome } from "@jiaoji/schema";
import { Suspense, useEffect, useState } from "react";
import { goLogin } from "@jiaoji/web-kit/lib/session";
import { useMyHome } from "@jiaoji/web-kit/lib/me";
import { SegmentedControl } from "@jiaoji/web-kit/components/aui/segmented-control-clean";
import { Loading, Skeleton } from "@jiaoji/web-kit/components/aui/skeleton-clean";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { EmptyState } from "@jiaoji/web-kit/components/aui/empty-state-clean";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { usePublishedProfile } from "@jiaoji/web-kit/profile/profile-paper";
import { useProfileDraft } from "./use-draft";
import { Hero } from "./home/hero";
import { IdentityDialog } from "./home/identity-dialog";
import { ProfileTab } from "./home/profile-tab";
import { ContactsTab } from "./home/contacts-tab";
import { AccountTab } from "./home/account-tab";
import { useChannels } from "./home/channels";
import { AccessPanel, useHomeFeedback } from "./home/access";
import { useHomeEvents } from "./home/events";
import { isOwnerVersion } from "./publication";

type Tab = "profile" | "contacts" | "account";
type HomePageState = ReturnType<typeof useHomePage>;

function profileSummary(
  draft: ReturnType<typeof useProfileDraft>,
  source: ReturnType<typeof usePublishedProfile>,
) {
  const facts =
    source.page.status === "ready" ? source.page.profile.facts : (draft.view?.profile.facts ?? []);
  const headline = facts.find((f) => f.block === "cover")?.data.headline;
  const tags = facts.flatMap((f) =>
    f.block === "about" && Array.isArray(f.data.tags)
      ? f.data.tags.filter((t): t is string => typeof t === "string")
      : [],
  );
  const check = draft.view?.checklist;
  const percent = check?.total ? Math.round((check.done / check.total) * 100) : 0;
  return { role: typeof headline === "string" ? headline : "", tags, percent };
}

function useHomeEffects(setTab: (tab: Tab) => void, error: ReturnType<typeof useMyHome>["error"]) {
  useEffect(() => {
    const change = () => {
      const hash = window.location.hash.slice(1);
      setTab(hash === "contacts" || hash === "account" ? hash : "profile");
    };
    change();
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, [setTab]);

  useEffect(() => {
    if (error?.code === "unauthorized")
      goLogin(location.pathname + location.search + location.hash);
  }, [error]);
}

function useOwnerPage(
  home: MyHome | null,
  reload: () => Promise<void>,
): ReturnType<typeof usePublishedProfile> {
  const source = usePublishedProfile(
    home?.profile_published_at ? home.handle : undefined,
    JSON.stringify([home?.profile_published_at, home?.avatar_version, home?.display_name]),
  );
  if (!home?.profile_published_at || source.page.status === "loading") return source;
  if (source.page.status === "ready" && isOwnerVersion(home, source.page.profile)) return source;
  const message =
    source.page.status === "error" ? source.page.message : "发布状态已变化，请重新加载";
  return {
    page: { status: "error", message },
    retry: () => {
      source.retry();
      void reload();
    },
  };
}

function useHomePage() {
  const { home, setHome, error, reload } = useMyHome();
  const contacts = useChannels(home?.id);
  const events = useHomeEvents(home?.id);
  const [tab, setTab] = useState<Tab>("profile");
  const [identity, setIdentity] = useState(false);
  const draft = useProfileDraft(home?.id);
  const source = useOwnerPage(home, reload);
  const summary = profileSummary(draft, source);
  useHomeEffects(setTab, error);
  const pick = (next: Tab) => {
    setTab(next);
    const url = new URL(location.href);
    url.hash = next === "profile" ? "" : next;
    history.replaceState(history.state, "", url);
  };
  return {
    home,
    setHome,
    error,
    reload,
    contacts,
    ...events,
    tab,
    identity,
    setIdentity,
    draft,
    source,
    summary,
    pick,
  };
}

function LoadingProfile({ error, reload }: Pick<HomePageState, "error" | "reload">) {
  if (error && error.code !== "unauthorized")
    return (
      <EmptyState
        className="mp-read-error"
        role="alert"
        title="个人主页没能加载"
        text={error.message}
        action={
          <Button size="lg" onClick={() => void reload()}>
            重试
          </Button>
        }
      />
    );
  return (
    <Loading label="正在加载个人主页" className="mp-loading">
      <Skeleton height={168} radius={28} />
      <Skeleton width="40%" height={22} />
      <Skeleton width="70%" height={14} />
    </Loading>
  );
}

function HomeTabs({ state }: { state: HomePageState }) {
  const { tab, pick, contacts } = state;
  return (
    <div className="mp-tabs">
      <SegmentedControl
        kind="tabs"
        variant="underline"
        aria-label="个人主页"
        value={tab}
        onChange={pick}
        options={[
          { value: "profile", label: "我的画像" },
          { value: "contacts", label: "联系方式", count: contacts.count || undefined },
          { value: "account", label: "账号设置" },
        ]}
      />
    </div>
  );
}

function HomeContent({ state, home }: { state: HomePageState; home: MyHome }) {
  const { contacts, setIdentity, tab, draft, source, reload } = state;
  const [reading, setReading] = useState(0);
  const feedback = useHomeFeedback(home, state.scope);
  const paper = { home, reading, draft, source, onChange: state.setHome, reload, feedback };
  useEffect(() => {
    if (tab !== "profile") setReading(0);
  }, [tab]);
  const read = () => {
    state.pick("profile");
    setReading((request) => request + 1);
  };
  return (
    <>
      <Hero
        home={home}
        {...state.summary}
        contactCount={contacts.count}
        feedback={feedback}
        eventCount={state.eventCount}
        onEdit={() => setIdentity(true)}
        onRead={read}
      />
      <HomeTabs state={state} />
      {tab === "profile" && <ProfileTab {...paper} />}
      {tab === "contacts" && <ContactPanel contacts={contacts} />}
      {tab === "account" && (
        <AccountTab home={home} onEdit={() => setIdentity(true)} onManage={feedback.show} />
      )}
      <AccessPanel home={home} feedback={feedback} />
      <IdentityDialog
        open={state.identity}
        home={home}
        onClose={() => setIdentity(false)}
        onChange={state.setHome}
      />
    </>
  );
}

function ContactPanel({ contacts }: Pick<HomePageState, "contacts">) {
  const { checking } = contacts;
  return (
    <>
      {checking && <p role="status">正在核对登录账号…</p>}
      <div inert={checking} hidden={checking} style={{ display: checking ? "none" : "contents" }}>
        <ContactsTab {...contacts} />
      </div>
    </>
  );
}

function PersonalHome() {
  const state = useHomePage();
  return (
    <Shell current="me" panelTitle="">
      <div className="tp-page ev ap">
        <main className="mp">
          {state.home ? (
            <HomeContent key={state.home.id} state={state} home={state.home} />
          ) : (
            <LoadingProfile error={state.error} reload={state.reload} />
          )}
        </main>
      </div>
    </Shell>
  );
}

export function MyHomePage() {
  return (
    <Suspense
      fallback={
        <p className="paper-state" role="status">
          正在加载个人主页…
        </p>
      }
    >
      <PersonalHome />
    </Suspense>
  );
}
