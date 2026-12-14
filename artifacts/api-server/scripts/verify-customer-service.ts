import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { and, eq, count } from "drizzle-orm";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { db, pool, platformUsers, roleGrants, workflowRecords, supportMessages, supportAttachments, supportCases, customerNotifications, auditEvents, adoptionOrders, adoptionApprovals, harvestLots, harvestAllocations, careOfferEvents, careOrders } from "@workspace/db";
import service from "../src/routes/customer-service";
import access from "../src/routes/access-management";
import account from "../src/routes/platform-account";
import workspace from "../src/routes/platform-workspace";
import passports from "../src/routes/passport";
import observationEvidenceRouter from "../src/routes/observation-evidence";
import productSafetyEvidenceRouter from "../src/routes/product-safety-evidence";
import fieldTaskEvidenceRouter from "../src/routes/field-task-evidence";
import farmAuthorityEvidenceRouter from "../src/routes/farm-authority-evidence";
import reports from "../src/routes/operations-reports";
import careCommerce from "../src/routes/care-commerce";
import { PlatformError } from "../src/lib/platform/errors";
import { caseTargets, escalateOverdueCases } from "../src/lib/platform/support";
import { contentBlockers } from "../src/lib/platform/adoption-eligibility";
import { notifyDueAssessmentFollowups } from "../src/lib/platform/assessment-followups";
import { ObjectStorageService } from "../src/lib/objectStorage";

