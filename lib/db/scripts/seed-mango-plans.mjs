// Idempotent seed for Karthick's three Mango plans (2026-12-26).
// Plans are published scheme listings attached to the clearly labelled
// Vaigai Sample Farm and its two sample mango trees, so they are available
// for Razorpay Test Mode checkout verification only. They do not make the
// sample trees adoption-eligible, collect live payments, or grant any
// harvest entitlement. Re-attach to a verified real farm before launch.
import pg from "pg";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set; skipping mango plans seed.");
  process.exit(0);
}

const farmId = "d3f00000-0000-4000-8000-000000000001";
const treeIds = [
  "d3f20000-0000-4000-8000-000000000001", // Neelum Mango · Sample 1
  "d3f20000-0000-4000-8000-000000000002", // Alphonso Mango · Sample 2
];

const common = {
  species: "Mango",
  variety: "",
  farmId,
  treeIds,
  taxBps: 0,
  sharePercent: 100,
  enrollmentStart: null,
  enrollmentEnd: null,
  season: "2027",
  roundingRule: "nearest",
  qualityGrades:
    "Hand-picked, naturally ripened table-grade mangoes; minor natural blemishes are normal for farm fruit.",
  lossRules:
    "Fruit lost to weather, pests or natural drop before harvest is not replaced beyond the shortfall policy of the chosen plan.",
  fulfilmentMethods: ["delivery", "pickup"],
  deliveryFeePaise: 0,
  deliveryRegions: "PAN India (all India)",
  fulfilmentPolicy:
    "Harvest is delivered PAN India (all India) in seasonal batches as the fruit matures on the tree, or can be collected at the farm by appointment. Delivery charges are not included in the plan price and are not charged at checkout; they are payable by the customer at actuals at the time of delivery or pickup.",
  exclusions:
    "Delivery charges (payable by the customer at actuals at the time of delivery or pickup); travel, meals and personal expenses for farm visits; delivery outside India; remote locations where courier service is unavailable (farm pickup offered instead); fruit varieties other than the chosen tree.",
  risks:
    "Farming depends on weather, flowering and natural crop cycles. Harvest timing and quantity can vary by season; no yield or return is guaranteed.",
  renewalPolicy:
    "Plans do not renew automatically. Renewal for the next season is offered separately, subject to availability.",
  agreementVersion: "v1",
  legalReviewReference: "",
};

const sampleNote =
  " Note: this plan is currently listed against our clearly labelled sample farm and sample trees for checkout testing; it will be attached to a verified real farm before adoptions open.";

