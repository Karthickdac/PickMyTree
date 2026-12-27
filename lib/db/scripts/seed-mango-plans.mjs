// Idempotent seed for Karthick's three Mango plans (2026-12-26).
// Plans are published scheme listings attached to Bhairava Farms
// (Saminathapuram, Natham, Dindigul) and its 500 mango trees (seeded by
// seed-bhairava-farms.mjs), available for Razorpay Test Mode checkout
// verification. They do not make trees adoption-eligible, collect live
// payments, or grant any harvest entitlement; adoptions open only after
// farm/tree verification through the approval flow.
import pg from "pg";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set; skipping mango plans seed.");
  process.exit(0);
}

const farmId = "b4a10000-0000-4000-8000-000000000001"; // Bhairava Farms
const treeIds = Array.from(
  { length: 500 },
  (_, i) => `b4a20000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
);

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

// Karthick's surplus-sale option for the Full Harvest plans (2026-12-26):
// after the adopter takes the quantity they require, the remaining saleable
// harvest can be sold in the local market at market price and the net
// amount sent to the adopter after deducting expenses. The app's
// sale-settlement fulfilment method sells the whole harvest as a mutually
// exclusive checkout choice and does not support this take-some/sell-rest
// split, so the wording says it is arranged with our team and confirmed
// before harvest rather than promising an in-app flow.
const surplusSale = {
  fulfilmentPolicy:
    common.fulfilmentPolicy +
    " Surplus-sale option: instead of taking the entire harvest, you may take the quantity your family requires and ask our team to sell the remaining saleable harvest in the local market. This is arranged with our team and confirmed before harvest; it is not selected at checkout. The surplus is sold at the prevailing local market price on the day of sale, and the net amount — after deducting actual expenses such as harvest labour, packing, transport and market commission/fees, shown item by item — is transferred to you with a sale statement (quantity sold, rate, expenses, net amount and date). Only saleable-grade fruit is offered for sale; fruit that is damaged, overripe or unsold cannot be sold and earns nothing. Market prices vary by day, season and quality, so no sale price, amount or return is guaranteed, and this option is not an investment.",
  exclusions:
    common.exclusions +
    " Any guaranteed surplus-sale price or amount (the local market price on the sale day applies, with expenses deducted at actuals).",
  risks:
    common.risks +
    " Surplus-sale proceeds, if you choose that option, depend on the quantity of saleable fruit and the local market price on the sale day, less actual expenses; they can be small or nil and are never guaranteed.",
};

const surplusInclusion =
  "Surplus-sale option: take what your family needs, and we can sell the remaining harvest in the local market and send you the net amount after expenses";

const surplusDescription =
  " Take what your family needs; if you wish, we can sell the remaining harvest in the local market at the prevailing market price and send you the net amount after deducting expenses, with an itemised sale statement. No sale amount is guaranteed.";

const surplusTerms =
  " Surplus-sale option: you may take the quantity you require and ask our team (confirmed before harvest) to sell the remaining saleable harvest in the local market at the prevailing market price; the net amount after deducting actual expenses (harvest labour, packing, transport, market commission/fees), shown item by item in a sale statement, is transferred to you. Damaged, overripe or unsold fruit earns nothing, and no sale price, amount or return is guaranteed.";

const sampleNote =
  " Note: this plan is listed against Bhairava Farms, Saminathapuram, Natham, Dindigul. Adoptions are not open yet — checkout is currently in Razorpay Test Mode for verification, and sales open after farm and tree verification.";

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
      ...surplusSale,
      description:
        "The entire harvest of the mango tree you choose for one season — every mango your tree gives, sent to you as it ripens — plus two farm visits. Delivery charges are payable at actuals at the time of delivery/pickup." +
        surplusDescription +
        sampleNote,
      durationMonths: 12,
      feePaise: 1499900,
      allocationType: "exclusive-harvest",
      quantity: null,
      unit: "kg",
      maxAdopters: 1,
      inclusions:
        "Entire harvest of your chosen tree for one season; PAN India delivery in seasonal batches (delivery charges payable at actuals at the time of delivery/pickup); " +
        surplusInclusion +
        "; 2 farm visits by appointment; season updates with photos of your tree.",
      shortfallPolicy:
        "This plan is the full harvest of one tree, so quantity depends on the tree and the season and is not guaranteed. If the tree fails to fruit due to verified crop loss, we will offer a replacement tree of the same variety where possible, or a pro-rata credit or refund.",
      cancellationPolicy:
        "You may cancel before the season's first harvest dispatch for a refund of the plan fee. After dispatch begins, refunds are assessed pro-rata for the remaining season.",
      terms:
        "Mango Full Harvest Plan: ₹14,999 for the entire harvest of your chosen tree for one season, plus delivery charges payable at actuals at the time of delivery/pickup, and including two farm visits by appointment. Quantity depends on the tree and season; no yield is guaranteed." +
        surplusTerms,
    },
  },
  {
    id: "d3f30000-0000-4000-8000-000000000003",
    name: "Mango Two-Season Harvest Plan",
    configuration: {
      ...common,
      ...surplusSale,
      description:
        "The entire harvest of the mango tree you choose for two seasons, with unlimited farm visits by appointment — your tree, your orchard home, for two full years of mangoes. Delivery charges are payable at actuals at the time of delivery/pickup." +
        surplusDescription +
        sampleNote,
      durationMonths: 24,
      feePaise: 2499900,
      allocationType: "exclusive-harvest",
      quantity: null,
      unit: "kg",
      maxAdopters: 1,
      inclusions:
        "Entire harvest of your chosen tree for two seasons; PAN India delivery in seasonal batches (delivery charges payable at actuals at the time of delivery/pickup); " +
        surplusInclusion +
        "; unlimited farm visits by appointment; season updates with photos of your tree.",
      shortfallPolicy:
        "This plan is the full harvest of one tree across two seasons, so quantity depends on the tree and each season and is not guaranteed. If the tree fails to fruit in a season due to verified crop loss, we will offer a replacement tree of the same variety where possible, or a pro-rata credit or refund for that season.",
      cancellationPolicy:
        "You may cancel before the first season's first harvest dispatch for a refund of the plan fee. After dispatch begins, refunds are assessed pro-rata for the remaining season(s).",
      terms:
        "Mango Two-Season Harvest Plan: ₹24,999 for the entire harvest of your chosen tree for two seasons, plus delivery charges payable at actuals at the time of delivery/pickup, and including unlimited farm visits by appointment. Quantity depends on the tree and season; no yield is guaranteed." +
        surplusTerms,
    },
  },
];

const canonical = (v) =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`
      : JSON.stringify(v);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const farm = await client.query(
    "select id from pat_workflow_records where id = $1 and module = 'farms'",
    [farmId],
  );
  if (!farm.rows.length) {
    throw new Error("Bhairava Farms not found; run seed-bhairava-farms.mjs first.");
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
      canonical(before.rows[0].data) !== canonical(JSON.parse(data));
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
          "Seeded Karthick's Mango plan as a published listing on Bhairava Farms for Razorpay Test Mode checkout verification",
          JSON.stringify({
            name: plan.name,
            feePaise: plan.configuration.feePaise,
            allocationType: plan.configuration.allocationType,
            durationMonths: plan.configuration.durationMonths,
            farm: "Bhairava Farms",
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
