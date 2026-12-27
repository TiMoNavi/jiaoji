import { InboxPage } from "@/components/flow/inbox-page";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Page({ searchParams }: Props) {
  const query = await searchParams;
  return <InboxPage query={query} />;
}