const plans = [
  {
    id: "d3f30000-0000-4000-8000-000000000001",
    name: "Mango Season Plan",
    configuration: {
      ...common,
      description:
        "50 kg of selected mangoes from the mango tree you choose, sent to you over one season, plus one farm visit to meet your tree. Delivery charges are payable at actuals at the time of delivery/pickup." +
        sampleNote,
      durationMonths: 12,
      feePaise: 599900,
      allocationType: "fixed-quantity",
      quantity: 50,
      unit: "kg",
      maxAdopters: 3,
      inclusions:
        "50 kg of selected mangoes from your chosen tree over one season; PAN India delivery (delivery charges payable at actuals at the time of delivery/pickup); 1 farm visit by appointment; season updates with photos of your tree.",
      shortfallPolicy:
        "If your tree yields less than 50 kg of suitable fruit in the season, we first top up from the same farm and variety where possible; any remaining shortfall is credited or refunded pro-rata.",
      cancellationPolicy:
        "You may cancel before the season's first harvest dispatch for a refund of the plan fee. After dispatch begins, refunds are pro-rata for the undelivered quantity.",
      terms:
        "Mango Season Plan: ₹5,999 for 50 kg of selected mangoes from your chosen tree over one season, plus delivery charges payable at actuals at the time of delivery/pickup, and including one farm visit by appointment. Harvest timing follows the natural season.",
    },
  },
  {
    id: "d3f30000-0000-4000-8000-000000000002",
    name: "Mango Full Harvest Plan",
    configuration: {
      ...common,
      description:
        "The entire harvest of the mango tree you choose for one season — every mango your tree gives, sent to you as it ripens — plus two farm visits. Delivery charges are payable at actuals at the time of delivery/pickup." +
        sampleNote,
      durationMonths: 12,
      feePaise: 1499900,
      allocationType: "exclusive-harvest",
      quantity: null,
      unit: "kg",
      maxAdopters: 1,
      inclusions:
        "Entire harvest of your chosen tree for one season; PAN India delivery in seasonal batches (delivery charges payable at actuals at the time of delivery/pickup); 2 farm visits by appointment; season updates with photos of your tree.",
      shortfallPolicy:
        "This plan is the full harvest of one tree, so quantity depends on the tree and the season and is not guaranteed. If the tree fails to fruit due to verified crop loss, we will offer a replacement tree of the same variety where possible, or a pro-rata credit or refund.",
      cancellationPolicy:
        "You may cancel before the season's first harvest dispatch for a refund of the plan fee. After dispatch begins, refunds are assessed pro-rata for the remaining season.",
      terms:
        "Mango Full Harvest Plan: ₹14,999 for the entire harvest of your chosen tree for one season, plus delivery charges payable at actuals at the time of delivery/pickup, and including two farm visits by appointment. Quantity depends on the tree and season; no yield is guaranteed.",
    },
  },
  {
    id: "d3f30000-0000-4000-8000-000000000003",
    name: "Mango Two-Season Harvest Plan",
    configuration: {
      ...common,
      description:
        "The entire harvest of the mango tree you choose for two seasons, with unlimited farm visits by appointment — your tree, your orchard home, for two full years of mangoes. Delivery charges are payable at actuals at the time of delivery/pickup." +
        sampleNote,
      durationMonths: 24,
      feePaise: 2499900,
      allocationType: "exclusive-harvest",
      quantity: null,
      unit: "kg",
      maxAdopters: 1,
      inclusions:
        "Entire harvest of your chosen tree for two seasons; PAN India delivery in seasonal batches (delivery charges payable at actuals at the time of delivery/pickup); unlimited farm visits by appointment; season updates with photos of your tree.",
      shortfallPolicy:
        "This plan is the full harvest of one tree across two seasons, so quantity depends on the tree and each season and is not guaranteed. If the tree fails to fruit in a season due to verified crop loss, we will offer a replacement tree of the same variety where possible, or a pro-rata credit or refund for that season.",
      cancellationPolicy:
        "You may cancel before the first season's first harvest dispatch for a refund of the plan fee. After dispatch begins, refunds are assessed pro-rata for the remaining season(s).",
      terms:
        "Mango Two-Season Harvest Plan: ₹24,999 for the entire harvest of your chosen tree for two seasons, plus delivery charges payable at actuals at the time of delivery/pickup, and including unlimited farm visits by appointment. Quantity depends on the tree and season; no yield is guaranteed.",
    },
  },
];

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const farm = await client.query(
    "select id from pat_workflow_records where id = $1 and module = 'farms'",
    [farmId],
  );
  if (!farm.rows.length) {
    throw new Error("Sample farm not found; run seed-sample.mjs first.");
  }
  await client.query("begin");
  for (const plan of plans) {
    const data = JSON.stringify({ configuration: plan.configuration });
    const before = await client.query(
      "select title, status, data from pat_workflow_records where id = $1",
      [plan.id],
    );
    const changed =
      !before.rows.length ||
      before.rows[0].title !== plan.name ||
      before.rows[0].status !== "published" ||
      JSON.stringify(before.rows[0].data) !== data;
    await client.query(
      `insert into pat_workflow_records (id, module, title, status, farm_id, data)
       values ($1, 'schemes', $2, 'published', $3, $4)
       on conflict (id) do update
         set module = 'schemes', title = excluded.title,
             status = 'published', farm_id = excluded.farm_id,
             data = excluded.data, updated_at = now()`,
      [plan.id, plan.name, farmId, data],
    );
    if (changed) {
      await client.query(
        `insert into pat_audit_events (action, module, record_id, reason, after)
         values ('mango-plan-seeded', 'schemes', $1, $2, $3)`,
        [
          plan.id,
          "Seeded Karthick's Mango plan as a published listing on the sample farm for Razorpay Test Mode checkout verification",
          JSON.stringify({
            name: plan.name,
            feePaise: plan.configuration.feePaise,
            allocationType: plan.configuration.allocationType,
            durationMonths: plan.configuration.durationMonths,
            sampleFarm: true,
          }),
        ],
      );
      console.log(`Seeded/updated Mango plan: ${plan.name} (${plan.id})`);
    } else {
      console.log(`Mango plan unchanged: ${plan.name} (${plan.id})`);
    }
  }
  await client.query("commit");
  console.log("Mango plans seed complete: 3 published plans.");
} catch (err) {
  await client.query("rollback").catch(() => {});
  throw err;
} finally {
  await client.end();
}
