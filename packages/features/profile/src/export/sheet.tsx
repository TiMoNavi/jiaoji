import type { ProfileData } from "@jiaoji/schema";
import { ProfilePaper } from "@jiaoji/web-kit/profile/profile-paper";
import { CONTACT_KIND_NAME } from "@jiaoji/web-kit/lib/me";
import qrcode from "qrcode-generator";
import type { ShareContact } from "./details";
import "./sheet.css";

type SheetProps = {
  profile: ProfileData;
  contacts: ShareContact[];
  address?: string | null;
  pendingCode?: boolean;
};

export function qrDrawing(address: string) {
  const qr = qrcode(0, "M");
  qr.addData(address);
  qr.make();
  const cells = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      if (qr.isDark(y, x)) path += "M" + x + " " + y + "h1v1h-1z";
    }
  }
  return { path, size: cells + 8 };
}

function HomeCode({ address }: { address: string }) {
  const { size, path } = qrDrawing(address);
  return (
    <div className="sheet-code">
      <svg
        width="112"
        height="112"
        viewBox={[-4, -4, size, size].join(" ")}
        role="img"
        aria-label="主页二维码"
        shapeRendering="crispEdges"
      >
        <rect x="-4" y="-4" width={size} height={size} fill="#fff" />
        <path d={path} fill="#181627" />
      </svg>
      <span>扫码打开我的主页</span>
    </div>
  );
}

export function ShareSheet({ profile, contacts, address, pendingCode }: SheetProps) {
  return (
    <div className="share-sheet">
      <ProfilePaper profile={profile} />
      <footer>
        <div className="sheet-signature">
          <div className="sheet-brand">
            <svg width="28" height="22" viewBox="0 0 28 22" aria-hidden>
              <circle cx="10" cy="11" r="9" fill="#744fe7" />
              <circle cx="18" cy="11" r="9" fill="#d2ed70" />
              <path fill="#332073" d="M14 2.94a9 9 0 0 1 0 16.12 9 9 0 0 1 0-16.12Z" />
            </svg>
            交集
          </div>
          {contacts.length > 0 && (
            <dl>
              {contacts.map(({ kind, value }, index) => (
                <div key={index}>
                  <dt>{CONTACT_KIND_NAME[kind]}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {address && <HomeCode address={address} />}
        {pendingCode && (
          <small>
            发布后生成
            <br />
            主页二维码
          </small>
        )}
      </footer>
    </div>
  );
}
