// Idempotent seed for Karthick's real farm (2026-12-26):
// Bhairava Farms, Saminathapuram, Natham, Dindigul — 500 mango trees,
// 100 each of Palamani, Imam Pasand, Kallamai, Senthooram, Kaasalattu.
// Farm/trees are listed publicly as a real catalogue (not sample), but no
// verification is claimed: authorityReviewed/provenanceVerified stay false,
// no photos/age/acreage are invented, and adoption eligibility still
// requires the app's approval flow (authority evidence, actual photos,
// inspection) in Manage. Re-runnable: deterministic UUIDs, updates in
// place, preserves uploaded imageIds.
import pg from "pg";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set; skipping Bhairava Farms seed.");
  process.exit(0);
}

export const BHAIRAVA_FARM_ID = "b4a10000-0000-4000-8000-000000000001";
const VARIETIES = [
  { variety: "Palamani", code: "PAL" },
  { variety: "Imam Pasand", code: "IMA" },
  { variety: "Kallamai", code: "KAL" },
  { variety: "Senthooram", code: "SEN" },
  { variety: "Kaasalattu", code: "KAA" },
];
const PER_VARIETY = 100;
const treeId = (seq) => `b4a20000-0000-4000-8000-${String(seq).padStart(12, "0")}`;

const farm = {
  id: BHAIRAVA_FARM_ID,
  title: "Bhairava Farms",
  data: {
    isSample: false,
    authorityReviewed: false,
    district: "Dindigul",
    location: "Saminathapuram, Natham",
    areaAcres: 0,
    description:
      "Bhairava Farms is a mango orchard at Saminathapuram, Natham, Dindigul, with 500 mango trees across five varieties — Palamani, Imam Pasand, Kallamai, Senthooram and Kaasalattu, 100 trees of each. Farm photos and verification details are being added, and adoptions open after verification.",
    imageIds: [],
  },
};

const trees = [];
VARIETIES.forEach(({ variety, code }, v) => {
  for (let n = 1; n <= PER_VARIETY; n++) {
    const seq = v * PER_VARIETY + n;
    trees.push({
      id: treeId(seq),
      title: `${variety} Mango · Tree ${n}`,
      data: {
        species: "Mango",
        variety,
        zone: `${variety} block`,
        age: "",
        farmId: BHAIRAVA_FARM_ID,
        condition: "Listed by the farm; individual tree inspection pending",
        treeCode: `BHA-${code}-${String(n).padStart(3, "0")}`,
        isSample: false,
        provenanceVerified: false,
        description: `${variety} mango tree at Bhairava Farms, Saminathapuram, Natham, Dindigul. Tree photos and inspection details will be added before adoptions open.`,
        imageIds: [],
      },
    });
  }
});

const canonical = (v) =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`
      : JSON.stringify(v);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
let changed = 0;
async function upsert(module, record, farmId) {
  const before = await client.query(
    "select title, status, farm_id, data from pat_workflow_records where id = $1",
    [record.id],
  );
  const existing = before.rows[0];
  // Preserve photos uploaded through Manage across re-seeds.
  const data = { ...record.data };
  if (existing && Array.isArray(existing.data?.imageIds) && existing.data.imageIds.length) {
    data.imageIds = existing.data.imageIds;
  }
  const same =
    existing &&
    existing.title === record.title &&
    existing.status === "listed" &&
    (existing.farm_id ?? null) === (farmId ?? null) &&
    canonical(existing.data) === canonical(data);
  if (same) return;
  await client.query(
    `insert into pat_workflow_records (id, module, title, status, farm_id, data)
     values ($1, $2, $3, 'listed', $4, $5)
     on conflict (id) do update
       set module = excluded.module, title = excluded.title,
           status = 'listed', farm_id = excluded.farm_id,
           data = excluded.data, version = pat_workflow_records.version + 1,
           updated_at = now()`,
    [record.id, module, record.title, farmId, JSON.stringify(data)],
  );
  changed++;
}
try {
  await client.query("begin");
  await upsert("farms", farm, null);
  for (const tree of trees) await upsert("trees", tree, BHAIRAVA_FARM_ID);
  if (changed) {
    await client.query(
      `insert into pat_audit_events (action, module, record_id, reason, after)
       values ('bhairava-farms-seeded', 'farms', $1, $2, $3)`,
      [
        BHAIRAVA_FARM_ID,
        "Seeded Bhairava Farms (Saminathapuram, Natham, Dindigul) with 500 mango trees, 100 each of Palamani, Imam Pasand, Kallamai, Senthooram, Kaasalattu; listed, not verified, adoptions not open",
        JSON.stringify({ trees: trees.length, perVariety: PER_VARIETY, changed }),
      ],
    );
  }
  await client.query("commit");
  console.log(
    `Bhairava Farms seed complete: 1 farm, ${trees.length} trees (${changed} inserted/updated).`,
  );
} catch (err) {
  await client.query("rollback").catch(() => {});
  throw err;
} finally {
  await client.end();
}
