import { CloudState } from "@jiaoji/web-kit/sky";
import { Suspense } from "react";
import { InboxPage } from "@/components/flow/inbox-page";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export const metadata = { title: "收件箱 · 交集" };

export default function Page(props: Props) {
  return (
    <Suspense fallback={<CloudState role="status">正在打开收件箱…</CloudState>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: Props) {
  const query = await searchParams;
  return <InboxPage query={query} />;
}
