"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Avatar } from "./match-card";
import { profileProgress, type ProfileData } from "./profile-data";
import { Viewer } from "./viewer";

/*
 * AI 生成的完整画像。板块顺序照 references/profile-template（我是谁 / 我能干嘛 / 怎么合作）。
 * 右侧画布、别人的画像、分享链接打开的页面都是它；还没聊到的地方显示成淡淡的占位线。
 */

type Props = {
  data: ProfileData;
  /** 自己的画布：显示完成度 */
  meter?: boolean;
  /** 为什么推荐给我 */
  why?: string;
  /** 底部的按钮 */
  actions?: ReactNode;
};

export function ProfileView({ data, meter, why, actions }: Props) {
  const percent = profileProgress(data);
  return (
    <article className="tp-page">
      <header className="tp-cover">
        <Avatar data={data} size={72} />
        <span className="tp-hello">Hello,</span>
        <h2>我是{data.name}</h2>
        <p>{data.role}</p>
        {data.tags.length > 0 && (
          <p className="tp-chips">
            {data.tags.slice(0, 8).map((t) => (
              <span key={t}>{t}</span>
            ))}
          </p>
        )}
        {meter && (
          <div className="tp-cover-meter" aria-label={`主页内容填写 ${percent}%`}>
            <i style={{ width: `${percent}%` }} />
            <span>{percent}%</span>
          </div>
        )}
      </header>

      {why && (
        <section className="tp-why">
          <h3>为什么推荐给你</h3>
          <p>{why}</p>
        </section>
      )}

      <Chapter index="01" title="我是谁">
        <Block title="一句话" value={data.opening} lines={[92, 60]}>
          <p className="tp-opening">{data.opening}</p>
        </Block>
        <Block title="做过的事" value={data.story?.title} lines={[48, 96, 82]}>
          <div className="tp-story">
            <h4>{data.story?.title}</h4>
            <p>{data.story?.text}</p>
          </div>
        </Block>
        <Block title="工作之外" value={data.life} lines={[76, 40]}>
          <p>{data.life}</p>
        </Block>
        {data.works && data.works.length > 0 && (
          <section className="tp-block" data-filled>
            <h3>放上来的作品</h3>
            <Works pictures={data.works} />
          </section>
        )}
      </Chapter>

      <Chapter index="02" title="我能干嘛">
        <Block title="我能帮上忙" value={data.offers?.join()} lines={[70, 58, 64]}>
          <ol className="tp-offers">
            {data.offers?.map((o, i) => (
              <li key={o}>
                <b>0{i + 1}</b>
                {o}
              </li>
            ))}
          </ol>
        </Block>
      </Chapter>

      <Chapter index="03" title="怎么合作">
        <Block title="这场想找" value={data.seeking} lines={[88, 52]}>
          <p className="tp-seek">{data.seeking}</p>
        </Block>
        <Block title="联系方式" value="always" lines={[]}>
          {data.contacts && data.contacts.length > 0 ? (
            <ul className="tp-contacts">
              {data.contacts.map((c, i) => (
                <li key={`${c.kind}-${i}`}>
                  <span>
                    {CONTACT_NAME[c.kind] ?? c.kind}
                    {c.label && ` · ${c.label}`}
                  </span>
                  <b>{c.value}</b>
                  {c.audience && <small>{AUDIENCE_NAME[c.audience] ?? c.audience}</small>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="tp-private">双方点了“同意交换”之后才看得到。</p>
          )}
        </Block>
      </Chapter>

      {actions && <div className="tp-person-actions">{actions}</div>}
    </article>
  );
}

const CONTACT_NAME: Record<string, string> = {
  wechat_id: "微信号",
  phone: "手机号",
  email: "邮箱",
};
const AUDIENCE_NAME: Record<string, string> = {
  public: "所有人可见",
  event: "同一场活动的人可见",
  connected: "互相同意后可见",
  owner: "只有我",
};

function Chapter({
  index,
  title,
  children,
}: {
  index: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="tp-chapter">
      <h2>
        <span>{index}</span>
        {title}
      </h2>
      {children}
    </div>
  );
}

function Block({
  title,
  value,
  lines,
  children,
}: {
  title: string;
  value?: string;
  lines: number[];
  children: ReactNode;
}) {
  return (
    <section className="tp-block" data-filled={value ? true : undefined}>
      <h3>{title}</h3>
      <AnimatePresence mode="wait" initial={false}>
        {value ? (
          <motion.div
            key={value}
            initial={{ opacity: 0, y: 14, filter: "blur(10px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          >
            {children}
          </motion.div>
        ) : (
          <motion.div
            key="empty"
            className="tp-ghost-lines"
            exit={{ opacity: 0 }}
            aria-label="还没聊到"
          >
            {lines.map((w, i) => (
              <i key={i} style={{ width: `${w}%` }} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** 本人放上来的图片：缩略图，点开看大图 */
function Works({ pictures }: { pictures: { name: string; url: string }[] }) {
  const [at, setAt] = useState<number | null>(null);
  return (
    <>
      <ul className="tp-works">
        {pictures.map((p, i) => (
          <li key={p.url}>
            <button type="button" aria-label={`查看 ${p.name}`} onClick={() => setAt(i)}>
              {/* åç imgï¼本机临时预览 */}
              <img src={p.url} alt="" />
            </button>
          </li>
        ))}
      </ul>
      {at !== null && (
        <Viewer pictures={pictures} index={at} onIndex={setAt} onClose={() => setAt(null)} />
      )}
    </>
  );
}
