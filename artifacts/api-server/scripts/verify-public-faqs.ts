import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { db, pool, workflowRecords, type WorkflowRecord } from "@workspace/db";
import type { Actor } from "../src/lib/platform/access";
import { allowedTransitions } from "../src/lib/platform/records";
import { moduleByKey } from "../src/lib/platform/modules";
import publicRoutes from "../src/routes/platform-public";

const schema = `verification_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
const priorOptions = pool.options.options;
await admin.query(`CREATE SCHEMA "${schema}"`);
await admin.query(`CREATE TABLE "${schema}"."pat_workflow_records" (LIKE public."pat_workflow_records" INCLUDING ALL)`);
pool.options.options = `${priorOptions ?? ""} -c search_path=${schema},public`.trim();
const app = express();
app.use("/api", publicRoutes);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address();
assert(address && typeof address !== "string");

try {
  await db.insert(workflowRecords).values([
    {
      module: "faqs", title: "How do harvest schemes work?", status: "published", createdAt: new Date("2026-01-01T00:00:00Z"),
      data: { category: "Plans", questionEn: "How do harvest schemes work?", answerEn: "Review the terms before paying.", questionTa: "அறுவடைத் திட்டங்கள் எப்படிச் செயல்படுகின்றன?", answerTa: "கட்டணம் செலுத்தும் முன் விதிகளைப் படியுங்கள்." },
    },
    {
      module: "faqs", title: "Where are the farms?", status: "published", createdAt: new Date("2026-01-02T00:00:00Z"),
      data: { category: "Farm visits", questionEn: "Where are the farms?", answerEn: "See the listed farm profiles.", questionTa: "பண்ணைகள் எங்கு உள்ளன?", answerTa: "பட்டியலிடப்பட்ட பண்ணை விவரங்களைப் பாருங்கள்." },
    },
    {
      module: "faqs", title: "Draft FAQ", status: "draft",
      data: { category: "Plans", questionEn: "Unpublished?", answerEn: "No.", questionTa: "வெளியிடப்படவில்லையா?", answerTa: "இல்லை." },
    },
    {
      module: "faqs", title: "Incomplete FAQ", status: "published",
      data: { category: "Plans", questionEn: "Missing translation?", answerEn: "No Tamil answer." },
    },
  ]);
  const bannerBase = {
    eyebrowEn: "Tree adoption", eyebrowTa: "மரத் தத்தெடுப்பு",
    line1En: "Your Tree.", line2En: "Your Harvest.", line3En: "Your Nature.",
    line1Ta: "உங்கள் மரம்.", line2Ta: "அதன் மகசூல்.", line3Ta: "இயற்கை நெருக்கம்.",
    descriptionEn: "Learn about a tree and its harvest scheme.", descriptionTa: "மரம் மற்றும் அதன் அறுவடைத் திட்டத்தை அறியுங்கள்.",
  };
  await db.insert(workflowRecords).values([
    { module: "home-banners", title: "Older", status: "published", createdAt: new Date("2026-01-01T00:00:00Z"), updatedAt: new Date("2026-01-01T00:00:00Z"), data: bannerBase },
    { module: "home-banners", title: "Current", status: "published", createdAt: new Date("2026-01-02T00:00:00Z"), updatedAt: new Date("2026-01-02T00:00:00Z"), data: { ...bannerBase, line1En: "Current headline." } },
    { module: "home-banners", title: "Incomplete", status: "published", createdAt: new Date("2026-01-04T00:00:00Z"), updatedAt: new Date("2026-01-04T00:00:00Z"), data: { ...bannerBase, descriptionTa: "" } },
    { module: "home-banners", title: "Draft", status: "draft", createdAt: new Date("2026-01-05T00:00:00Z"), updatedAt: new Date("2026-01-05T00:00:00Z"), data: { ...bannerBase, line1En: "Unpublished headline." } },
  ]);
  await db.insert(workflowRecords).values([
    {
      module: "articles", title: "Caring for a tree", status: "published",
      data: {
        category: "Cultivation", titleTa: "மரத்தைப் பராமரித்தல்", categoryTa: "சாகுபடி",
        excerpt: "Seasonal care for a healthy tree.", excerptTa: "ஆரோக்கியமான மரத்திற்கான பருவகாலப் பராமரிப்பு.",
        body: "Observe the soil before watering.", bodyTa: "நீர் பாய்ச்சுவதற்கு முன் மண்ணை கவனியுங்கள்.",
        readingMinutes: 3,
      },
    },
    {
      module: "articles", title: "Untranslated article", status: "published",
      data: { category: "Cultivation", excerpt: "English only", body: "English only", readingMinutes: 2 },
    },
  ]);

  const articleModule = moduleByKey("articles")!;
  const reviewer: Actor = {
    id: "reviewer", authId: "reviewer", displayName: "Reviewer", profile: {},
    grants: [{ role: "administrator", scope: "*" }], recentMfa: true,
  };
  const draft = {
    status: "draft", createdBy: "author", farmId: null, assigneeId: null,
    data: { titleTa: "", categoryTa: "", excerptTa: "", bodyTa: "" },
  } as WorkflowRecord;
  assert.deepEqual(allowedTransitions(reviewer, articleModule, draft), ["archived"]);
  assert.deepEqual(allowedTransitions(reviewer, articleModule, {
    ...draft, data: { titleTa: "மரத்தைப் பராமரித்தல்", categoryTa: "சாகுபடி", excerptTa: "தமிழ் அறிமுகம்", bodyTa: "தமிழ் கட்டுரை." },
  }), ["published", "archived"]);
  console.log("PASS article publication is blocked until every Tamil field is present");

  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/public/faqs`);
  assert.equal(response.status, 200);
  const items = await response.json() as Array<Record<string, unknown>>;
  assert.equal(items.length, 2);
  assert.equal(items[0]?.questionEn, "How do harvest schemes work?");
  assert.equal(items[0]?.questionTa, "அறுவடைத் திட்டங்கள் எப்படிச் செயல்படுகின்றன?");
  assert.equal(items[1]?.questionEn, "Where are the farms?");
  assert.equal(JSON.stringify(items).includes("Unpublished?"), false);
  assert.equal(JSON.stringify(items).includes("Missing translation?"), false);
  console.log("PASS public FAQ route returns only complete published English/Tamil answers in stable order");
  const articlesResponse = await fetch(`http://127.0.0.1:${address.port}/api/v1/public/articles`);
  assert.equal(articlesResponse.status, 200);
  const articles = await articlesResponse.json() as Array<Record<string, unknown>>;
  assert.equal(articles.length, 1);
  assert.equal(articles[0]?.titleTa, "மரத்தைப் பராமரித்தல்");
  assert.equal(articles[0]?.bodyTa, "நீர் பாய்ச்சுவதற்கு முன் மண்ணை கவனியுங்கள்.");
  console.log("PASS public articles include reviewed Tamil translations and omit incomplete content");
  const bannerResponse = await fetch(`http://127.0.0.1:${address.port}/api/v1/public/home-banner`);
  assert.equal(bannerResponse.status, 200);
  const banner = await bannerResponse.json() as Record<string, unknown>;
  assert.equal(banner.line1En, "Current headline.");
  assert.equal(banner.line1Ta, "உங்கள் மரம்.");
  console.log("PASS homepage uses the newest complete bilingual published banner and ignores drafts");
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  pool.options.options = priorOptions;
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
