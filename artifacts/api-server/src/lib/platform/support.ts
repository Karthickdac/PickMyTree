import { and, eq, asc, inArray, sql } from "drizzle-orm";
import { db, workflowRecords, supportCases, supportMessages, supportAttachments, platformUsers, auditEvents, type WorkflowRecord, type SupportCase } from "@workspace/db";
import { type Actor, can, PlatformError } from "./access";
import { notify } from "./notifications";

export const supportStaff = (a: Actor) => can(a, ["support", "administrator", "super-administrator"]);
export const caseTransitions: Record<string, string[]> = {
  open: ["in-progress", "escalated"], "in-progress": ["escalated", "resolved"],
  escalated: ["in-progress", "resolved"], resolved: ["closed", "reopened"],
  reopened: ["in-progress", "escalated"], closed: ["reopened"],
};
export type SupportPolicySnapshot = {
  version: number;
  businessDays: "Mon-Fri" | "Mon-Sat" | "Every day";
  businessStart: string;
  businessEnd: string;
  normalResponseHours: number;
  normalResolutionHours: number;
  highResponseHours: number;
  highResolutionHours: number;
  urgentResponseHours: number;
  urgentResolutionHours: number;
};
type Reader = Pick<typeof db, "select">;
export async function currentSupportPolicy(reader: Reader): Promise<SupportPolicySnapshot | null> {
  const policies = await reader.select().from(workflowRecords).where(and(
    eq(workflowRecords.module, "support-policies"), eq(workflowRecords.status, "published"),
  )).limit(2);
  if (policies.length > 1) throw new Error("Multiple published support policies exist.");
  const policy = policies[0];
  if (!policy) return null;
  return {
    version: policy.version,
    businessDays: policy.data.businessDays as SupportPolicySnapshot["businessDays"],
    businessStart: String(policy.data.businessStart),
    businessEnd: String(policy.data.businessEnd),
    normalResponseHours: Number(policy.data.normalResponseHours),
    normalResolutionHours: Number(policy.data.normalResolutionHours),
    highResponseHours: Number(policy.data.highResponseHours),
    highResolutionHours: Number(policy.data.highResolutionHours),
    urgentResponseHours: Number(policy.data.urgentResponseHours),
    urgentResolutionHours: Number(policy.data.urgentResolutionHours),
  };
}

function addBusinessHours(start: Date, durationHours: number, policy: SupportPolicySnapshot) {
  const fields = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(start);
  const part = (type: string) => Number(fields.find(field => field.type === type)?.value);
  const localDate = new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  const [openHour, openMinute] = policy.businessStart.split(":").map(Number);
  const [closeHour, closeMinute] = policy.businessEnd.split(":").map(Number);
  const workingDays: Record<SupportPolicySnapshot["businessDays"], Set<string>> = {
    "Mon-Fri": new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]),
    "Mon-Sat": new Set(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]),
    "Every day": new Set(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]),
  };
  let remaining = durationHours * 60 * 60_000;
  for (let offset = 0; offset < 740; offset++) {
    const day = new Date(localDate.getTime() + offset * 24 * 60 * 60_000);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(day);
    if (!workingDays[policy.businessDays].has(weekday)) continue;
    const open = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), openHour, openMinute) - 330 * 60_000);
    const close = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), closeHour, closeMinute) - 330 * 60_000);
    const cursor = Math.max(start.getTime(), open.getTime());
    if (cursor >= close.getTime()) continue;
    const available = close.getTime() - cursor;
    if (remaining <= available) return new Date(cursor + remaining);
    remaining -= available;
  }
  throw new Error("Support policy deadline exceeds the supported business calendar.");
}

