/**
 * 9:16 活动海报。整张是一个 SVG：页面上直接显示，下载时原样转成 1080×1920 图片。
 * 视觉来源：docs/design/mockups/event-page.html。
 */
import { invitationSource, type PosterProps } from "./invitation";
import {
  descriptionFor,
  posterModel,
  posterPreview,
  type PosterSource,
  type PosterModel,
} from "./model";
import { People } from "./people";
import { IslandBackdrop } from "./island";
import type { Portraits } from "./portraits";
export type { PosterProps } from "./invitation";
import qrcode from "qrcode-generator";
import { fitTitle, textWidth, truncate, wrapText } from "./text-layout";
import { HEIGHT, WIDTH, SIDE, VIOLET, PosterBackdrop } from "./poster-art";

const INNER = WIDTH - SIDE * 2;
const INK = "#17142e";
const SOFT = "#5b5775";
const SANS = "'Noto Sans SC','Noto Sans CJK SC','PingFang SC','Microsoft YaHei',sans-serif";

function qrPath(value: string) {
  const code = qrcode(0, "M");
  code.addData(value);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      if (code.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
    }
  }
  return { size, path };
}

function layoutTags(keywords: string[]) {
  const placed: { text: string; x: number; row: number; width: number }[] = [];
  let x = 0;
  let row = 0;
  for (const text of keywords) {
    const width = textWidth(text, 11) + 20;
    if (x > 0 && x + width > INNER) {
      x = 0;
      row += 1;
    }
    placed.push({ text, x, row, width });
    x += width + 7;
  }
  return { placed, height: placed.length ? (row + 1) * 28 - 6 : 0 };
}

function layoutPoster(info: PosterModel, island: boolean) {
  const title = fitTitle(info.title || "活动名称", INNER, island ? 46 : 54);
  const titleLine = title.size * 1.15;
  const subtitle = info.subtitle ? truncate(info.subtitle, 16, INNER) : "";
  const tags = layoutTags(info.keywords);
  const intro = info.descriptionText ? wrapText(info.descriptionText, 12.6, INNER, 3) : [];
  // 从底部往上排，没填的内容整块省掉
  const stubTop = HEIGHT - 22 - 106;
  const infoTop = stubTop - 12 - (info.description.info.layout === "people" ? 84 : 70);
  let cursor = infoTop - 14;
  const introTop = (cursor -= intro.length * 22);
  if (intro.length) cursor -= 12;
  const tagsTop = (cursor -= tags.height);
  if (tags.height) cursor -= 14;
  const subtitleTop = (cursor -= subtitle ? 24 : 0);
  if (subtitle) cursor -= 6;
  const titleTop = cursor - title.lines.length * titleLine;
  return {
    title,
    titleLine,
    subtitle,
    tags,
    intro,
    stubTop,
    infoTop,
    introTop,
    tagsTop,
    subtitleTop,
    titleTop,
  };
}

type PosterLayout = ReturnType<typeof layoutPoster>;
function Header({ id, info }: { id: string; info: PosterModel }) {
  return (
    <>
      {info.organizer_name && (
        <g>
          <rect x={SIDE} y="23" width="22" height="22" rx="7" fill={`url(#${id}-shine)`} />
          <text x={SIDE + 30} y="39" fontSize="12.6" fontWeight="700">
            {truncate(info.organizer_name, 12.6, 180)}
          </text>
        </g>
      )}
      <rect x={WIDTH - SIDE - 74} y="23" width="74" height="22" rx="11" fill="#fff" opacity=".72" />
      <text x={WIDTH - SIDE - 37} y="38" fontSize="11" fontWeight="500" textAnchor="middle">
        {info.description.badge}
      </text>
    </>
  );
}

function Title({ id, layout }: { id: string; layout: PosterLayout }) {
  const { title, titleLine, titleTop, subtitleTop, subtitle } = layout;
  return (
    <>
      {title.lines.map((line, index) => (
        <text
          key={index}
          x={SIDE}
          y={titleTop + index * titleLine + title.size * 0.92}
          fontSize={title.size}
          fontWeight="900"
          fill={index > 0 && index === title.lines.length - 1 ? `url(#${id}-shine)` : INK}
        >
          {line}
        </text>
      ))}
      {subtitle && (
        <text x={SIDE} y={subtitleTop + 17} fontSize="16" fontWeight="500">
          {subtitle}
        </text>
      )}
    </>
  );
}

