import { and, eq, count, sql, gte, lt, inArray, type SQL } from "drizzle-orm";
import { db, workflowRecords, adoptionOrders, supportCases } from "@workspace/db";
import { type Actor, can, PlatformError, visibleScope } from "./access";
import { moduleByKey } from "./modules";
import { calendarDate } from "./adoption-eligibility";

type Metric = { key: string; group: string; label: string; value: number | null; unit: "count" | "paise" | "percent" | "hours"; definition: string };
export async function operationsReport(a: Actor, input: { mode?: "test" | "live"; from?: string; to?: string }) {
  const mode = input.mode ?? "live";
  if (input.from && !calendarDate(input.from) || input.to && !calendarDate(input.to)) throw new PlatformError(400, "Use valid calendar dates.");
  if (input.from && input.to && input.from > input.to) throw new PlatformError(400, "The start date must not follow the end date.");
  const start = input.from ? new Date(`${input.from}T00:00:00+05:30`) : undefined;
  const end = input.to ? new Date(new Date(`${input.to}T00:00:00+05:30`).getTime() + 86400000) : undefined;
  const metrics: Metric[] = [];
  const range = (column: typeof workflowRecords.createdAt | typeof adoptionOrders.createdAt) => [
    start ? gte(column, start) : undefined, end ? lt(column, end) : undefined,
  ];
  async function documentMetric(key: string, module: string, group: string, label: string, definition: string, extra?: SQL) {
    const m = moduleByKey(module);
    if (!m || !a.grants.some(g => g.role !== "customer" && g.role !== "farm-worker" && m.roles.includes(g.role))) return;
    const [result] = await db.select({ n: count() }).from(workflowRecords).where(and(eq(workflowRecords.module, module), visibleScope(a, m), ...range(workflowRecords.createdAt), extra));
    metrics.push({ key, group, label, definition, value: result?.n ?? 0, unit: "count" });
  }
  await Promise.all([
    documentMetric("farms", "farms", "Inventory", "Farm records", "Authorized farm records created in the selected period, including drafts."),
    documentMetric("trees", "trees", "Inventory", "Tree identities", "Authorized tree identities registered in the selected period, including unavailable and retired trees."),
    documentMetric("listed-trees", "trees", "Inventory", "Listed trees", "Currently listed or available tree records created in the period. Listing does not prove purchase eligibility.", inArray(workflowRecords.status, ["listed", "available"])),
    documentMetric("published-schemes", "schemes", "Inventory", "Published schemes", "Currently published or approved scheme records created in the selected period.", inArray(workflowRecords.status, ["published", "approved"])),
    documentMetric("tasks", "tasks", "Field work", "Created tasks", "Authorized field-task records created in the selected period."),
    documentMetric("tasks-completed", "tasks", "Field work", "Completed tasks", "Task records created in the period whose current state is completed.", eq(workflowRecords.status, "completed")),
    documentMetric("tasks-overdue", "tasks", "Field work", "Overdue tasks", "Unfinished task records created in the period with an ISO due date before today in India.",
      sql`${workflowRecords.status} NOT IN ('completed','cancelled') AND ${workflowRecords.data}->>'dueDate' ~ '^\\d{4}-\\d{2}-\\d{2}$' AND ${workflowRecords.data}->>'dueDate' < to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`),
    documentMetric("support-open", "tickets", "Support", "Unresolved support cases", "Cases created in the period not currently resolved or closed.", sql`${workflowRecords.status} NOT IN ('resolved','closed')`),
    documentMetric("support-escalated", "tickets", "Support", "Escalated cases", "Cases created in the period currently escalated, whether manually or by target expiry.", eq(workflowRecords.status, "escalated")),
    documentMetric("privacy-pending", "privacy-requests", "Support", "Pending privacy requests", "Requests created in the period not completed. Retention review is not counted as deletion.", sql`${workflowRecords.status} <> 'completed'`),
    documentMetric("gifting-enquiries", "enquiries", "Gifting", "Gifting enquiries", "Recorded personal, wedding or corporate enquiries created in the period; not confirmed orders.", sql`${workflowRecords.data}->>'kind' IN ('personal','wedding','corporate')`),
    documentMetric("published-articles", "articles", "Content", "Published articles", "Reviewed articles created in the period whose current state is published.", eq(workflowRecords.status, "published")),
  ]);
  if (can(a, ["support", "administrator", "super-administrator"])) {
    const [result] = await db.select({
      response: sql<string | null>`avg(extract(epoch FROM (${supportCases.firstResponseAt} - ${workflowRecords.createdAt})) / 3600)`,
      resolution: sql<string | null>`avg(extract(epoch FROM (${supportCases.resolvedAt} - ${workflowRecords.createdAt})) / 3600)`,
      rating: sql<string | null>`avg(${supportCases.rating}) * 20`,
    }).from(supportCases).innerJoin(workflowRecords, eq(workflowRecords.id, supportCases.ticketId)).where(and(...range(workflowRecords.createdAt)));
    metrics.push(
      { key: "response-hours", group: "Support", label: "Average first response", value: result?.response == null ? null : Number(result.response), unit: "hours", definition: "Average elapsed hours from original case creation to the recorded public staff response, among cases that received a reply. Reopened cases measure from original creation." },
      { key: "resolution-hours", group: "Support", label: "Average resolution time", value: result?.resolution == null ? null : Number(result.resolution), unit: "hours", definition: "Elapsed hours from original creation to the latest resolution, only for cases currently holding a resolution timestamp." },
      { key: "satisfaction", group: "Support", label: "Customer satisfaction", value: result?.rating == null ? null : Number(result.rating), unit: "percent", definition: "Average submitted 1–5 satisfaction score divided by 5, multiplied by 100. No ratings means unavailable, not zero." },
    );
  }
  if (can(a, ["finance", "administrator", "super-administrator"])) {
    const [result] = await db.select({
      orders: count(), active: sql<number>`count(*) FILTER (WHERE ${adoptionOrders.state} = 'active')`,
      review: sql<number>`count(*) FILTER (WHERE ${adoptionOrders.state} = 'payment-review')`,
      collected: sql<string>`coalesce(sum(${adoptionOrders.totalPaise}) FILTER (WHERE ${adoptionOrders.paymentId} IS NOT NULL), 0)`,
      tax: sql<string>`coalesce(sum(${adoptionOrders.taxPaise}) FILTER (WHERE ${adoptionOrders.paymentId} IS NOT NULL), 0)`,
      delivery: sql<string>`coalesce(sum(${adoptionOrders.deliveryFeePaise}) FILTER (WHERE ${adoptionOrders.paymentId} IS NOT NULL), 0)`,
    }).from(adoptionOrders).where(and(eq(adoptionOrders.mode, mode), ...range(adoptionOrders.createdAt)));
    metrics.push(
      { key: "orders", group: "Commerce", label: "Adoption checkout orders", value: result?.orders ?? 0, unit: "count", definition: `${mode === "test" ? "Non-live" : "Live"} adoption reservations created in the period, including expired holds and unpaid orders.` },
      { key: "active-adoptions", group: "Commerce", label: "Activated adoptions", value: Number(result?.active ?? 0), unit: "count", definition: "Orders created in the period currently in active state after captured-payment verification. This is not a measure of reconciled harvest fulfilment." },
      { key: "payment-review", group: "Commerce", label: "Orders requiring payment review", value: Number(result?.review ?? 0), unit: "count", definition: "Orders created in the period requiring payment/setup review; not all necessarily have captured funds." },
      { key: "captured", group: "Commerce", label: "Verified captured collections", value: Number(result?.collected ?? 0), unit: "paise", definition: "Gross order amounts with a server-verified captured payment ID. Includes funds awaiting adoption review; not provider settlements, revenue or profit." },
      { key: "tax", group: "Commerce", label: "Tax component collected", value: Number(result?.tax ?? 0), unit: "paise", definition: "Tax component recorded in captured adoption orders, not a tax filing or statutory invoice." },
      { key: "delivery", group: "Commerce", label: "Delivery component collected", value: Number(result?.delivery ?? 0), unit: "paise", definition: "Delivery fees in captured adoption orders; actual fulfilment costs are not recorded by this metric." },
    );
  }
  if (!metrics.length) throw new PlatformError(403, "Your role does not have reporting access.");
  metrics.sort((a, b) => a.group.localeCompare(b.group) || a.key.localeCompare(b.key));
  return {
    generatedAt: new Date().toISOString(), mode, metrics,
    limitations: [
      "Date filters use India calendar days and record creation date, not fulfilment or bank settlement date.",
      "Non-live and live adoption payments are always reported separately. Inventory and support counts are not payment-mode-specific.",
      "Visitor conversion, verified harvest allocation, refunds, realised sale proceeds, stock usage, visit attendance and margin are unavailable until their source workflows are recorded. They are not estimated from draft documents.",
      "Current status counts can change after the selected period. Unavailable averages are shown as not recorded, not as zero.",
    ],
  };
}
export function reportCSV(report: Awaited<ReturnType<typeof operationsReport>>) {
  const cell = (value: unknown) => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return "\ufeff" + [
    ["Group", "Metric", "Value", "Unit", "Definition", "Payment mode", "Generated at"],
    ...report.metrics.map(m => [m.group, m.label, m.value, m.unit, m.definition, report.mode, report.generatedAt]),
  ].map(row => row.map(cell).join(",")).join("\r\n");
}
