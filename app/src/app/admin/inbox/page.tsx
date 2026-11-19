import { requireUser } from "@/lib/session";
import Inbox from "./inbox";

export const dynamic = "force-dynamic";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  await requireUser(["ADMIN", "STAFF"]);
  return <Inbox initialId={(await searchParams).c ?? null} />;
}
