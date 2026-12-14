import { and, eq, sql } from "drizzle-orm";
import { db, customerNotifications, workflowRecords, type CustomerNotification } from "@workspace/db";
import { renderNotificationText } from "./notification-template-config";

type Writer = Pick<typeof db, "insert" | "select">;
export async function notify(tx: Writer, input: {
  userId: string; eventKey: string; title: string; body: string;
  titleTa: string; bodyTa: string; href: string;
  templateKey?: string; variables?: Record<string, string>;
}) {
  let copy = { title: input.title, body: input.body, titleTa: input.titleTa, bodyTa: input.bodyTa };
  let templateVersion = "service-events-1";
  if (input.templateKey) {
    const templates = await tx.select().from(workflowRecords).where(and(
      eq(workflowRecords.module, "notification-templates"), eq(workflowRecords.status, "published"),
      sql`${workflowRecords.data}->>'templateKey' = ${input.templateKey}`,
    )).limit(2);
    if (templates.length > 1) throw new Error(`Multiple published templates exist for ${input.templateKey}.`);
    const template = templates[0];
    if (template) {
      copy = {
        title: renderNotificationText(String(template.data.titleEn ?? ""), input.variables),
        body: renderNotificationText(String(template.data.bodyEn ?? ""), input.variables),
        titleTa: renderNotificationText(String(template.data.titleTa ?? ""), input.variables),
        bodyTa: renderNotificationText(String(template.data.bodyTa ?? ""), input.variables),
      };
      templateVersion = `${input.templateKey}:${template.version}`;
    }
  }
  // In-app is the source of truth. No unconfigured email/SMS delivery is claimed.
  await tx.insert(customerNotifications).values({ userId: input.userId, eventKey: input.eventKey, ...copy, href: input.href, templateVersion })
    .onConflictDoNothing();
}
export function notificationDTO(n: CustomerNotification, language: unknown) {
  return {
    id: n.id, title: language === "ta" ? n.titleTa : n.title,
    body: language === "ta" ? n.bodyTa : n.body, href: n.href,
    readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString(),
  };
}