// Isolated private-schema API harness. No app authentication bypass, external
// messaging, gateway calls or real customer/catalogue changes are involved.
const schema = `verification_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
const names = await admin.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'");
await admin.query(`CREATE SCHEMA "${schema}"`);
for (const { tablename } of names.rows) await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
pool.options.options = `${pool.options.options ?? ""} -c search_path=${schema},public`.trim();
assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);
const people = [
  { key: "owner", role: "super-administrator", mfa: true },
  { key: "admin", role: "administrator", mfa: true },
  { key: "support", role: "support", mfa: true },
  { key: "no-mfa", role: "super-administrator", mfa: false },
  { key: "customer", role: "customer", mfa: false },
  { key: "other", role: "customer", mfa: false },
  { key: "worker", role: "farm-worker", mfa: true },
  { key: "reviewer", role: "content-manager", mfa: true },
  { key: "agronomist", role: "agronomist", mfa: true },
  { key: "agronomist-other", role: "agronomist", mfa: true },
].map((p, i) => ({ ...p, id: randomUUID(), subject: `sms|isolated-${schema}-${i}`, phone: `+91900000200${i}` }));
const person = (key: string) => people.find(p => p.key === key)!;
const app = express(); app.use(express.json());
app.use((req, _res, next) => {
  const p = people.find(p => p.key === req.get("x-isolated-persona"));
  if (p) {
    req.oidc = { isAuthenticated: () => true, user: { sub: p.subject }, idTokenClaims: {
      iss: "https://verification.invalid/", sub: p.subject, amr: p.mfa ? ["sms", "mfa"] : ["sms"], auth_time: Math.floor(Date.now() / 1000),
    } } as never;
    req.patSession = { mobileIdentity: { subject: p.subject, phone: p.phone } };
  }
  next();
});
app.use("/api", service, access, account, workspace, passports, observationEvidenceRouter, productSafetyEvidenceRouter, fieldTaskEvidenceRouter, farmAuthorityEvidenceRouter, reports, careCommerce);
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (!(error instanceof PlatformError) && error?.name !== "ZodError") console.error(error);
  res.status(error instanceof PlatformError ? error.status : error?.name === "ZodError" ? 400 : 500).json({ error: error instanceof PlatformError ? error.message : "Invalid request" });
};
app.use(errors);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address(); assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api`;
async function request(path: string, method = "GET", body?: unknown, expected = 200, who = "customer"): Promise<any> {
  const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "x-isolated-persona": who }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, received ${response.status}: ${JSON.stringify(result)}`);
  return result;
}
async function binary(path: string, who = "customer") {
  const response = await fetch(base + path, { headers: { "x-isolated-persona": who } });
  return { response, bytes: Buffer.from(await response.arrayBuffer()) };
}
try {
  for (const p of people) {
    await db.insert(platformUsers).values({ id: p.id, authId: `https://verification.invalid/|${p.subject}`, displayName: p.key, profile: { language: "en", phone: p.phone } });
    if (p.role !== "customer") await db.insert(roleGrants).values({ userId: p.id, role: p.role, scope: "*", grantedBy: p.id, reason: "Private API verification" });
  }
  const templateData = {
    templateKey: "support-opened", titleEn: "Case received", bodyEn: "We are reviewing {{caseTitle}}.",
    titleTa: "கோரிக்கை பெறப்பட்டது", bodyTa: "{{caseTitle}} கோரிக்கையை ஆய்வு செய்கிறோம்.",
  };
  await request("/v1/workspace/notification-templates/records", "POST",
    { title: "Support case opened", data: templateData }, 403, "no-mfa");
  await request("/v1/workspace/notification-templates/records", "POST",
    { title: "Invalid template", data: { ...templateData, bodyEn: "Unsupported {{unknown}} token." } }, 400, "admin");
  const template = await request("/v1/workspace/notification-templates/records", "POST",
    { title: "Support case opened", data: templateData }, 201, "admin");
  const publishedTemplate = await request(`/v1/workspace/notification-templates/records/${template.id}`, "PATCH",
    { version: 1, status: "published", reason: "Approve bilingual support wording" }, 200, "owner");
  assert.equal(publishedTemplate.version, 2);
  const duplicateTemplate = await request("/v1/workspace/notification-templates/records", "POST",
    { title: "Duplicate support case opened", data: templateData }, 201, "admin");
  await request(`/v1/workspace/notification-templates/records/${duplicateTemplate.id}`, "PATCH",
    { version: 1, status: "published", reason: "Attempt a second current template" }, 409, "owner");
  console.log("PASS MFA-protected bilingual notification templates, versioned publication and unique active event keys");
  const scanFarmId = randomUUID(), assignedTreeId = randomUUID(), wrongTreeId = randomUUID(), scanTaskId = randomUUID();
  await db.insert(workflowRecords).values([
    { id: assignedTreeId, module: "trees", title: "Assigned tree", status: "verified", farmId: scanFarmId, createdBy: person("admin").id, data: { treeCode: "SCAN-ASSIGNED" } },
    { id: wrongTreeId, module: "trees", title: "Wrong farm tree", status: "verified", farmId: randomUUID(), createdBy: person("admin").id, data: { treeCode: "SCAN-WRONG" } },
    { id: scanTaskId, module: "tasks", title: "QR scan task", status: "in-progress", version: 2, farmId: scanFarmId, treeId: assignedTreeId, assigneeId: person("worker").id, createdBy: person("admin").id, data: {} },
  ]);
  const qrMatch = await request(`/v1/workspace/tasks/${scanTaskId}/tree-scan`, "POST", { scannedTreeId: assignedTreeId, taskVersion: 2 }, 200, "worker");
  assert.equal(qrMatch.matched, true); assert.equal(qrMatch.expectedTreeId, assignedTreeId);
  const qrMismatch = await request(`/v1/workspace/tasks/${scanTaskId}/tree-scan`, "POST", { scannedTreeId: wrongTreeId, taskVersion: 2 }, 200, "worker");
  assert.equal(qrMismatch.matched, false);
  await request(`/v1/workspace/tasks/${scanTaskId}/tree-scan`, "POST", { scannedTreeId: assignedTreeId, taskVersion: 1 }, 409, "worker");
  await request(`/v1/workspace/tasks/${scanTaskId}/tree-scan`, "POST", { scannedTreeId: assignedTreeId, taskVersion: 2 }, 404, "other");
  const scanEvents = await db.select().from(auditEvents).where(and(eq(auditEvents.module, "tasks"), eq(auditEvents.recordId, scanTaskId), eq(auditEvents.action, "field-tree-qr-scanned")));
  assert.equal(scanEvents.length, 2); assert.equal(scanEvents.some(event => event.after?.matched === false), true);
  console.log("PASS assigned-task tree QR matches, cross-farm mismatches, stale versions and scan audits");
  const authorityFarmId = randomUUID();
  await db.insert(workflowRecords).values({ id: authorityFarmId, module: "farms", title: "Private authority verification farm", status: "draft", createdBy: person("admin").id, data: {} });
  const [authorityFarm] = await db.select().from(workflowRecords).where(eq(workflowRecords.id, authorityFarmId));
  assert((await contentBlockers(authorityFarm!)).some(blocker => blocker.includes("executed farm authority PDF")));
  await request(`/v1/workspace/farms/records/${authorityFarmId}/authority-documents/uploads`, "POST",
    { name: "authority.pdf", size: 32, contentType: "application/pdf" }, 403, "no-mfa");
  await request(`/v1/workspace/farms/records/${authorityFarmId}/authority-documents`, "GET", undefined, 404, "customer");
  const authorityPdf = Buffer.from(await (async () => {
    const document = await PDFDocument.create();
    document.addPage([300, 200]).drawText("Private executed-farm-authority verification fixture");
    return document.save();
  })());
  const authorityUpload = await request(`/v1/workspace/farms/records/${authorityFarmId}/authority-documents/uploads`, "POST",
    { name: "executed-farm-authority.pdf", size: authorityPdf.length, contentType: "application/pdf" }, 201, "admin");
  assert((await fetch(authorityUpload.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: authorityPdf })).ok);
  const readyAuthority = await request(`/v1/workspace/farms/records/${authorityFarmId}/authority-documents/${authorityUpload.id}/complete`, "POST", undefined, 200, "admin");
  assert.equal(readyAuthority.status, "ready"); assert.match(readyAuthority.sha256, /^[a-f0-9]{64}$/);
  const uploaderCannotReview = await request(`/v1/workspace/farms/records/${authorityFarmId}/authority-documents/${authorityUpload.id}/review`, "POST",
    { decision: "approve", sourceVersion: 1, reason: "Self-review is not independent" }, 403, "admin");
  assert.equal(uploaderCannotReview.error, "A different administrator must review the uploaded authority document.");
  const approvedAuthority = await request(`/v1/workspace/farms/records/${authorityFarmId}/authority-documents/${authorityUpload.id}/review`, "POST",
    { decision: "approve", sourceVersion: 1, reason: "Reviewed signed farm authority and validity details" }, 200, "owner");
  assert.equal(approvedAuthority.status, "approved");
  const authorityDownload = await binary(`/v1/workspace/farms/records/${authorityFarmId}/authority-documents/${authorityUpload.id}/file`, "owner");
  assert.equal(authorityDownload.response.status, 200); assert.equal(authorityDownload.response.headers.get("content-type"), "application/pdf");
  assert.equal(createHash("sha256").update(authorityDownload.bytes).digest("hex"), readyAuthority.sha256);
  const [approvedFarm] = await db.select().from(workflowRecords).where(eq(workflowRecords.id, authorityFarmId));
  assert(!(await contentBlockers(approvedFarm!)).some(blocker => blocker.includes("executed farm authority PDF")));
  await db.update(workflowRecords).set({ version: 2 }).where(eq(workflowRecords.id, authorityFarmId));
  const [editedFarm] = await db.select().from(workflowRecords).where(eq(workflowRecords.id, authorityFarmId));
  assert((await contentBlockers(editedFarm!)).some(blocker => blocker.includes("executed farm authority PDF")));
  console.log("PASS private farm authority PDFs require MFA, independent current-version review, private integrity-checked access and expire after farm edits");
  await request("/v1/support/cases", "GET", undefined, 401, "");
  const input = { requestId: randomUUID(), title: "Harvest delivery enquiry", category: "delivery", severity: "normal", description: "Please confirm my delivery arrangements." };
  const created = await request("/v1/support/cases", "POST", input, 201);
  const id = created.record.id;
  const [renderedNotice] = await db.select().from(customerNotifications).where(eq(customerNotifications.eventKey, `support:${id}:opened`));
  assert.equal(renderedNotice?.templateVersion, `support-opened:${publishedTemplate.version}`);
  assert.equal(renderedNotice?.title, templateData.titleEn);
  assert.equal(renderedNotice?.body, `We are reviewing ${input.title}.`);
  assert.equal((await request("/v1/support/cases", "POST", input, 201)).record.id, id);
  await request("/v1/support/cases", "POST", { ...input, title: "Different subject" }, 409);
  assert.equal((await request("/v1/support/cases")).total, 1);
  assert.equal((await request("/v1/support/cases", "GET", undefined, 200, "other")).total, 0);
  await request(`/v1/support/cases/${id}`, "GET", undefined, 404, "other");
  await request("/v1/support/cases?view=queue", "GET", undefined, 403);
  assert.equal((await request("/v1/support/cases?view=queue", "GET", undefined, 200, "support")).total, 1);
  assert.equal((await request("/v1/support/cases", "GET", undefined, 200, "support")).total, 0);
  await request("/v1/workspace/tickets/records", "POST", { title: "Bypass", data: {} }, 409);
  await request(`/v1/workspace/tickets/records/${id}`, "PATCH", { version: 1, status: "resolved", reason: "Bypass attempt" }, 409);
  console.log("PASS persistent case creation, idempotency, own/queue separation, IDOR and generic-workspace bypass denial");

  const supportImage = await sharp({ create: { width: 32, height: 24, channels: 3, background: { r: 48, g: 100, b: 62 } } }).png().toBuffer();
  await request(`/v1/support/cases/${id}/attachments/uploads`, "POST",
    { name: "private.png", contentType: "image/png", size: supportImage.length, audience: "internal" }, 403, "customer");
  await request(`/v1/support/cases/${id}/attachments/uploads`, "POST",
    { name: "private.png", contentType: "image/png", size: supportImage.length, audience: "internal" }, 403, "no-mfa");
  const uploadSupportImage = async (audience: "customer" | "internal", who: string) => {
    const upload = await request(`/v1/support/cases/${id}/attachments/uploads`, "POST",
      { name: `${audience}.png`, contentType: "image/png", size: supportImage.length, audience }, 201, who);
    const stored = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/png" }, body: supportImage });
    assert(stored.ok, "private support image upload must complete");
    return request(`/v1/support/cases/${id}/attachments/${upload.id}/complete`, "POST", undefined, 200, who);
  };
  const customerImage = await uploadSupportImage("customer", "customer");
  assert.equal(customerImage.name, "customer.png");
  const internalImage = await uploadSupportImage("internal", "support");
  const message = { body: "Can you provide an update?", audience: "customer", requestId: randomUUID(), attachmentIds: [customerImage.id] };
  await request(`/v1/support/cases/${id}/messages`, "POST", message, 201);
  await request(`/v1/support/cases/${id}/messages`, "POST", message, 201);
  await request(`/v1/support/cases/${id}/messages`, "POST", { ...message, body: "Changed message" }, 409);
  await request(`/v1/support/cases/${id}/messages`, "POST", { ...message, audience: "internal", requestId: randomUUID() }, 403);
  await request(`/v1/support/cases/${id}/messages`, "POST", { body: "Private staff note", audience: "internal", requestId: randomUUID(), attachmentIds: [internalImage.id] }, 201, "support");
  const visibleImage = await binary(`/v1/support/cases/${id}/attachments/${customerImage.id}/file`);
  assert.equal(visibleImage.response.status, 200); assert.equal(visibleImage.response.headers.get("content-type"), "image/webp");
  await sharp(visibleImage.bytes).metadata().then(meta => assert.equal(meta.format, "webp"));
  await binary(`/v1/support/cases/${id}/attachments/${customerImage.id}/file`, "other").then(result => assert.equal(result.response.status, 404));
  await binary(`/v1/support/cases/${id}/attachments/${internalImage.id}/file`).then(result => assert.equal(result.response.status, 404));
  const privateNoteFile = await binary(`/v1/support/cases/${id}/attachments/${internalImage.id}/file`, "support");
  assert.equal(privateNoteFile.response.status, 200); assert.equal(privateNoteFile.response.headers.get("content-type"), "image/webp");
  await request(`/v1/support/cases/${id}/messages`, "POST", { body: "Staff reply", audience: "customer", requestId: randomUUID() }, 403, "no-mfa");
  const replied = await request(`/v1/support/cases/${id}/messages`, "POST", { body: "We are checking the delivery details.", audience: "customer", requestId: randomUUID() }, 201, "support");
  assert(replied.firstResponseAt); assert.equal(replied.messages.length, 3);
  const customerView = await request(`/v1/support/cases/${id}`);
  assert.equal(customerView.messages.length, 2); assert(!JSON.stringify(customerView).includes("Private staff note"));
  assert.equal(customerView.messages[0].attachments.length, 1);
  assert(!JSON.stringify(customerView).includes(internalImage.id));
  assert.equal(customerView.ownerId, null);
  console.log("PASS support images are re-encoded privately, audience-scoped, MFA-protected for staff and excluded from customer views when internal");
  assert.equal((await db.select({ n: count() }).from(supportMessages).where(eq(supportMessages.ticketId, id)))[0]!.n, 3);
  console.log("PASS append-only thread retries, customer/internal isolation, staff MFA and actual first-response timestamps");

  await request(`/v1/support/cases/${id}`, "PATCH", { version: 1, reason: "Unauthorized change", status: "resolved", resolution: "Customer cannot resolve a case" }, 403);
  await request(`/v1/support/cases/${id}`, "PATCH", { version: 1, reason: "Assign invalid staff", ownerId: person("worker").id }, 400, "support");
  const moved = await request(`/v1/support/cases/${id}`, "PATCH", { version: 1, reason: "Support begins investigation", status: "in-progress", ownerId: person("support").id }, 200, "support");
  assert.equal(moved.ownerId, person("support").id);
  await request(`/v1/support/cases/${id}`, "PATCH", { version: 1, reason: "Stale version edit", status: "escalated" }, 409, "support");
  await request(`/v1/support/cases/${id}`, "PATCH", { version: 2, reason: "Incomplete resolution", status: "resolved" }, 400, "support");
  const resolved = await request(`/v1/support/cases/${id}`, "PATCH", { version: 2, reason: "Delivery details provided", status: "resolved", resolution: "Delivery details were confirmed in the case reply." }, 200, "support");
  assert(resolved.resolvedAt);
  const rated = await request(`/v1/support/cases/${id}`, "PATCH", { version: 3, reason: "Customer satisfaction feedback", rating: 4, feedback: "Helpful response" });
  assert.equal(rated.rating, 4);
  const reopened = await request(`/v1/support/cases/${id}`, "PATCH", { version: 4, reason: "Delivery question remains", status: "reopened" });
  assert.equal(reopened.rating, null); assert.equal(reopened.resolvedAt, null); assert.equal(reopened.firstResponseAt, null);
  await db.update(supportCases).set({ responseDueAt: new Date(Date.now() - 1000) }).where(eq(supportCases.ticketId, id));
  await escalateOverdueCases(); await escalateOverdueCases();
  assert.equal((await request(`/v1/support/cases/${id}`)).record.status, "escalated");
  assert.equal((await db.select({ n: count() }).from(auditEvents).where(and(eq(auditEvents.recordId, id), eq(auditEvents.action, "support-target-escalated"))))[0]!.n, 1);
  console.log("PASS case ownership, state machine, conflict protection, resolution, satisfaction, reopening and deduplicated overdue escalation");

  const inbox = await request("/v1/me/notifications");
  assert(inbox.unread >= 4);
  const first = inbox.items[0];
  await request("/v1/me/notifications/read", "POST", { ids: [first.id] }, 200, "other");
  assert.equal((await request("/v1/me/notifications")).unread, inbox.unread);
  await request("/v1/me/notifications/read", "POST", { ids: [first.id] });
  const readAt = (await request("/v1/me/notifications")).items.find((n: any) => n.id === first.id).readAt;
  await request("/v1/me/notifications/read", "POST", { ids: [first.id] });
  assert.equal((await request("/v1/me/notifications")).items.find((n: any) => n.id === first.id).readAt, readAt);
  await request("/v1/me/profile", "PATCH", { language: "ta", phone: person("customer").phone });
  const tamil = await request("/v1/me/notifications"); assert.notEqual(tamil.items[0].title, first.title);
  assert.equal((await request("/v1/me/dashboard")).notifications.length, inbox.items.length);
  await request("/v1/me/profile", "PATCH", { phone: "+919999999999" }, 400);
  console.log("PASS transactional notifications, private read selection, stable read timestamps, Tamil rendering and verified-phone protection");

  const exportResponse = await fetch(base + "/v1/me/export", { headers: { "x-isolated-persona": "customer" } });
  assert.equal(exportResponse.status, 200);
  assert.match(exportResponse.headers.get("content-disposition") ?? "", /attachment; filename="Pick-My-Tree-data-/);
  assert.equal(exportResponse.headers.get("cache-control"), "private, no-store");
  const myDataExport = await exportResponse.json();
  assert.equal(myDataExport.data.account.profile.phone, person("customer").phone);
  assert(myDataExport.scope.includes("Your customer-visible support messages; internal staff notes are excluded"));
  const exportedSupport = myDataExport.data.supportThreads.find((thread: any) => thread.id === id);
  assert(exportedSupport?.messages.some((item: any) => item.body === "Can you provide an update?"));
  assert(!JSON.stringify(myDataExport).includes("Private staff note"));
  assert(!JSON.stringify(myDataExport).includes("authId"));
  const otherExport = await request("/v1/me/export", "GET", undefined, 200, "other");
  assert(!JSON.stringify(otherExport).includes(id));
  console.log("PASS private data export, owned support history, internal-note exclusion and cross-customer isolation");

  await request("/v1/administration/users", "GET", undefined, 403);
  await request("/v1/administration/users", "GET", undefined, 403, "support");
  assert(!(JSON.stringify(await request("/v1/administration/users", "GET", undefined, 200, "admin"))).includes("authId"));
  const grant = { userId: person("other").id, role: "support", scope: "*", action: "grant", reason: "Approved support staff appointment" };
  await request("/v1/administration/grants", "POST", grant, 403, "admin");
  await request("/v1/administration/grants", "POST", grant, 403, "no-mfa");
  await request("/v1/administration/grants", "POST", { ...grant, userId: person("owner").id }, 409, "owner");
  await request("/v1/administration/grants", "POST", { ...grant, scope: randomUUID() }, 400, "owner");
  await request("/v1/administration/grants", "POST", grant, 200, "owner");
  await request("/v1/administration/grants", "POST", grant, 200, "owner");
  await request("/v1/administration/access-review", "GET", undefined, 403, "admin");
  await request("/v1/administration/access-review", "GET", undefined, 403, "no-mfa");
  const [reviewGrant] = await db.select().from(roleGrants).where(and(
    eq(roleGrants.userId, person("other").id), eq(roleGrants.role, "support"),
  ));
  const reviewPage = await request("/v1/administration/access-review", "GET", undefined, 200, "owner");
  const reviewEntry = reviewPage.items.find((item: any) => item.grantId === reviewGrant!.id);
  assert.equal(reviewEntry.displayName, "other"); assert.equal(reviewEntry.decision, null);
  await request("/v1/administration/access-review", "POST", {
    grantId: reviewGrant!.id, decision: "keep", reason: "Support queue duties remain assigned",
  }, 200, "owner");
  const kept = await request("/v1/administration/access-review", "GET", undefined, 200, "owner");
  assert.equal(kept.items.find((item: any) => item.grantId === reviewGrant!.id).decision, "keep");
  await request("/v1/support/cases?view=queue", "GET", undefined, 200, "other");
  await request("/v1/administration/access-review", "POST", {
    grantId: reviewGrant!.id, decision: "revoke", reason: "Support queue duties ended",
  }, 200, "owner");
  await request("/v1/support/cases?view=queue", "GET", undefined, 403, "other");
  assert.equal((await request("/v1/administration/audit", "GET", undefined, 200, "owner")).total, 4);
  console.log("PASS Super Admin-only grants, recent-MFA access reviews, keep/revoke decisions, immediate revocation and access audit");
  const farmId = randomUUID(), treeId = randomUUID(), offerId = randomUUID(), orderId = randomUUID();
  const today = new Date().toISOString().slice(0, 10), tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await db.insert(workflowRecords).values([
    { id: farmId, module: "farms", title: "Private verification farm", status: "listed",
      data: { district: "Dindigul", emergencyContact: "Must not appear", latitude: 10.123456 } },
    { id: treeId, module: "trees", title: "Private verification Mango", farmId, status: "listed", data: {
      treeCode: "PRIVATE-001", species: "Mango", variety: "Neelum", zone: "A", age: "6 years", description: "Private verified fixture",
      condition: "Recorded fixture", latitude: 10.987654, longitude: 78.123456, imageIds: [],
    } },
  ]);
  await db.delete(roleGrants).where(and(
    eq(roleGrants.userId, person("agronomist-other").id), eq(roleGrants.role, "agronomist"),
  ));
  await db.insert(roleGrants).values({
    userId: person("agronomist-other").id, role: "agronomist", scope: farmId,
    grantedBy: person("owner").id, reason: "Farm-scoped assessment queue verification",
  });
  const treeLabelPath = `/v1/workspace/trees/records/${treeId}/qr.svg`;
  assert.equal((await binary(treeLabelPath, "no-mfa")).response.status, 403);
  const treeLabel = await binary(treeLabelPath, "admin");
  if (treeLabel.response.status === 200) {
    const svg = treeLabel.bytes.toString("utf8");
    assert.match(treeLabel.response.headers.get("content-type") ?? "", /image\/svg\+xml/);
    assert(svg.includes("PRIVATE-001")); assert(svg.includes(`/adopt/${treeId}`));
    assert(!svg.includes("10.987654")); assert(!svg.includes("78.123456"));
  } else {
    assert.equal(treeLabel.response.status, 503, "label generation only fails closed when a permanent website URL is not configured");
  }
  console.log("PASS permanent tree labels require MFA, use only the public tree route and omit restricted coordinates");
  await db.insert(adoptionApprovals).values({ id: offerId, recordId: treeId, kind: "trees", decision: "approve", sourceVersion: 1,
    reviewerId: person("admin").id, reason: "Isolated fixture, never a public inspection", evidenceReference: "Private evidence reference must not appear",
    validUntil: tomorrow, snapshot: { inspectedOn: today, qualification: "Not shared" } });
  const agreement = { id: offerId, schemeId: randomUUID(), name: "Private harvest agreement", version: 1, feePaise: 988800, taxBps: 0,
    deliveryFeePaise: 0, durationMonths: 12, benefit: "10 kg during the agreed term", fulfilmentMethods: ["pickup"], deliveryRegions: "",
    fulfilmentPolicy: "Pickup", risks: "Yield varies", shortfallPolicy: "Recorded in the accepted agreement", cancellationPolicy: "As agreed",
    terms: "Private immutable accepted agreement", agreementVersion: "private-1", inclusions: "Agreed harvest", exclusions: "Other benefits" };
  await db.insert(adoptionOrders).values({ id: orderId, customerId: person("customer").id, treeId, approvalId: offerId,
    idempotencyKey: randomUUID(), state: "active", mode: "test", capacityBps: 2500, feePaise: 988800, taxPaise: 0,
    deliveryFeePaise: 0, totalPaise: 988800, fulfilment: "pickup", customerName: "Private verification customer", verifiedPhone: person("customer").phone,
    treeSnapshot: { name: "Accepted tree name", treeCode: "PRIVATE-001", farmId }, agreement, paymentId: "pay_PrivateFixture",
    expiresAt: new Date(Date.now() + 600000), activatedAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 86400000) });
  const lotId = randomUUID(), allocationId = randomUUID();
  await db.insert(harvestLots).values({ id: lotId, farmId, treeId, lotCode: "PRIVATE-LOT-001", season: "Test season",
    harvestDate: today, state: "verified", currentRevision: 1, submittedRevision: 1, submittedBy: person("worker").id,
    reviewSequence: 1, createdBy: person("worker").id });
  await db.insert(harvestAllocations).values({ id: allocationId, lotId, lotRevision: 1, orderId, customerId: person("customer").id,
    farmId, treeId, approvalId: offerId, season: "Test season", allocatedGrams: 4000, entitlementGrams: 10000,
    fulfilment: "pickup", status: "allocated",
    schemeSnapshot: { name: agreement.name, version: 1, configuration: { shortfallPolicy: "Review measured shortfall under the accepted plan." } },
    harvestSnapshot: { treeName: "Accepted tree name", treeCode: "PRIVATE-001", lotCode: "PRIVATE-LOT-001", harvestDate: today, harvestTime: null },
    reason: "Isolated private verification allocation", allocatedBy: person("admin").id });
  const remedyInput = { requestId: randomUUID(), title: "Harvest allocation review", category: "harvest", severity: "normal",
    description: "Please compare this allocation with my purchased plan terms.", allocationType: "adoption",
    allocationId, requestedOutcome: "review-shortfall" };
  const remedyCase = await request("/v1/support/cases", "POST", remedyInput, 201);
  assert.equal(remedyCase.record.data.harvestRemedy.allocationId, allocationId);
  assert.equal(remedyCase.record.data.harvestRemedy.policySnapshot.shortfallPolicy, "Review measured shortfall under the accepted plan.");
  assert.equal((await request("/v1/support/cases", "POST", remedyInput, 201)).record.id, remedyInput.requestId);
  await request("/v1/support/cases", "POST", { ...remedyInput, requestedOutcome: "review-refund" }, 409);
  await request("/v1/support/cases", "POST", { ...remedyInput, requestId: randomUUID() }, 404, "other");
  await request(`/v1/support/cases/${remedyCase.record.id}`, "GET", undefined, 404, "other");
  const staffRemedyCase = await request(`/v1/support/cases/${remedyCase.record.id}`, "GET", undefined, 200, "support");
  assert.equal(staffRemedyCase.record.data.harvestRemedy.allocatedGrams, 4000);
  console.log("PASS linked adoption harvest reviews validate ownership, preserve purchased policy snapshots, remain idempotent and do not approve remedies");
  const passport = await request(`/v1/me/adoptions/${orderId}/passport`);
  assert.equal(passport.verified, true); assert.equal(passport.tree.treeCode, "PRIVATE-001");
  assert.equal(passport.adoption.agreement.name, agreement.name);
  assert(!JSON.stringify(passport).includes("10.987654")); assert(!JSON.stringify(passport).includes("78.123456"));
  assert(!JSON.stringify(passport).includes("Private evidence reference")); assert(!JSON.stringify(passport).includes("Must not appear"));
  await request(`/v1/me/adoptions/${orderId}/passport`, "GET", undefined, 404, "other");
  await request(`/v1/me/adoptions/${orderId}/passport`, "GET", undefined, 404, "owner");
  const observation = await request("/v1/workspace/updates/records", "POST", {
    title: "Verified irrigation visit",
    data: { farmId, treeId, category: "irrigation", capturedAt: today, description: "Routine irrigation was checked." },
  }, 201, "admin");
  const photo = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#286342" } }).jpeg().toBuffer();
  await request(`/v1/workspace/updates/records/${observation.id}/evidence/uploads`, "POST",
    { name: "field.jpg", size: photo.length, contentType: "image/jpeg" }, 403, "no-mfa");
  await request(`/v1/workspace/updates/records/${observation.id}`, "PATCH",
    { version: 1, status: "submitted", reason: "Submit with no field proof" }, 409, "admin");
  const uploadPhoto = async () => {
    const upload = await request(`/v1/workspace/updates/records/${observation.id}/evidence/uploads`, "POST",
      { name: "field.jpg", size: photo.length, contentType: "image/jpeg" }, 201, "admin");
    const put = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: photo });
    assert(put.ok, "private field-photo upload succeeds");
    const completed = await request(`/v1/workspace/updates/records/${observation.id}/evidence/${upload.id}/complete`, "POST", undefined, 200, "admin");
    assert.equal(completed.status, "ready"); assert.match(completed.sha256, /^[a-f0-9]{64}$/);
    return completed;
  };
  const firstPhoto = await uploadPhoto();
  await request(`/v1/workspace/updates/records/${observation.id}`, "PATCH",
    { version: 1, reason: "Correct observation details", data: { description: "Irrigation was checked at the tree." } }, 200, "admin");
  await request(`/v1/workspace/updates/records/${observation.id}`, "PATCH",
    { version: 2, status: "submitted", reason: "Submit stale field proof" }, 409, "admin");
  const currentPhoto = await uploadPhoto();
  await request(`/v1/workspace/updates/records/${observation.id}`, "PATCH",
    { version: 2, status: "submitted", reason: "Submit reviewed field evidence" }, 200, "admin");
  const reviewerEvidence = await request(`/v1/workspace/updates/records/${observation.id}/evidence`, "GET", undefined, 200, "reviewer");
  assert.equal(reviewerEvidence.canReview, true);
  const staffPhoto = await binary(`/v1/workspace/updates/records/${observation.id}/evidence/${currentPhoto.id}/file`, "reviewer");
  assert.equal(staffPhoto.response.status, 200); assert.equal(staffPhoto.response.headers.get("content-type"), "image/webp");
  assert.equal(createHash("sha256").update(staffPhoto.bytes).digest("hex"), currentPhoto.sha256);
  await request(`/v1/workspace/updates/records/${observation.id}`, "PATCH",
    { version: 3, status: "approved", reason: "Creator cannot approve own observation" }, 403, "admin");
  await request(`/v1/workspace/updates/records/${observation.id}`, "PATCH",
    { version: 3, status: "approved", reason: "Independent content review approved" }, 200, "reviewer");
  const updateNotices = await db.select().from(customerNotifications)
    .where(eq(customerNotifications.userId, person("customer").id));
  assert.equal(updateNotices.filter(item => item.eventKey.startsWith(`tree-update:${observation.id}:`)).length, 1);
  const updatedPassport = await request(`/v1/me/adoptions/${orderId}/passport`);
  const reviewed = updatedPassport.observations.find((item: any) => item.id === observation.id);
  assert.equal(reviewed.photos.length, 1); assert.equal(reviewed.photos[0].id, currentPhoto.id);
  assert.notEqual(reviewed.photos[0].id, firstPhoto.id);
  assert(updatedPassport.timeline.some((item: any) => item.title === "irrigation update reviewed" && item.description.includes("Captured on")));
  const ownerPhoto = await binary(`/v1/me/adoptions/${orderId}/passport/observations/${observation.id}/evidence/${currentPhoto.id}/file`);
  assert.equal(ownerPhoto.response.status, 200); assert.equal(ownerPhoto.response.headers.get("cache-control"), "private, no-store");
  assert.equal(createHash("sha256").update(ownerPhoto.bytes).digest("hex"), currentPhoto.sha256);
  const otherPhoto = await binary(`/v1/me/adoptions/${orderId}/passport/observations/${observation.id}/evidence/${currentPhoto.id}/file`, "other");
  assert.equal(otherPhoto.response.status, 404);
  console.log("PASS field photos require MFA, bind to the exact edited version, block unreviewed submissions, sanitize/hash private files, require independent moderation and appear only in the owning Passport");
  const product = await request("/v1/workspace/products/records", "POST", {
    title: "Approved orchard treatment",
    data: { category: "Plant nutrition", manufacturer: "Verified supplier", composition: "Declared composition",
      approvedUse: "Orchard application as labelled", approvedUseCodes: "ORCHARD-CARE",
      packSize: "1 kg", storage: "Cool, dry place", safety: "Manufacturer source document" },
  }, 201, "admin");
  await request(`/v1/workspace/products/records/${product.id}/safety-documents/uploads`, "POST",
    { name: "safety.pdf", size: 32, contentType: "application/pdf" }, 403, "no-mfa");
  await request(`/v1/workspace/products/records/${product.id}`, "PATCH",
    { version: 1, status: "submitted", reason: "Submit without safety PDF" }, 409, "admin");
  const pdf = Buffer.from(await (async () => {
    const document = await PDFDocument.create();
    document.addPage([300, 200]).drawText("Private safety-document verification fixture");
    return document.save();
  })());
  const uploadSafetyDocument = async () => {
    const upload = await request(`/v1/workspace/products/records/${product.id}/safety-documents/uploads`, "POST",
      { name: "supplier-safety.pdf", size: pdf.length, contentType: "application/pdf" }, 201, "admin");
    const put = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: pdf });
    assert(put.ok, "private product safety PDF upload succeeds");
    const completed = await request(`/v1/workspace/products/records/${product.id}/safety-documents/${upload.id}/complete`, "POST", undefined, 200, "admin");
    assert.equal(completed.status, "ready"); assert.match(completed.sha256, /^[a-f0-9]{64}$/);
    return completed;
  };
  const obsoleteDocument = await uploadSafetyDocument();
  await request(`/v1/workspace/products/records/${product.id}`, "PATCH",
    { version: 1, reason: "Correct product composition", data: { composition: "Updated declared composition" } }, 200, "admin");
  await request(`/v1/workspace/products/records/${product.id}`, "PATCH",
    { version: 2, status: "submitted", reason: "Submit stale safety PDF" }, 409, "admin");
  const currentDocument = await uploadSafetyDocument();
  await request(`/v1/workspace/products/records/${product.id}`, "PATCH",
    { version: 2, status: "submitted", reason: "Submit private safety evidence" }, 200, "admin");
  const reviewerDocuments = await request(`/v1/workspace/products/records/${product.id}/safety-documents`, "GET", undefined, 200, "agronomist");
  assert.equal(reviewerDocuments.canReview, true);
  await request(`/v1/workspace/products/records/${product.id}`, "PATCH",
    { version: 3, status: "approved", reason: "Creator cannot approve product" }, 403, "admin");
  await request(`/v1/workspace/products/records/${product.id}`, "PATCH",
    { version: 3, status: "approved", reason: "Independent agronomy document review" }, 200, "agronomist");
  const productPdf = await binary(`/v1/workspace/products/records/${product.id}/safety-documents/${currentDocument.id}/file`, "agronomist");
  assert.equal(productPdf.response.status, 200); assert.equal(productPdf.response.headers.get("content-type"), "application/pdf");
  assert.equal(productPdf.response.headers.get("content-disposition"), 'attachment; filename="product-safety-document.pdf"');
  assert.equal(createHash("sha256").update(productPdf.bytes).digest("hex"), currentDocument.sha256);
  assert.notEqual(obsoleteDocument.id, currentDocument.id);
  await request(`/v1/workspace/products/records/${product.id}/safety-documents`, "GET", undefined, 404, "customer");
  const customerPdf = await binary(`/v1/workspace/products/records/${product.id}/safety-documents/${currentDocument.id}/file`, "customer");
  assert.equal(customerPdf.response.status, 404);
  console.log("PASS product safety PDFs require MFA, bind to the current version, block unsupported submissions, preserve exact private bytes, require independent agronomy approval and remain staff-only");
  const assessment = await request("/v1/workspace/assessments/records", "POST", {
    title: "Current leaf health assessment",
    data: { farmId, treeId, assigneeId: person("agronomist").id, observedAt: today, observations: "Documented leaf condition and reviewed soil moisture.", qualification: "Agronomist verification fixture", followUpDate: today },
  }, 201, "admin");
  assert.equal(assessment.assigneeId, person("agronomist").id);
  assert.equal(assessment.assigneeName, "agronomist");
  const expertRoster = await request(`/v1/workspace/expert-assignees?farmId=${farmId}`, "GET", undefined, 200, "admin");
  assert(expertRoster.items.some((item: { id: string }) => item.id === person("agronomist").id));
  await request(`/v1/workspace/expert-assignees?farmId=${farmId}`, "GET", undefined, 403, "customer");
  const assignedQueue = await request("/v1/workspace/assessments/records?mine=true&page=1", "GET", undefined, 200, "agronomist");
  assert(assignedQueue.items.some((item: { id: string }) => item.id === assessment.id));
  const otherQueue = await request("/v1/workspace/assessments/records?mine=true&page=1", "GET", undefined, 200, "agronomist-other");
  assert(!otherQueue.items.some((item: { id: string }) => item.id === assessment.id));
  await request(`/v1/workspace/assessments/records/${assessment.id}/evidence/uploads`, "POST",
    { name: "assessment.jpg", size: photo.length, contentType: "image/jpeg" }, 403, "no-mfa");
  await request(`/v1/workspace/assessments/records/${assessment.id}`, "PATCH",
    { version: 1, status: "submitted", reason: "Submit without assessment photo" }, 409, "admin");
  const assessmentUpload = await request(`/v1/workspace/assessments/records/${assessment.id}/evidence/uploads`, "POST",
    { name: "assessment.jpg", size: photo.length, contentType: "image/jpeg" }, 201, "admin");
  const assessmentPut = await fetch(assessmentUpload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: photo });
  assert(assessmentPut.ok, "private assessment-photo upload succeeds");
  const assessmentPhoto = await request(`/v1/workspace/assessments/records/${assessment.id}/evidence/${assessmentUpload.id}/complete`, "POST", undefined, 200, "admin");
  assert.equal(assessmentPhoto.status, "ready");
  await request(`/v1/workspace/assessments/records/${assessment.id}`, "PATCH",
    { version: 1, status: "submitted", reason: "Submit observed conditions for expert review" }, 200, "admin");
  const assessmentReview = await request(`/v1/workspace/assessments/records/${assessment.id}/evidence`, "GET", undefined, 200, "agronomist");
  assert.equal(assessmentReview.canReview, true);
  const assessmentFile = await binary(`/v1/workspace/assessments/records/${assessment.id}/evidence/${assessmentPhoto.id}/file`, "agronomist");
  assert.equal(assessmentFile.response.status, 200);
  assert.equal(assessmentFile.response.headers.get("content-type"), "image/webp");
  await request(`/v1/workspace/assessments/records/${assessment.id}`, "PATCH",
    { version: 2, status: "approved", reason: "Non-expert cannot approve assessment" }, 403, "owner");
  await request(`/v1/workspace/assessments/records/${assessment.id}`, "PATCH",
    { version: 2, status: "approved", reason: "Agronomist reviewed the assessment" }, 200, "agronomist");
  await notifyDueAssessmentFollowups();
  await notifyDueAssessmentFollowups();
  const assessmentNotices = await db.select().from(customerNotifications).where(eq(customerNotifications.userId, person("agronomist").id));
  assert.equal(assessmentNotices.filter(item => item.eventKey.startsWith(`assessment-follow-up:${assessment.id}:`)).length, 1);
  const recommendation = await request("/v1/workspace/recommendations/records", "POST", {
    title: "Orchard care review",
    data: { farmId, treeId, assessmentId: assessment.id, purpose: "Address the observed nutrient deficiency.",
      productId: product.id, approvedUseCode: "UNAPPROVED-CODE", product: "Approved orchard treatment",
      dose: "As stated on approved product label", quantity: "100 g", quantityUnits: 100, unit: "g",
      method: "Apply only as recorded by the qualified agronomist", timing: "During the next supervised care visit",
      safety: "Follow current product-label protective measures.", pricePaise: 12500, validUntil: tomorrow,
      customerTerms: "The fee covers the separately approved treatment and farm application. Follow the listed safety restrictions.",
      purposeTa: "பதிவுசெய்யப்பட்ட ஊட்டச்சத்து குறைபாட்டை சரிசெய்ய பரிந்துரை செய்யப்பட்டுள்ளது.",
      methodTa: "தகுதியான வேளாண் நிபுணர் குறிப்பிட்ட முறையிலேயே பயன்படுத்தவும்.",
      timingTa: "அடுத்த மேற்பார்வையுள்ள பராமரிப்பு வருகையில் பயன்படுத்தவும்.",
      safetyTa: "தற்போதைய தயாரிப்பு லேபிளில் உள்ள பாதுகாப்பு வழிமுறைகளைப் பின்பற்றவும்.",
      customerTermsTa: "இந்தக் கட்டணம் தனியாக அங்கீகரிக்கப்பட்ட சிகிச்சை மற்றும் பண்ணைப் பயன்பாட்டிற்கானது. குறிப்பிடப்பட்ட பாதுகாப்பு நிபந்தனைகளைப் பின்பற்றவும்." },
  }, 201, "admin");
  await request(`/v1/workspace/recommendations/records/${recommendation.id}`, "PATCH",
    { version: 1, status: "submitted", reason: "Unapproved product code must be blocked" }, 409, "admin");
  await request(`/v1/workspace/recommendations/records/${recommendation.id}`, "PATCH",
    { version: 1, reason: "Use the product's actual approved code", data: { approvedUseCode: "ORCHARD-CARE" } }, 200, "admin");
  await request(`/v1/workspace/recommendations/records/${recommendation.id}`, "PATCH",
    { version: 2, status: "submitted", reason: "Submit validated expert draft" }, 200, "admin");
  await request(`/v1/workspace/recommendations/records/${recommendation.id}`, "PATCH",
    { version: 3, status: "approved", reason: "Administrator is not the qualified expert" }, 403, "owner");
  const approvedRecommendation = await request(`/v1/workspace/recommendations/records/${recommendation.id}`, "PATCH",
    { version: 3, status: "approved", reason: "Qualified expert approved exact plan and safety terms" }, 200, "agronomist");
  assert.equal(approvedRecommendation.status, "approved");
  const careOfferNotices = await db.select().from(customerNotifications)
    .where(eq(customerNotifications.userId, person("customer").id));
  assert.equal(careOfferNotices.filter(item => item.eventKey.startsWith(`care-offer:${recommendation.id}:`)).length, 1);
  console.log("PASS qualified agronomist approval requires a current exact-tree assessment, current independently reviewed product PDF and matching approved-use code");
  const originalFetch = globalThis.fetch;
  const priorPaymentEnv = {
    id: process.env.RAZORPAY_KEY_ID, secret: process.env.RAZORPAY_KEY_SECRET,
    enabled: process.env.PAYMENTS_LIVE_ENABLED,
  };
  process.env.RAZORPAY_KEY_ID = "rzp_test_verification";
  process.env.RAZORPAY_KEY_SECRET = "verification_secret";
  process.env.PAYMENTS_LIVE_ENABLED = "false";
  let providerCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith("https://api.razorpay.com/v1/")) return originalFetch(input, init);
    providerCalls += 1;
    if (url.endsWith("/orders")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({ id: "order_CAREVERIFY", amount: body.amount, currency: body.currency, receipt: body.receipt, status: "created" }), { status: 200 });
    }
    if (url.endsWith("/payments/pay_CAREVERIFY")) {
      return new Response(JSON.stringify({ id: "pay_CAREVERIFY", order_id: "order_CAREVERIFY", amount: 12500, currency: "INR", status: "captured", captured: true, created_at: Math.floor(Date.now() / 1000) }), { status: 200 });
    }
    return new Response("unexpected provider path", { status: 404 });
  }) as typeof fetch;
  try {
    const careHome = await request("/v1/me/care", "GET", undefined, 200, "customer");
    assert.equal(careHome.offers.length, 1); assert.equal(careHome.offers[0].pricePaise, 12500);
    assert.equal(careHome.offers[0].treeTitle, "Private verification Mango");
    assert.equal((await db.select().from(careOfferEvents).where(and(
      eq(careOfferEvents.customerId, person("customer").id), eq(careOfferEvents.event, "viewed"),
    ))).length, 1);
    await request("/v1/me/care", "GET", undefined, 200, "other").then(result => assert.equal(result.offers.length, 0));
    const careSession = await request(`/v1/me/care-offers/${recommendation.id}/checkout`, "POST", {
      requestId: randomUUID(), idempotencyKey: randomUUID(), recommendationVersion: approvedRecommendation.version, explicitConsent: true,
    }, 200, "customer");
    assert.equal(careSession.amount, 12500); assert.equal(careSession.order.mode, "test");
    assert.equal(careSession.order.state, "payment-pending");
    assert.equal(careSession.order.terms.cancellation, "No cancellations or refunds after purchase.");
    await request(`/v1/me/care-orders/${careSession.order.id}`, "GET", undefined, 404, "other");
    await request(`/v1/me/care-orders/${careSession.order.id}/verify`, "POST", {
      providerOrderId: "order_CAREVERIFY", paymentId: "pay_CAREVERIFY", signature: "0".repeat(64),
    }, 400, "customer");
    const signature = createHmac("sha256", "verification_secret").update("order_CAREVERIFY|pay_CAREVERIFY").digest("hex");
    const paidCare = await request(`/v1/me/care-orders/${careSession.order.id}/verify`, "POST", {
      providerOrderId: "order_CAREVERIFY", paymentId: "pay_CAREVERIFY", signature,
    }, 200, "customer");
    assert.equal(paidCare.state, "test-payment-verified"); assert.equal(paidCare.taskStatus, null);
    const [careLedger] = await db.select().from(careOrders).where(eq(careOrders.id, careSession.order.id));
    assert.equal(careLedger!.applicationTaskId, null); assert.equal(careLedger!.amountPaise, 12500);
    assert.equal(providerCalls, 2);
    const exportWithCare = await request("/v1/me/export", "GET", undefined, 200, "customer");
    assert.equal(exportWithCare.data.careOrders.length, 1); assert.equal(exportWithCare.data.careOrders[0].amountPaise, 12500);
    console.log("PASS separate care offer presentation, viewed event, explicit consent, no-refund disclosure, separate test checkout, signed payment verification, no live task in test mode and customer export");
  } finally {
    globalThis.fetch = originalFetch;
    if (priorPaymentEnv.id === undefined) delete process.env.RAZORPAY_KEY_ID; else process.env.RAZORPAY_KEY_ID = priorPaymentEnv.id;
    if (priorPaymentEnv.secret === undefined) delete process.env.RAZORPAY_KEY_SECRET; else process.env.RAZORPAY_KEY_SECRET = priorPaymentEnv.secret;
    if (priorPaymentEnv.enabled === undefined) delete process.env.PAYMENTS_LIVE_ENABLED; else process.env.PAYMENTS_LIVE_ENABLED = priorPaymentEnv.enabled;
  }
  await db.update(workflowRecords).set({ status: "suspended", version: 2 }).where(eq(workflowRecords.id, treeId));
  const suspended = await request(`/v1/me/adoptions/${orderId}/passport`);
  assert.equal(suspended.tree.status, "suspended"); assert.equal(suspended.verified, false);
  console.log("PASS owned Passport, immutable agreement, suspended identity access and masked private farm/GPS/inspection references");

  const reportToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  await db.insert(workflowRecords).values([
    { module: "tasks", title: "Reporting due blocked fixture", status: "blocked", farmId, treeId, createdBy: person("admin").id,
      data: { dueDate: reportToday, category: "inspection" } },
    { module: "tasks", title: "Reporting weather delay fixture", status: "delayed-by-weather", farmId, treeId,
      assigneeId: person("worker").id, createdBy: person("admin").id, data: { dueDate: reportToday, category: "irrigation" } },
  ]);
  await request("/v1/operations/report", "GET", undefined, 403);
  await request("/v1/operations/report", "GET", undefined, 403, "worker");
  const live = await request("/v1/operations/report?mode=live", "GET", undefined, 200, "owner");
  const nonlive = await request("/v1/operations/report?mode=test", "GET", undefined, 200, "owner");
  assert.equal(live.metrics.find((m: any) => m.key === "captured").value, 0);
  assert.equal(nonlive.metrics.find((m: any) => m.key === "captured").value, 988800);
  assert.equal(nonlive.metrics.find((m: any) => m.key === "captured-orders").value, 1);
  assert.equal(nonlive.metrics.find((m: any) => m.key === "checkout-capture-rate").value, 100);
  assert.equal(nonlive.metrics.find((m: any) => m.key === "adoption-activation-rate").value, 100);
  assert.equal(live.metrics.find((m: any) => m.key === "checkout-capture-rate").value, null);
  assert(Number(live.metrics.find((m: any) => m.key === "tasks-due-today").value) >= 2);
  assert(Number(live.metrics.find((m: any) => m.key === "tasks-blocked").value) >= 1);
  assert(Number(live.metrics.find((m: any) => m.key === "tasks-weather-delayed").value) >= 1);
  assert(Number(live.metrics.find((m: any) => m.key === "tasks-unassigned").value) >= 1);
  const supportReport = await request("/v1/operations/report?mode=test", "GET", undefined, 200, "support");
  assert(!supportReport.metrics.some((m: any) => m.group === "Commerce"));
  await request("/v1/operations/report?from=2026-02-30", "GET", undefined, 400, "owner");
  await request("/v1/operations/report?from=2027-01-01&to=2026-01-01", "GET", undefined, 400, "owner");
  await request("/v1/operations/report", "POST", { mode: "test", reason: "Verify report export" }, 403, "no-mfa");
  const exported = await request("/v1/operations/report", "POST", { mode: "test", reason: "Verify report export" }, 200, "owner");
  assert(exported.filename.endsWith(".csv")); assert(exported.csv.includes("Verified captured collections"));
  assert(!exported.csv.includes(person("customer").phone));
  assert.equal((await db.select({ n: count() }).from(auditEvents).where(eq(auditEvents.action, "operations-report-exported")))[0]!.n, 1);
  console.log("PASS permission-scoped reporting, live/non-live separation, paise totals, date validation, MFA and audited contact-free CSV export");
  const workspaceModules = await request("/v1/workspace/modules", "GET", undefined, 200, "owner");
  const supplierModule = workspaceModules.find((module: any) => module.key === "suppliers");
  assert(supplierModule?.canCreate);
  const supplier = await request("/v1/workspace/suppliers/records", "POST", {
    title: "Private supplier fixture",
    data: { supplierType: "farm inputs", businessName: "Fixture Trading", contactName: "Private Contact",
      contactMethod: "fixture@example.invalid", serviceArea: "Dindigul", productsAndServices: "Test-only catalogue entry" },
  }, 201, "admin");
  assert.equal(supplier.status, "draft");
  const submittedSupplier = await request(`/v1/workspace/suppliers/records/${supplier.id}`, "PATCH",
    { version: 1, status: "submitted", reason: "Submit private supplier fixture" }, 200, "admin");
  await request(`/v1/workspace/suppliers/records/${supplier.id}`, "PATCH",
    { version: submittedSupplier.version, status: "approved", reason: "Creator cannot approve supplier" }, 403, "admin");
  const approvedSupplier = await request(`/v1/workspace/suppliers/records/${supplier.id}`, "PATCH",
    { version: submittedSupplier.version, status: "approved", reason: "Review private supplier fixture" }, 200, "owner");
  assert.equal(approvedSupplier.status, "approved");
  assert.match(supplierModule.description, /does not verify legal status/i);
  await request("/v1/workspace/suppliers/records", "GET", undefined, 403, "customer");
  console.log("PASS supplier directory draft, submission and approval are staff-only and do not claim external verification");
  const supportPolicyData = {
    businessDays: "Mon-Fri", businessStart: "09:00", businessEnd: "17:00",
    normalResponseHours: 2, normalResolutionHours: 4,
    highResponseHours: 1, highResolutionHours: 3,
    urgentResponseHours: 1, urgentResolutionHours: 2,
  };
  await request("/v1/workspace/support-policies/records", "POST",
    { title: "Support targets", data: supportPolicyData }, 403, "no-mfa");
  const supportPolicy = await request("/v1/workspace/support-policies/records", "POST",
    { title: "Weekday support targets", data: supportPolicyData }, 201, "admin");
  const publishedPolicy = await request(`/v1/workspace/support-policies/records/${supportPolicy.id}`, "PATCH",
    { version: 1, status: "published", reason: "Approve weekday support targets" }, 200, "owner");
  const duplicatePolicy = await request("/v1/workspace/support-policies/records", "POST",
    { title: "Duplicate support targets", data: supportPolicyData }, 201, "admin");
  await request(`/v1/workspace/support-policies/records/${duplicatePolicy.id}`, "PATCH",
    { version: 1, status: "published", reason: "Attempt duplicate active targets" }, 409, "owner");
  const businessHoursFixture = {
    id: randomUUID(), createdAt: new Date("2026-12-14T03:00:00.000Z"),
    data: { severity: "normal", supportPolicySnapshot: { version: 2, ...supportPolicyData } },
  } as any;
  const calculatedTargets = caseTargets(businessHoursFixture);
  assert.equal(calculatedTargets.responseDueAt.toISOString(), "2026-12-14T05:30:00.000Z");
  assert.equal(calculatedTargets.resolutionDueAt.toISOString(), "2026-12-14T07:30:00.000Z");
  const policyCaseId = randomUUID();
  await request("/v1/support/cases", "POST", {
    requestId: policyCaseId, title: "Policy deadline test", category: "complaint",
    severity: "normal", description: "Verify saved response targets apply to new cases.",
  }, 201, "customer");
  const [policyCase] = await db.select().from(workflowRecords).where(eq(workflowRecords.id, policyCaseId));
  const [savedTargets] = await db.select().from(supportCases).where(eq(supportCases.ticketId, policyCaseId));
  assert.equal(policyCase?.data.supportPolicySnapshot && (policyCase.data.supportPolicySnapshot as any).version, publishedPolicy.version);
  assert.equal(savedTargets?.responseDueAt.getTime(), caseTargets(policyCase!).responseDueAt.getTime());
  console.log("PASS MFA-protected, independently published business-hour support targets are snapshotted for new cases");
  const privacyRequest = await request("/v1/workspace/privacy-requests/records", "POST", {
    title: "Account deletion request",
    data: { kind: "deletion", details: "Please review my request to delete my account and personal information." },
  }, 201, "customer");
  await request("/v1/workspace/privacy-requests/records", "POST", {
    title: "Other person's grievance",
    data: { kind: "grievance", details: "Attempt to access another customer's privacy case.", relatedRequestId: privacyRequest.id },
  }, 404, "other");
  const grievance = await request("/v1/workspace/privacy-requests/records", "POST", {
    title: "Appeal of privacy decision",
    data: { kind: "grievance", details: "I would like a separate review of the decision on my privacy request.", relatedRequestId: privacyRequest.id },
  }, 201, "customer");
  const reviewingPrivacyRequest = await request(`/v1/workspace/privacy-requests/records/${privacyRequest.id}`, "PATCH",
    { version: 1, status: "reviewing", reason: "Start the privacy request review" }, 200, "admin");
  await request(`/v1/workspace/privacy-requests/records/${privacyRequest.id}`, "PATCH", {
    version: reviewingPrivacyRequest.version, status: "completed", reason: "Attempt completion without deletion workflow",
    data: { resolutionSummary: "This request has been reviewed and completed after processing." },
  }, 409, "owner");
  const retentionCase = await request(`/v1/workspace/privacy-requests/records/${privacyRequest.id}`, "PATCH", {
    version: reviewingPrivacyRequest.version, status: "retention-required", reason: "Record a policy-bound retention decision",
    data: { retentionBasis: "The records remain subject to the approved statutory retention schedule.", retentionReviewDate: "2099-01-01" },
  }, 200, "owner");
  const grievanceReview = await request(`/v1/workspace/privacy-requests/records/${grievance.id}`, "PATCH",
    { version: 1, status: "reviewing", reason: "Begin the linked grievance review" }, 200, "admin");
  const resolvedGrievance = await request(`/v1/workspace/privacy-requests/records/${grievance.id}`, "PATCH", {
    version: grievanceReview.version, status: "completed", reason: "Record the grievance review outcome",
    data: { resolutionSummary: "A separate reviewer examined the request and documented this customer-facing outcome." },
  }, 200, "owner");
  assert.equal(retentionCase.status, "retention-required");
  assert.equal(resolvedGrievance.status, "completed");
  assert((await db.select().from(workflowRecords).where(eq(workflowRecords.id, privacyRequest.id))).length === 1);
  console.log("PASS linked privacy grievances, MFA-reviewed retention decisions and fail-closed deletion requests");
  await db.update(adoptionOrders).set({ state: "reserved" }).where(eq(adoptionOrders.id, orderId));
  await request(`/v1/me/adoptions/${orderId}/passport`, "GET", undefined, 409);
  console.log("Twenty customer-service, supplier, care-commerce, evidence and reporting verification groups passed. No live messages, payments or public data changes occurred.");
} finally {
  const storage = new ObjectStorageService();
  const supportFiles = await db.select({
    sourcePath: supportAttachments.sourcePath, objectPath: supportAttachments.objectPath,
  }).from(supportAttachments);
  for (const { sourcePath, objectPath } of supportFiles) {
    for (const path of [sourcePath, objectPath].filter((p): p is string => !!p)) {
      try { await (await storage.getObjectEntityFile(path)).delete({ ignoreNotFound: true }); } catch { /* test cleanup is best effort */ }
    }
  }
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
