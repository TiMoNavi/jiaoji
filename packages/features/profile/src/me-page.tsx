"use client";

import type { ContactChannel, MyEvents, MyHome } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { goLogin } from "@jiaoji/web-kit/lib/session";
import { contactsApi, useMyHome } from "@jiaoji/web-kit/lib/me";
import { api } from "@jiaoji/api-client";
import { SegmentedControl } from "@jiaoji/web-kit/components/aui/segmented-control-clean";
import { Loading, Skeleton } from "@jiaoji/web-kit/components/aui/skeleton-clean";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { usePublishedProfile } from "@jiaoji/web-kit/profile/profile-paper";
import { useProfileDraft } from "./use-draft";
import { Hero } from "./home/hero";
import { IdentityDialog } from "./home/identity-dialog";
import { ProfileTab } from "./home/profile-tab";
import { ContactsTab } from "./home/contacts-tab";
import { AccountTab } from "./home/account-tab";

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

function useHomeEffects(
  setContacts: (items: ContactChannel[]) => void,
  setEventCount: (count: number | null) => void,
  setTab: (tab: Tab) => void,
  error: ReturnType<typeof useMyHome>["error"],
) {
  useEffect(() => {
    contactsApi.list().then(setContacts, () => setContacts([]));
    api<MyEvents>("/events").then(
      (events) =>
        setEventCount(
          [...events.organized, ...events.joined].filter((e) => e.status === "published").length,
        ),
      () => setEventCount(null),
    );
    const hash = window.location.hash.slice(1);
    if (hash === "contacts" || hash === "account") setTab(hash);
  }, []);

  useEffect(() => {
    if (error?.code === "unauthorized") goLogin("/me");
  }, [error]);
}

function useHomePage() {
  const { home, setHome, error, reload } = useMyHome();
  const [contacts, setContacts] = useState<ContactChannel[] | null>(null);
  const [eventCount, setEventCount] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("profile");
  const [identity, setIdentity] = useState(false);
  const draft = useProfileDraft(home?.id);
  const source = usePublishedProfile(
    home?.handle,
    JSON.stringify([home?.profile_published_at, home?.avatar_version, home?.display_name]),
  );
  const summary = profileSummary(draft, source);
  useHomeEffects(setContacts, setEventCount, setTab, error);
  const pick = (next: Tab) => {
    setTab(next);
    history.replaceState(null, "", next === "profile" ? "/me" : `/me#${next}`);
  };
  return {
    home,
    setHome,
    error,
    reload,
    contacts,
    setContacts,
    eventCount,
    tab,
    identity,
    setIdentity,
    draft,
    source,
    summary,
    pick,
  };
}

function LoadingProfile({ error }: Pick<HomePageState, "error">) {
  return (
    <>
      <Loading label="正在加载个人主页" className="mp-loading">
        <Skeleton height={168} radius={28} />
        <Skeleton width="40%" height={22} />
        <Skeleton width="70%" height={14} />
      </Loading>
      {error && error.code !== "unauthorized" && (
        <p role="alert" className="ev-error" style={{ padding: 20 }}>
          {error.message}
        </p>
      )}
    </>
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
          { value: "contacts", label: "联系方式", count: contacts?.length || undefined },
          { value: "account", label: "账号设置" },
        ]}
      />
    </div>
  );
}

function HomeContent({ state, home }: { state: HomePageState; home: MyHome }) {
  const { contacts, setIdentity, tab, draft, source, reload } = state;
  const [reading, setReading] = useState(0);
  const paper = { home, reading, draft, source, onChange: reload };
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
        contactCount={contacts?.length ?? 0}
        eventCount={state.eventCount}
        onEdit={() => setIdentity(true)}
        onRead={read}
      />
      <HomeTabs state={state} />
      {tab === "profile" && <ProfileTab {...paper} />}
      {tab === "contacts" && (
        <ContactsTab
          items={contacts ?? []}
          loading={contacts === null}
          onChange={state.setContacts}
        />
      )}
      {tab === "account" && <AccountTab home={home} onEdit={() => setIdentity(true)} />}
      <IdentityDialog
        open={state.identity}
        home={home}
        onClose={() => setIdentity(false)}
        onChange={state.setHome}
      />
    </>
  );
}

export function MyHomePage() {
  const state = useHomePage();
  return (
    <Shell current="me" panelTitle="">
      <div className="tp-page ev ap">
        <main className="mp">
          {state.home ? (
            <HomeContent state={state} home={state.home} />
          ) : (
            <LoadingProfile error={state.error} />
          )}
        </main>
      </div>
    </Shell>
  );
}
