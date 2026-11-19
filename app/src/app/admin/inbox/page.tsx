import { requirePage } from "@/lib/session";
import Inbox from "./inbox";

export const dynamic = "force-dynamic";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  await requirePage(["ADMIN", "STAFF", "SELLER"]);
  return <Inbox initialId={(await searchParams).c ?? null} />;
}
