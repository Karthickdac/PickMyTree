// Idempotent sample catalogue seed for a fresh deployment database.
// Mirrors artifacts/api-server/scripts/seed-sample-farm.ts without the
// object-storage photos, so it can run anywhere DATABASE_URL is available.
// Everything inserted is clearly labelled sample data: not inspected, no
// harvest or adoption entitlement claimed.
import pg from "pg";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set; skipping sample seed.");
  process.exit(0);
}

const farmId = "d3f00000-0000-4000-8000-000000000001";
const trees = [
  { species: "Mango", variety: "Neelum", zone: "Block A", age: "6 years" },
  { species: "Mango", variety: "Alphonso", zone: "Block A", age: "7 years" },
  { species: "Guava", variety: "Lucknow 49", zone: "Block B", age: "4 years" },
  { species: "Guava", variety: "Allahabad Safeda", zone: "Block B", age: "5 years" },
  { species: "Coconut", variety: "East Coast Tall", zone: "Block C", age: "9 years" },
  { species: "Coconut", variety: "Dwarf", zone: "Block C", age: "6 years" },
];

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const existing = await client.query(
    "select id from pat_workflow_records where id = $1",
    [farmId],
  );
  if (existing.rows.length) {
    console.log("Sample farm already exists; seed skipped.");
  } else {
    await client.query("begin");
    await client.query(
      `insert into pat_workflow_records (id, module, title, status, data)
       values ($1, 'farms', 'Vaigai Sample Farm', 'listed', $2)
       on conflict (id) do nothing`,
      [
        farmId,
        JSON.stringify({
          isSample: true,
          authorityReviewed: false,
          district: "Dindigul",
          location: "Illustrative Madurai–Dindigul orchard; not a visit address",
          areaAcres: 6.5,
          description:
            "An editable sample farm with mango, guava and coconut trees. Replace this test content as you explore farm management. This is not a registered operating farm.",
          imageIds: [],
        }),
      ],
    );
    for (const [index, t] of trees.entries()) {
      const name = `${t.variety} ${t.species} · Sample ${index + 1}`;
      await client.query(
        `insert into pat_workflow_records (id, module, title, status, farm_id, data)
         values ($1, 'trees', $2, 'listed', $3, $4)
         on conflict (id) do nothing`,
        [
          `d3f20000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
          name,
          farmId,
          JSON.stringify({
            ...t,
            farmId,
            condition: "Sample record — not physically inspected",
            treeCode: `SAMPLE-${t.species.slice(0, 3).toUpperCase()}-${String(index + 1).padStart(3, "0")}`,
            isSample: true,
            provenanceVerified: false,
            description: `Editable sample ${t.variety} ${t.species.toLowerCase()} profile. No inspection, harvest or adoption entitlement is claimed.`,
            imageIds: [],
          }),
        ],
      );
    }
    await client.query(
      `insert into pat_audit_events (action, module, record_id, reason, after)
       values ('sample-inventory-created', 'farms', $1, $2, $3)`,
      [
        farmId,
        "Seeded clearly labelled sample catalogue for deployment verification",
        JSON.stringify({ sample: true, trees: trees.length }),
      ],
    );
    await client.query("commit");
    console.log("Seeded Vaigai Sample Farm with six sample trees.");
  }
} catch (err) {
  await client.query("rollback").catch(() => {});
  throw err;
} finally {
  await client.end();
}
