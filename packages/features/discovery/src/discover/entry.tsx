import { Cloud, CloudState, skyStyle } from "@jiaoji/web-kit/sky";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { loginUrl } from "@jiaoji/api-client";
import { artworkFor, type MemberHomeSlot, type MemberHome } from "@jiaoji/schema";
import { recruitmentProviders, recruitingRoute, sourceSlot, sourceId } from "./choices";
import type { Page } from "./load";
import { discoverLink, profileLink } from "./route";
import type { useDiscovery } from "./watch";

export type Navigation = Omit<ReturnType<typeof useDiscovery>, "page">;
type Other = Exclude<Page, { state: "ready" }>;

export function skyFor(home: MemberHome) {
  return skyStyle(home.poster.artwork ?? artworkFor(home.template_id));
}

export function goBack(path: string, slot?: MemberHomeSlot, activity?: string, target?: string) {
  if (!slot) return path;
  return originalPath(path, slot.kind, sourceId(slot) ?? activity, target);
}

function originalPath(path: string, kind: string, id?: string, target?: string) {
  if (path === "/events") return path;
  const params = new URLSearchParams();
  if (id) params.set("activity", id);
  if (id && target) params.set("target", target);
  return path + (id ? "?" + params : "") + "#" + kind;
}

export function teamBack(
  entry: Pick<Extract<Page, { state: "ready" | "choose" }>, "route" | "back" | "home">,
) {
  const { home, route, back } = entry;
  return goBack(back, sourceSlot(home, route.via, route.activity), route.activity, route.team);
}
export function Back({ back }: { back: string }) {
  return (
    <a className="jd-back" href={back}>
      <ArrowLeft size={17} />
      {back === "/events" ? "我的活动" : "返回活动"}
    </a>
  );
}
function Locked({ page }: { page: Extract<Page, { state: "locked" }> }) {
  const hidden = page.home.entrances?.profile === false;
  return (
    <>
      <Cloud pose="card" className="sky-float" />
      <p>
        {page.home.poster.title} · {recruitingRoute(page.route) ? "从队伍找人" : "本场发现"}
      </p>
      <h1>先发布画像，再用推荐</h1>
      <p>
        {hidden
          ? "请在“我的”发布画像，之后从这场活动重新进入找人。"
          : "只存草稿还不能找人。发布后会回到这里，未发布时你也不会被推荐给别人。"}
      </p>
      <a className="jd-primary" href={hidden ? "/me" : profileLink(page.route)}>
        {hidden ? "前往我的" : page.home.profile.state === "draft" ? "继续做画像" : "去完善画像"}
        <ArrowRight size={18} />
      </a>
      <a className="jd-link" href={page.back}>
        先回活动，照常参加
      </a>
    </>
  );
}

function Teams({ page }: { page: Extract<Page, { state: "choose" }> }) {
  const { teams, route } = page;
  return (
    <>
      {teams.map((item) => (
        <a
          key={item.activity + "/" + item.team}
          className="jd-light"
          href={discoverLink({
            event: route.event,
            via: route.via,
            team: item.team,
            activity: item.activity,
          })}
        >
          {item.name} · 还差 {item.remaining} 人 <ArrowRight size={18} />
        </a>
      ))}
    </>
  );
}

function Choose({ page }: { page: Extract<Page, { state: "choose" }> }) {
  const { route, teams, home, back } = page;
  const target = teamBack(page);
  const known = !!route.team;
  const title = teams.length
    ? "选择招募中的队伍"
    : home.ended
      ? "本场活动已结束"
      : "暂无可以补充的队伍";
  return (
    <>
      <Cloud pose="find" className="sky-float" />
      <h1>{title}</h1>
      {known && <p>原队伍或招募缺口已经变化。</p>}
      <Teams page={page} />
      {!teams.length && !home.ended && (
        <p>只有你所在的队伍仍在招募、还有空位并填写了缺口，才可以按缺口找人。</p>
      )}
      {target !== back && (
        <a className="jd-link" href={target}>
          返回组队
        </a>
      )}
      <a className="jd-link" href={discoverLink({ event: route.event, via: "discover" })}>
        {home.ended ? "回看本场推荐" : "查看本场发现"}
      </a>
      <Back back={back} />
    </>
  );
}

function Failure({ page, retry }: { page: Extract<Page, { state: "error" }>; retry: () => void }) {
  const { login, route, error } = page;
  const providers = route ? recruitmentProviders(route) : [];
  const origin = providers.length === 1 ? providers[0] : undefined;
  return (
    <>
      <Cloud pose="sleep" className="sky-float" />
      <h1>{login ? "请先登录" : "暂时无法查看推荐"}</h1>
      <p role="alert">{error}</p>
      {route && login ? (
        <a className="jd-primary" href={loginUrl(discoverLink(route))}>
          重新登录
        </a>
      ) : (
        route && (
          <button className="jd-primary" onClick={retry}>
            重试
          </button>
        )
      )}
      {!login && route && origin && page.back && page.back !== "/events" && (
        <a
          className="jd-link"
          href={originalPath(page.back, origin.kind, route.activity, route.team)}
        >
          回到组队
        </a>
      )}
      {!login && route && (route.direction || route.via !== "discover") && (
        <a className="jd-link" href={discoverLink({ via: "discover", event: route.event })}>
          回到综合推荐
        </a>
      )}
      <Back back={page.back ?? "/events"} />
    </>
  );
}

export function Status({ page, refresh }: { page: Other; refresh: () => void }) {
  return (
    <main className="jd jd-status" style={"home" in page ? skyFor(page.home) : undefined}>
      <section className="jd-card">
        {page.state === "loading" && (
          <CloudState role="status" pose="find">
            正在核对活动和画像…
          </CloudState>
        )}
        {page.state === "locked" && <Locked page={page} />}
        {page.state === "choose" && <Choose page={page} />}
        {page.state === "error" && <Failure page={page} retry={refresh} />}
      </section>
    </main>
  );
}