export function caseTargets(r: WorkflowRecord): SupportCase {
  const policy = r.data.supportPolicySnapshot as SupportPolicySnapshot | undefined;
  const severity = r.data.severity === "urgent" ? "urgent" : r.data.severity === "high" ? "high" : "normal";
  const responseHours = policy ? policy[`${severity}ResponseHours`] : severity === "urgent" ? 1 : severity === "high" ? 4 : 24;
  const resolutionHours = policy ? policy[`${severity}ResolutionHours`] : severity === "urgent" ? 8 : severity === "high" ? 24 : 72;
  return {
    ticketId: r.id,
    responseDueAt: policy ? addBusinessHours(r.createdAt, responseHours, policy) : new Date(r.createdAt.getTime() + responseHours * 3600000),
    resolutionDueAt: policy ? addBusinessHours(r.createdAt, resolutionHours, policy) : new Date(r.createdAt.getTime() + resolutionHours * 3600000),
    firstResponseAt: null, resolvedAt: null, rating: null, feedback: null,
  };
}
export async function findCase(a: Actor, id: string) {
  const [r] = await db.select().from(workflowRecords).where(and(eq(workflowRecords.id, id), eq(workflowRecords.module, "tickets")));
  if (!r || (!supportStaff(a) && r.customerId !== a.id)) throw new PlatformError(404, "Support case not found.");
  return r;
}
export async function caseDTO(a: Actor, r: WorkflowRecord, includeMessages = true) {
  const staff = supportStaff(a);
  const [saved] = await db.select().from(supportCases).where(eq(supportCases.ticketId, r.id));
  const meta = saved ?? caseTargets(r);
  const messages = includeMessages ? await db.select().from(supportMessages).where(and(
    eq(supportMessages.ticketId, r.id), staff ? undefined : eq(supportMessages.audience, "customer"),
  )).orderBy(asc(supportMessages.createdAt), asc(supportMessages.id)) : [];
  const attachments = messages.length ? await db.select().from(supportAttachments).where(and(
    eq(supportAttachments.ticketId, r.id), eq(supportAttachments.status, "attached"),
    inArray(supportAttachments.messageId, messages.map(m => m.id)),
  )) : [];
  const [owner] = r.assigneeId ? await db.select({ name: platformUsers.displayName }).from(platformUsers).where(eq(platformUsers.id, r.assigneeId)) : [];
  const finished = ["resolved", "closed"].includes(r.status);
  // Internal fields and note counts are never sent to the customer.
  const data = Object.fromEntries(["category", "severity", "description", "resolution", "harvestRemedy"]
    .filter(k => r.data[k] !== undefined).map(k => [k, r.data[k]]));
  return {
    record: { id: r.id, title: r.title, status: r.status, version: r.version, createdAt: r.createdAt.toISOString(), data,
      allowedTransitions: staff ? caseTransitions[r.status] ?? [] : finished ? ["reopened"] : [] },
    messages: messages.map(m => ({ id: m.id, authorName: m.authorName, audience: m.audience,
      body: m.body, createdAt: m.createdAt.toISOString(),
      attachments: attachments.filter(a => a.messageId === m.id && a.audience === m.audience).map(a => ({
        id: a.id, name: a.name, url: `/api/v1/support/cases/${r.id}/attachments/${a.id}/file`,
      })) })),
    staff, ownerId: staff ? r.assigneeId : null, ownerName: owner?.name ?? null,
    responseDueAt: meta.responseDueAt.toISOString(), resolutionDueAt: meta.resolutionDueAt.toISOString(),
    firstResponseAt: meta.firstResponseAt?.toISOString() ?? null, resolvedAt: meta.resolvedAt?.toISOString() ?? null,
    rating: meta.rating, feedback: meta.feedback,
    overdue: !finished && ((!meta.firstResponseAt && meta.responseDueAt.getTime() < Date.now()) || meta.resolutionDueAt.getTime() < Date.now()),
  };
}

let escalating = false;
export async function escalateOverdueCases() {
  if (escalating) return;
  escalating = true;
  try {
    // Targets are persisted for new cases. Legacy cases use the same documented
    // defaults until touched; SQL narrows candidates so a large queue cannot starve.
    const candidates = await db.select({ id: workflowRecords.id }).from(workflowRecords)
      .leftJoin(supportCases, eq(supportCases.ticketId, workflowRecords.id))
      .where(and(eq(workflowRecords.module, "tickets"), inArray(workflowRecords.status, ["open", "in-progress", "reopened"]),
        sql`(
          (${supportCases.firstResponseAt} IS NULL AND COALESCE(${supportCases.responseDueAt},
            ${workflowRecords.createdAt} + CASE ${workflowRecords.data}->>'severity' WHEN 'urgent' THEN interval '1 hour' WHEN 'high' THEN interval '4 hours' ELSE interval '24 hours' END) < now())
          OR COALESCE(${supportCases.resolutionDueAt}, ${workflowRecords.createdAt} +
            CASE ${workflowRecords.data}->>'severity' WHEN 'urgent' THEN interval '8 hours' WHEN 'high' THEN interval '24 hours' ELSE interval '72 hours' END) < now()
        )`)).orderBy(asc(workflowRecords.updatedAt)).limit(100);
    for (const { id } of candidates) await db.transaction(async tx => {
      const [r] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, id)).for("update");
      if (!r || !["open", "in-progress", "reopened"].includes(r.status)) return;
      const [saved] = await tx.select().from(supportCases).where(eq(supportCases.ticketId, id));
      const meta = saved ?? caseTargets(r);
      if ((meta.firstResponseAt || meta.responseDueAt.getTime() >= Date.now()) && meta.resolutionDueAt.getTime() >= Date.now()) return;
      await tx.insert(supportCases).values(meta).onConflictDoNothing();
      await tx.update(workflowRecords).set({ status: "escalated", version: r.version + 1, updatedAt: new Date() }).where(eq(workflowRecords.id, id));
      await tx.insert(auditEvents).values({ module: "tickets", recordId: id, action: "support-target-escalated",
        reason: "Response or resolution target elapsed", before: { status: r.status, version: r.version }, after: { status: "escalated", version: r.version + 1 } });
      if (r.customerId) await notify(tx, { userId: r.customerId, eventKey: `support:escalated:${id}:v${r.version + 1}`,
        title: "Your case has been escalated", body: `The support target elapsed and your case was escalated: ${r.title}`,
        titleTa: "உங்கள் கோரிக்கை மேல்நிலைக்கு அனுப்பப்பட்டது", bodyTa: `குறித்த நேரம் கடந்ததால் உங்கள் கோரிக்கை மேல்நிலைக்கு அனுப்பப்பட்டது: ${r.title}`,
        href: `/portal/support?case=${id}`, templateKey: "support-escalated", variables: { caseTitle: r.title } });
    });
  } finally { escalating = false; }
}
