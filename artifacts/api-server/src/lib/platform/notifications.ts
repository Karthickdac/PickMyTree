import { db, customerNotifications, type CustomerNotification } from "@workspace/db";

type Writer = Pick<typeof db, "insert">;
export async function notify(tx: Writer, input: {
  userId: string; eventKey: string; title: string; body: string;
  titleTa: string; bodyTa: string; href: string;
}) {
  // In-app is the source of truth. No unconfigured email/SMS delivery is claimed.
  await tx.insert(customerNotifications).values({ ...input, templateVersion: "service-events-1" })
    .onConflictDoNothing();
}
export function notificationDTO(n: CustomerNotification, language: unknown) {
  return {
    id: n.id, title: language === "ta" ? n.titleTa : n.title,
    body: language === "ta" ? n.bodyTa : n.body, href: n.href,
    readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString(),
  };
}
