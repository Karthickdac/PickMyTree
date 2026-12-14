import { and, eq, count, sql, gte, lt, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import {
  db, workflowRecords, adoptionOrders, supportCases, harvestLots, harvestLotRevisions,
  harvestAllocations, giftHarvestAllocations, harvestAllocationRuns, harvestFulfilments, harvestFulfilmentEvents,
  inventoryBatches, inventoryMovements, adoptionRefundRequests,
  giftOrders, giftCertificates,
} from "@workspace/db";
import { type Actor, can, PlatformError, visibleScope } from "./access";
import { moduleByKey } from "./modules";
import { businessDay, calendarDate } from "./adoption-eligibility";

type Metric = { key: string; group: string; label: string; value: number | null; unit: "count" | "paise" | "percent" | "hours" | "grams"; definition: string };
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
    documentMetric("tasks-due-today", "tasks", "Field work", "Tasks due today", "Unfinished authorized tasks created in the selected period with a valid due date equal to today in India.", sql`${workflowRecords.status} NOT IN ('completed','cancelled') AND ${workflowRecords.data}->>'dueDate' = ${businessDay()}`),
    documentMetric("tasks-overdue", "tasks", "Field work", "Overdue tasks", "Unfinished task records created in the period with an ISO due date before today in India.",
      sql`${workflowRecords.status} NOT IN ('completed','cancelled') AND ${workflowRecords.data}->>'dueDate' ~ '^\\d{4}-\\d{2}-\\d{2}$' AND ${workflowRecords.data}->>'dueDate' < to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`),
    documentMetric("tasks-blocked", "tasks", "Field work", "Blocked tasks", "Authorized task records created in the selected period that are currently blocked.", eq(workflowRecords.status, "blocked")),
    documentMetric("tasks-weather-delayed", "tasks", "Field work", "Weather-delayed tasks", "Authorized task records created in the selected period that are currently marked delayed by weather.", eq(workflowRecords.status, "delayed-by-weather")),
    documentMetric("tasks-unassigned", "tasks", "Field work", "Active tasks without an assignee", "Unfinished authorized tasks created in the selected period with no assigned worker.", and(sql`${workflowRecords.status} NOT IN ('completed','cancelled')`, isNull(workflowRecords.assigneeId))),
    documentMetric("support-open", "tickets", "Support", "Unresolved support cases", "Cases created in the period not currently resolved or closed.", sql`${workflowRecords.status} NOT IN ('resolved','closed')`),
    documentMetric("support-escalated", "tickets", "Support", "Escalated cases", "Cases created in the period currently escalated, whether manually or by target expiry.", eq(workflowRecords.status, "escalated")),
    documentMetric("privacy-pending", "privacy-requests", "Support", "Pending privacy requests", "Requests created in the period not completed. Retention review is not counted as deletion.", sql`${workflowRecords.status} <> 'completed'`),
    documentMetric("gifting-enquiries", "enquiries", "Gifting", "Gifting enquiries", "Recorded personal, wedding or corporate enquiries created in the period; not confirmed orders.", sql`${workflowRecords.data}->>'kind' IN ('personal','wedding','corporate')`),
    documentMetric("published-articles", "articles", "Content", "Published articles", "Reviewed articles created in the period whose current state is published.", eq(workflowRecords.status, "published")),
  ]);
  const harvestRoles = ["administrator", "super-administrator", "farm-manager", "agronomist", "harvest-operator"];
  const harvestGrants = a.grants.filter(g => harvestRoles.includes(g.role));
  const harvestFarmIds = [...new Set(harvestGrants.filter(g => g.scope !== "*").map(g => g.scope))];
  const harvestGlobal = harvestGrants.some(g => g.scope === "*");
  if (harvestGlobal || harvestFarmIds.length) {
    const lots = await db.select({ id: harvestLots.id, farmId: harvestLots.farmId, currentRevision: harvestLots.currentRevision })
      .from(harvestLots).where(and(
        eq(harvestLots.state, "verified"),
        harvestGlobal ? undefined : inArray(harvestLots.farmId, harvestFarmIds),
        input.from ? gte(harvestLots.harvestDate, input.from) : undefined,
        input.to ? lt(harvestLots.harvestDate, addCalendarDay(input.to)) : undefined,
      ));
    const revisions = lots.length ? await db.select({
      lotId: harvestLotRevisions.lotId, revision: harvestLotRevisions.revision, measurement: harvestLotRevisions.measurement,
    }).from(harvestLotRevisions).where(inArray(harvestLotRevisions.lotId, lots.map(lot => lot.id))) : [];
    const currentRevision = new Map(lots.map(lot => [lot.id, lot.currentRevision]));
    const totals = revisions.filter(row => currentRevision.get(row.lotId) === row.revision)
      .reduce((sum, row) => ({
        gross: sum.gross + BigInt(row.measurement.grossGrams),
        retained: sum.retained + BigInt(row.measurement.retainedGrams),
        rejected: sum.rejected + BigInt(row.measurement.rejectedGrams),
      }), { gross: 0n, retained: 0n, rejected: 0n });
    const safeNumber = (value: bigint) => value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
    metrics.push(
      { key: "harvest-lots-verified", group: "Harvest", label: "Verified harvest lots", value: lots.length, unit: "count",
        definition: "Lots independently verified for the selected harvest dates, current revision only, within farms you can access." },
      { key: "harvest-gross-grams", group: "Harvest", label: "Verified gross weight", value: safeNumber(totals.gross), unit: "grams",
        definition: "Gross measured grams from the current revision of verified lots harvested in the selected India calendar dates. Estimates and rejected lots are excluded." },
      { key: "harvest-retained-grams", group: "Harvest", label: "Verified retained weight", value: safeNumber(totals.retained), unit: "grams",
        definition: "Retained measured grams from the current revision of verified lots harvested in the selected India calendar dates. This is not customer allocation or delivered weight." },
      { key: "harvest-rejected-grams", group: "Harvest", label: "Verified rejected weight", value: safeNumber(totals.rejected), unit: "grams",
        definition: "Rejected measured grams from the current revision of verified lots harvested in the selected India calendar dates. This is not a customer shortfall calculation." },
    );
    if (mode === "live") {
      const allocationScope = and(
        eq(harvestLots.state, "verified"),
        eq(harvestLots.currentRevision, harvestAllocations.lotRevision),
        harvestGlobal ? undefined : inArray(harvestLots.farmId, harvestFarmIds),
        input.from ? gte(harvestLots.harvestDate, input.from) : undefined,
        input.to ? lt(harvestLots.harvestDate, addCalendarDay(input.to)) : undefined,
      );
      const allocations = await db.select({ grams: harvestAllocations.allocatedGrams })
        .from(harvestAllocations).innerJoin(harvestLots, eq(harvestLots.id, harvestAllocations.lotId))
        .where(allocationScope);
      const giftAllocations = await db.select({ grams: giftHarvestAllocations.allocatedGrams })
        .from(giftHarvestAllocations).innerJoin(harvestLots, eq(harvestLots.id, giftHarvestAllocations.lotId))
        .where(and(
          eq(harvestLots.state, "verified"),
          eq(harvestLots.currentRevision, giftHarvestAllocations.lotRevision),
          harvestGlobal ? undefined : inArray(harvestLots.farmId, harvestFarmIds),
          input.from ? gte(harvestLots.harvestDate, input.from) : undefined,
          input.to ? lt(harvestLots.harvestDate, addCalendarDay(input.to)) : undefined,
        ));
      const [runs] = await db.select({ n: count() }).from(harvestAllocationRuns)
        .innerJoin(harvestLots, eq(harvestLots.id, harvestAllocationRuns.lotId))
        .where(and(
          eq(harvestLots.state, "verified"),
          eq(harvestLots.currentRevision, harvestAllocationRuns.lotRevision),
          harvestGlobal ? undefined : inArray(harvestLots.farmId, harvestFarmIds),
          input.from ? gte(harvestLots.harvestDate, input.from) : undefined,
          input.to ? lt(harvestLots.harvestDate, addCalendarDay(input.to)) : undefined,
        ));
      const allAllocations = [...allocations, ...giftAllocations];
      const grams = allAllocations.reduce((sum, row) => sum + BigInt(row.grams), 0n);
      metrics.push(
        { key: "harvest-allocation-runs", group: "Harvest", label: "Processed allocation runs", value: runs?.n ?? 0, unit: "count",
          definition: "One-time allocation runs on verified current lot revisions, filtered by their India-local harvest date and authorized farm scope. A run can have zero allocations." },
        { key: "harvest-customer-allocations", group: "Harvest", label: "Customer yield allocations", value: allAllocations.length, unit: "count",
          definition: "Actual allocation records for live adoption orders and individual gift certificates on verified current harvest revisions in the selected dates." },
        { key: "harvest-allocated-grams", group: "Harvest", label: "Allocated yield", value: safeNumber(grams), unit: "grams",
          definition: "Measured grams assigned to customer entitlements under saved live scheme terms. This is not packed, delivered, received or sold produce." },
      );
      const fulfilmentScope = and(
        harvestGlobal ? undefined : inArray(harvestFulfilments.farmId, harvestFarmIds),
        start ? gte(harvestFulfilmentEvents.createdAt, start) : undefined,
        end ? lt(harvestFulfilmentEvents.createdAt, end) : undefined,
      );
      const eventCounts = await db.select({
        action: harvestFulfilmentEvents.action,
        total: count(),
      }).from(harvestFulfilmentEvents)
        .innerJoin(harvestFulfilments, eq(harvestFulfilments.id, harvestFulfilmentEvents.fulfilmentId))
        .where(fulfilmentScope)
        .groupBy(harvestFulfilmentEvents.action);
      const byAction = new Map(eventCounts.map(row => [row.action, Number(row.total)]));
      const [openExceptions] = await db.select({ total: count() }).from(harvestFulfilments)
        .where(and(
          harvestGlobal ? undefined : inArray(harvestFulfilments.farmId, harvestFarmIds),
          eq(harvestFulfilments.status, "exception"),
          start ? gte(harvestFulfilments.createdAt, start) : undefined,
          end ? lt(harvestFulfilments.createdAt, end) : undefined,
        ));
      metrics.push(
        { key: "fulfilment-packed", group: "Harvest fulfilment", label: "Packages packed", value: byAction.get("packed") ?? 0, unit: "count",
          definition: "Package records created during the selected event dates, from farms you can access. This is a staff-entered packing record, not independent weight verification." },
        { key: "fulfilment-ready", group: "Harvest fulfilment", label: "Packages marked ready", value: byAction.get("ready") ?? 0, unit: "count",
          definition: "Packages moved to ready during the selected India calendar event dates, from farms you can access." },
        { key: "fulfilment-dispatched", group: "Harvest fulfilment", label: "Packages marked dispatched", value: byAction.get("dispatch") ?? 0, unit: "count",
          definition: "Packages recorded as dispatched during the selected event dates. Carrier acceptance is not independently verified." },
        { key: "fulfilment-delivered", group: "Harvest fulfilment", label: "Packages marked delivered", value: byAction.get("delivered") ?? 0, unit: "count",
          definition: "Packages staff recorded as delivered during the selected event dates with a proof reference. This is not independent carrier confirmation." },
        { key: "fulfilment-collected", group: "Harvest fulfilment", label: "Packages marked collected", value: byAction.get("collected") ?? 0, unit: "count",
          definition: "Pickup packages staff recorded as collected during the selected event dates with a proof reference." },
        { key: "fulfilment-customer-receipts", group: "Harvest fulfilment", label: "Customer receipt confirmations", value: byAction.get("customer-receipt") ?? 0, unit: "count",
          definition: "Customer confirmations recorded during the selected event dates. A confirmation does not establish delivery quality or food-safety compliance." },
        { key: "fulfilment-open-exceptions", group: "Harvest fulfilment", label: "Open package exceptions", value: Number(openExceptions?.total ?? 0), unit: "count",
          definition: "Packages currently in exception among packages created during the selected period. This is a current-state count, not the number of exceptions raised in that period." },
      );
    }
  }
  const inventoryRoles = ["administrator", "super-administrator", "farm-manager", "agronomist"];
  const inventoryGrants = a.grants.filter(g => inventoryRoles.includes(g.role));
  const inventoryFarmIds = [...new Set(inventoryGrants.filter(g => g.scope !== "*").map(g => g.scope))];
  const inventoryGlobal = inventoryGrants.some(g => g.scope === "*");
  if (inventoryGlobal || inventoryFarmIds.length) {
    const movements = await db.select({
      type: inventoryMovements.type, deltaUnits: inventoryMovements.deltaUnits, unit: inventoryBatches.unit,
    }).from(inventoryMovements).innerJoin(inventoryBatches, eq(inventoryBatches.id, inventoryMovements.batchId))
      .where(and(
        inventoryGlobal ? undefined : inArray(inventoryBatches.farmId, inventoryFarmIds),
        start ? gte(inventoryMovements.createdAt, start) : undefined,
        end ? lt(inventoryMovements.createdAt, end) : undefined,
        inArray(inventoryMovements.type, ["received", "application", "adjustment", "recall"]),
      ));
    for (const unit of ["g", "ml", "item"] as const) {
      for (const [type, label, direction, definition] of [
        ["received", "Stock received", 1, "Integer stock units received into quarantine"],
        ["application", "Stock applied", -1, "Integer stock units recorded as applied to approved field tasks"],
        ["adjustment", "Stock loss", -1, "Integer stock units adjusted out after a reasoned stock loss"],
      ] as const) {
        const rows = movements.filter(row => row.unit === unit && row.type === type);
        if (!rows.length) continue;
        const total = rows.reduce((sum, row) => sum + BigInt(row.deltaUnits * direction), 0n);
        metrics.push({ key: `inventory-${type}-${unit}`, group: "Inventory", label: `${label} · ${unit}`,
          value: total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : null, unit: "count",
          definition: `${definition} (${unit}) during the selected period, from batches in farms you can access. These ledger entries are not supplier invoices or verified treatment outcomes.` });
      }
    }
    const recalls = movements.filter(row => row.type === "recall").length;
    metrics.push({ key: "inventory-recalls", group: "Inventory", label: "Batch recalls", value: recalls, unit: "count",
      definition: "Recall movements recorded in the selected period for batches in farms you can access. This is not a safety incident rate." });
  }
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
      expired: sql<number>`count(*) FILTER (WHERE ${adoptionOrders.state} = 'expired')`,
      capturedOrders: sql<number>`count(*) FILTER (WHERE ${adoptionOrders.paymentId} IS NOT NULL)`,
      collected: sql<string>`coalesce(sum(${adoptionOrders.totalPaise}) FILTER (WHERE ${adoptionOrders.paymentId} IS NOT NULL), 0)`,
      tax: sql<string>`coalesce(sum(${adoptionOrders.taxPaise}) FILTER (WHERE ${adoptionOrders.paymentId} IS NOT NULL), 0)`,
      delivery: sql<string>`coalesce(sum(${adoptionOrders.deliveryFeePaise}) FILTER (WHERE ${adoptionOrders.paymentId} IS NOT NULL), 0)`,
    }).from(adoptionOrders).where(and(eq(adoptionOrders.mode, mode), ...range(adoptionOrders.createdAt)));
    const orderCount = Number(result?.orders ?? 0);
    const activeCount = Number(result?.active ?? 0);
    const capturedOrderCount = Number(result?.capturedOrders ?? 0);
    metrics.push(
      { key: "orders", group: "Commerce", label: "Adoption checkout orders", value: orderCount, unit: "count", definition: `${mode === "test" ? "Non-live" : "Live"} adoption reservations created in the period, including expired holds and unpaid orders.` },
      { key: "captured-orders", group: "Commerce", label: "Captured adoption orders", value: capturedOrderCount, unit: "count", definition: "Orders created in the period with a server-verified captured payment ID, including orders still awaiting activation review." },
      { key: "checkout-capture-rate", group: "Commerce", label: "Checkout capture rate", value: orderCount ? Math.round((capturedOrderCount / orderCount) * 10000) / 100 : null, unit: "percent", definition: "Captured adoption orders divided by checkout reservations created in the same period and payment mode. No reservations means not recorded." },
      { key: "adoption-activation-rate", group: "Commerce", label: "Captured-to-active rate", value: capturedOrderCount ? Math.round((activeCount / capturedOrderCount) * 10000) / 100 : null, unit: "percent", definition: "Orders currently active divided by captured orders created in the same period and payment mode. This is not harvest fulfilment." },
      { key: "expired-holds", group: "Commerce", label: "Expired adoption holds", value: Number(result?.expired ?? 0), unit: "count", definition: "Orders created in the period whose current reservation state is expired." },
      { key: "active-adoptions", group: "Commerce", label: "Activated adoptions", value: activeCount, unit: "count", definition: "Orders created in the period currently in active state after captured-payment verification. This is not a measure of reconciled harvest fulfilment." },
      { key: "payment-review", group: "Commerce", label: "Orders requiring payment review", value: Number(result?.review ?? 0), unit: "count", definition: "Orders created in the period requiring payment/setup review; not all necessarily have captured funds." },
      { key: "captured", group: "Commerce", label: "Verified captured collections", value: Number(result?.collected ?? 0), unit: "paise", definition: "Gross order amounts with a server-verified captured payment ID. Includes funds awaiting adoption review; not provider settlements, revenue or profit." },
      { key: "tax", group: "Commerce", label: "Tax component collected", value: Number(result?.tax ?? 0), unit: "paise", definition: "Tax component recorded in captured adoption orders, not a tax filing or statutory invoice." },
      { key: "delivery", group: "Commerce", label: "Delivery component collected", value: Number(result?.delivery ?? 0), unit: "paise", definition: "Delivery fees in captured adoption orders; actual fulfilment costs are not recorded by this metric." },
    );
    const [giftCreated] = await db.select({ total: count() }).from(giftOrders).where(and(
      eq(giftOrders.mode, mode),
      start ? gte(giftOrders.createdAt, start) : undefined,
      end ? lt(giftOrders.createdAt, end) : undefined,
    ));
    const [giftPaid] = await db.select({
      total: count(),
      amount: sql<string>`COALESCE(SUM(${giftOrders.totalPaise}), 0)`,
    }).from(giftOrders).where(and(
      eq(giftOrders.mode, mode), eq(giftOrders.state, "active"), isNotNull(giftOrders.paidAt),
      start ? gte(giftOrders.paidAt, start) : undefined,
      end ? lt(giftOrders.paidAt, end) : undefined,
    ));
    const [giftCertificatesSummary] = await db.select({
      issued: count(),
      redeemed: sql<number>`count(*) FILTER (WHERE ${giftCertificates.claimedAt} IS NOT NULL)`,
    }).from(giftCertificates).innerJoin(giftOrders, eq(giftOrders.id, giftCertificates.orderId))
      .where(and(
        eq(giftOrders.mode, mode), eq(giftOrders.state, "active"), isNotNull(giftOrders.paidAt),
        start ? gte(giftOrders.paidAt, start) : undefined,
        end ? lt(giftOrders.paidAt, end) : undefined,
      ));
    const issued = Number(giftCertificatesSummary?.issued ?? 0);
    const redeemed = Number(giftCertificatesSummary?.redeemed ?? 0);
    const giftCollectionPaise = BigInt(giftPaid?.amount ?? "0");
    metrics.push(
      { key: "gift-batch-orders", group: "Gifting", label: "Gift batch orders", value: Number(giftCreated?.total ?? 0), unit: "count",
        definition: `${mode === "test" ? "Non-live" : "Live"} gift batch reservations created in the selected period, including unpaid and expired orders.` },
      { key: "gift-paid-batches", group: "Gifting", label: "Paid gift batches", value: Number(giftPaid?.total ?? 0), unit: "count",
        definition: `Gift batches in ${mode === "test" ? "non-live" : "live"} mode with a verified active state and payment date in the selected period.` },
      { key: "gift-collections", group: "Gifting", label: "Gift collections", value: giftCollectionPaise <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(giftCollectionPaise) : null, unit: "paise",
        definition: "Exact prepaid amounts for active gift batches, filtered by payment date and mode. Not bank settlement, revenue or profit." },
      { key: "gift-certificates-issued", group: "Gifting", label: "Gift certificates issued", value: issued, unit: "count",
        definition: "Individual redeemable certificates in paid gift batches whose payment date falls in the selected period." },
      { key: "gift-certificates-redeemed", group: "Gifting", label: "Certificates claimed", value: redeemed, unit: "count",
        definition: "Current claimed count among certificates issued in paid gift batches from the selected period; claim date may be later." },
      { key: "gift-claim-rate", group: "Gifting", label: "Gift certificate claim rate", value: issued ? Math.round((redeemed / issued) * 10000) / 100 : null, unit: "percent",
        definition: "Current claimed share of certificates in paid gift batches from the selected period. This cohort rate is not harvest delivery." },
    );
    if (mode === "live") {
      const [requests] = await db.select({
        total: count(),
        open: sql<number>`count(*) FILTER (WHERE ${adoptionRefundRequests.status} IN ('requested','approved','submitting','provider-pending','review-required'))`,
      }).from(adoptionRefundRequests).innerJoin(adoptionOrders, eq(adoptionOrders.id, adoptionRefundRequests.orderId))
        .where(and(
          eq(adoptionOrders.mode, "live"),
          start ? gte(adoptionRefundRequests.requestedAt, start) : undefined,
          end ? lt(adoptionRefundRequests.requestedAt, end) : undefined,
        ));
      const [processed] = await db.select({
        total: count(),
        amount: sql<string>`COALESCE(SUM(${adoptionRefundRequests.amountPaise}), 0)`,
      }).from(adoptionRefundRequests).innerJoin(adoptionOrders, eq(adoptionOrders.id, adoptionRefundRequests.orderId))
        .where(and(
          eq(adoptionOrders.mode, "live"), eq(adoptionRefundRequests.status, "processed"),
          isNotNull(adoptionRefundRequests.providerRefundId), isNotNull(adoptionRefundRequests.processedAt),
          start ? gte(adoptionRefundRequests.processedAt, start) : undefined,
          end ? lt(adoptionRefundRequests.processedAt, end) : undefined,
        ));
      const processedPaise = BigInt(processed?.amount ?? "0");
      metrics.push(
        { key: "refund-requests", group: "Commerce", label: "Refund requests", value: Number(requests?.total ?? 0), unit: "count",
          definition: "Customer refund requests created in the selected India calendar period for live adoption orders, regardless of current decision." },
        { key: "refunds-awaiting-action", group: "Commerce", label: "Refund requests still open", value: Number(requests?.open ?? 0), unit: "count",
          definition: "Requests created in the selected period that still need staff action, provider response or manual reconciliation. This reflects current status." },
        { key: "refunds-confirmed", group: "Commerce", label: "Provider-confirmed refunds", value: Number(processed?.total ?? 0), unit: "count",
          definition: "Refunds with a provider-confirmed processed status and saved refund ID, filtered by their recorded processing date." },
        { key: "refunds-confirmed-paise", group: "Commerce", label: "Provider-confirmed refund amount", value: processedPaise <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(processedPaise) : null, unit: "paise",
          definition: "Exact requested amounts for provider-confirmed processed refunds, filtered by processing date. This is not bank settlement, revenue or profit." },
      );
    }
  }
  if (!metrics.length) throw new PlatformError(403, "Your role does not have reporting access.");
  metrics.sort((a, b) => a.group.localeCompare(b.group) || a.key.localeCompare(b.key));
  return {
    generatedAt: new Date().toISOString(), mode, metrics,
    limitations: [
      "Date filters use India calendar days and record creation date, not fulfilment or bank settlement date.",
      "Non-live and live adoption payments are always reported separately. Inventory and support counts are not payment-mode-specific.",
      "Packing and delivery metrics are operator-recorded workflow events, not independent carrier confirmation. Realised sale proceeds, visit attendance and margin remain unavailable until their source workflows are recorded; they are not estimated from measured harvest or draft documents.",
      ...(mode === "test" ? ["Refund KPIs are omitted in non-live reports because customer refund processing is disabled for test orders."] : ["Refund amounts reflect provider-confirmed refund records, not bank settlement."]),
      "Gift certificate claims measure recipient account redemption, not harvest packing, delivery or fulfilment.",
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

function addCalendarDay(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