function KeywordTags({ tags, tagsTop }: PosterLayout) {
  return (
    <>
      {tags.placed.map((tag) => (
        <g key={tag.text} transform={`translate(${SIDE + tag.x} ${tagsTop + tag.row * 28})`}>
          <rect
            width={tag.width}
            height="22"
            rx="11"
            fill="#fff"
            fillOpacity=".82"
            stroke={VIOLET}
            strokeOpacity=".2"
          />
          <text
            x={tag.width / 2}
            y="15"
            fontSize="11"
            fontWeight="500"
            textAnchor="middle"
            fill={VIOLET}
          >
            {tag.text}
          </text>
        </g>
      ))}
    </>
  );
}

type DetailsProps = { id: string; info: PosterModel; infoTop: number; portraits?: Portraits };
function Details({ id, info, infoTop, portraits }: DetailsProps) {
  if (info.description.info.layout === "people")
    return <People id={id} model={info} top={infoTop} portraits={portraits} />;
  return (
    <g transform={`translate(${SIDE} ${infoTop})`}>
      <rect width={INNER} height="70" rx="13" fill="#fff" opacity=".7" />
      <line x1={INNER / 2} y1="12" x2={INNER / 2} y2="58" stroke={VIOLET} strokeOpacity=".16" />
      {info.columns.map((item, index) => (
        <g key={item.label} transform={`translate(${14 + (index * INNER) / 2} 0)`}>
          <text y="20" fontSize="10" fontWeight="700" letterSpacing="1.8" fill={VIOLET}>
            {item.label}
          </text>
          <text y="40" fontSize="14.4" fontWeight="700">
            {truncate(item.main, 14.4, 136)}
          </text>
          <text y="57" fontSize="10.4" fill={SOFT}>
            {truncate(item.sub, 10.4, 136)}
          </text>
        </g>
      ))}
    </g>
  );
}

type TicketProps = {
  stubTop: number;
  info: PosterModel;
  qr: ReturnType<typeof qrPath> | null;
};

function Ticket({ stubTop, info, qr }: TicketProps) {
  const { scan, size, spacing } = info.description.ticket;
  return (
    <g transform={`translate(${SIDE} ${stubTop})`}>
      <rect width={INNER} height="106" rx="14" fill="#fff" />
      {qr ? (
        <g transform={`translate(12 12) scale(${82 / qr.size})`}>
          <path d={qr.path} fill={INK} shapeRendering="crispEdges" />
        </g>
      ) : (
        <g>
          <rect x="12" y="12" width="82" height="82" rx="8" fill="#f1eeff" />
          <text x="53" y="57" fontSize="10" textAnchor="middle" fill={SOFT}>
            发布后生成
          </text>
        </g>
      )}
      <g transform="translate(110 0)">
        <text y="33" fontSize="15" fontWeight="900">
          {scan}
        </text>
        <text y="52" fontSize="10.4" fill={SOFT}>
          {info.meta}
        </text>
        <text y="85" fontSize={size} fontWeight="800" letterSpacing={spacing} fill={VIOLET}>
          {truncate(info.large, size, 180)}
        </text>
      </g>
    </g>
  );
}

export function Poster(props: PosterProps) {
  return <PosterGraphic id={props.id} source={invitationSource(props)} />;
}

function PosterIntro({ intro, introTop }: PosterLayout) {
  return intro.map((line, index) => (
    <text key={index} x={SIDE} y={introTop + index * 22 + 15} fontSize="12.6" fill="#46425f">
      {line}
    </text>
  ));
}

type GraphicProps = { id: string; source: PosterSource; variant?: string; portraits?: Portraits };
export function PosterGraphic({ id, source, variant, portraits }: GraphicProps) {
  const info = posterModel(source, descriptionFor(source.host, variant));
  const { background, url } = info;
  const artwork = background ? undefined : source.artwork;
  const layout = layoutPoster(info, !!artwork);
  const { titleTop, infoTop, stubTop } = layout;
  const qr = url ? qrPath(url) : null;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      fontFamily={SANS}
      fill={INK}
      role="img"
      aria-label={`${info.title || "活动"}的海报`}
    >
      {artwork ? (
        <IslandBackdrop id={id} art={artwork} titleTop={titleTop} />
      ) : (
        <PosterBackdrop
          id={id}
          art={info.description.art}
          titleTop={titleTop}
          infoTop={infoTop}
          background={source.host === "event" ? posterPreview(background, "screen") : background}
          organizer={info.organizer_name}
        />
      )}
      <Header id={id} info={info} />
      <Title id={id} layout={layout} />
      <KeywordTags {...layout} />
      <PosterIntro {...layout} />
      <Details id={id} info={info} infoTop={infoTop} portraits={portraits} />
      <Ticket stubTop={stubTop} info={info} qr={qr} />
    </svg>
  );
}
