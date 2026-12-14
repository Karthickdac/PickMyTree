import { and, eq, or, sql } from "drizzle-orm";
import { db, roleGrants, workflowRecords } from "@workspace/db";
import { businessDay } from "./adoption-eligibility";
import { notify } from "./notifications";

/**
 * Creates one durable in-app reminder for each due assessment and its currently
 * assigned agronomist. The event key makes retries and multiple API instances safe.
 */
export async function notifyDueAssessmentFollowups() {
  const today = businessDay();
  const due = await db.select({
    record: workflowRecords,
    userId: roleGrants.userId,
  }).from(workflowRecords).innerJoin(roleGrants, and(
    eq(roleGrants.userId, workflowRecords.assigneeId),
    eq(roleGrants.role, "agronomist"),
    or(
      eq(roleGrants.scope, "*"),
      sql`${roleGrants.scope} = ${workflowRecords.farmId}::text`,
    ),
  )).where(and(
    eq(workflowRecords.module, "assessments"),
    eq(workflowRecords.status, "approved"),
    sql`${workflowRecords.assigneeId} IS NOT NULL`,
    sql`(${workflowRecords.data}->>'followUpDate') IS NOT NULL`,
    sql`(${workflowRecords.data}->>'followUpDate') <= ${today}`,
  ));

  const unique = new Map(due.map(item => [`${item.record.id}:${item.userId}`, item]));
  for (const { record, userId } of unique.values()) {
    const followUpDate = String(record.data.followUpDate);
    await db.transaction(tx => notify(tx, {
      userId,
      eventKey: `assessment-follow-up:${record.id}:v${record.version}:${followUpDate}`,
      title: "Assessment follow-up is due",
      body: `Follow up on “${record.title}”, scheduled for ${followUpDate}. Review the farm record and document the outcome.`,
      titleTa: "மதிப்பீட்டு தொடர்நடவடிக்கை செய்ய வேண்டியுள்ளது",
      bodyTa: `${followUpDate} அன்று திட்டமிடப்பட்ட “${record.title}” மதிப்பீட்டின் தொடர்நடவடிக்கையைச் செய்து, பண்ணை பதிவில் முடிவைச் சேர்க்கவும்.`,
      href: "/workspace/assessments",
      templateKey: "assessment-follow-up",
      variables: { assessmentTitle: record.title, followUpDate },
    }));
  }
  return unique.size;
}
