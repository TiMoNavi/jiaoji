import { ArrowLeft, ArrowRight, LockKeyhole, Users } from "lucide-react";
import { loginUrl } from "@jiaoji/api-client";
import type { Page } from "./load";
import { discoverLink, profileLink } from "./route";
import type { useDiscovery } from "./watch";

export type Navigation = Omit<ReturnType<typeof useDiscovery>, "page">;
type Other = Exclude<Page, { state: "ready" }>;

export function goBack(path: string, panel?: "team" | "schedule") {
  return path !== "/events" && panel ? path + "#" + panel : path;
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
  return (
    <>
      <span className="jd-badge">
        <LockKeyhole aria-hidden size={26} />
      </span>
      <p>
        {page.home.poster.title} · {page.route.via === "team" ? "从队伍找人" : "本场发现"}
      </p>
      <h1>先发布画像，再用推荐</h1>
      <p>只存草稿还不能找人。发布后会回到这里，未发布时你也不会被推荐给别人。</p>
      <a className="jd-primary" href={profileLink(page.route)}>
        {page.home.profile.state === "draft" ? "继续做画像" : "去完善画像"}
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
          key={item.team}
          className="jd-light"
          href={discoverLink({
            event: route.event,
            via: "team",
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
  const hasTeam = home.slots.some(
    (slot) => slot.kind === "team" && slot.status !== "closed" && slot.status !== "unavailable",
  );
  const known = !!route.team;
  const title = teams.length
    ? "选择招募中的队伍"
    : home.ended
      ? "本场活动已结束"
      : "暂无可以补充的队伍";
  return (
    <>
      <span className="jd-badge">
        <Users aria-hidden size={26} />
      </span>
      <h1>{title}</h1>
      {known && <p>原队伍或招募缺口已经变化。</p>}
      <Teams page={page} />
      {!teams.length && !home.ended && (
        <p>只有你所在的队伍仍在招募、还有空位并填写了缺口，才可以按缺口找人。</p>
      )}
      {hasTeam && (
        <a className="jd-link" href={goBack(back, "team")}>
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
  return (
    <>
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
      {!login && route?.via === "team" && page.back && (
        <a className="jd-link" href={goBack(page.back, "team")}>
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
    <main className="jd jd-status">
      <section className="jd-card">
        {page.state === "loading" && <p role="status">正在核对活动和画像…</p>}
        {page.state === "locked" && <Locked page={page} />}
        {page.state === "choose" && <Choose page={page} />}
        {page.state === "error" && <Failure page={page} retry={refresh} />}
      </section>
    </main>
  );
}
