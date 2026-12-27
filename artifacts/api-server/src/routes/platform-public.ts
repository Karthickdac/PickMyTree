import { Router, type IRouter } from "express";
import { and, asc, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { db, workflowRecords, consentEvents, adoptionApprovals } from "@workspace/db";
import {
  ListPublicTreesQueryParams, ListPublicTreesResponse, GetPublicTreeResponse, ListPublicPlansResponse,
  ListPublicFarmsResponse, ListArticlesResponse, ListPublicFaqsResponse, GetPublicHomeBannerResponse,
  SubmitEnquiryBody, SubmitEnquiryResponse, GetReadinessResponse,
} from "@workspace/api-zod";
import { PlatformError } from "../lib/platform/access";
import { isPublicFarm, isPublicTree, farmDTO, photos } from "../lib/platform/catalogue";
import { currentApproval, treeOffers, offerFromApproval, capacityUsed } from "../lib/platform/adoption-eligibility";
import { paymentAvailability } from "../lib/platform/razorpay";
import { publishedSchemesForTree, publishedPlanListings } from "../lib/platform/public-schemes";
const router: IRouter = Router();

router.get("/v1/readiness", async (_req, res): Promise<void> => {
  const trees = await treeInventory(), payment = paymentAvailability();
  const open = payment.acceptingPayments && trees.some(t => t.adoptionEligible);
  res.json(GetReadinessResponse.parse({
    adoptionsOpen: open,
    message: open ? (payment.mode === "test" ? "Checkout is available in a non-live payment environment. No real funds are collected." : "Choose an available tree and approved scheme to continue to secure checkout.") : "Check each tree's current verification, scheme and payment availability.",
    gates: ["Real farm authority and verified tree evidence", "Approved scheme terms and harvest remedies", "Connected and verified payment gateway", "Complete commercial and fulfilment workflows"],
  }));
});
router.get("/v1/public/farms", async (_req, res): Promise<void> => {
  const farms = await db.select().from(workflowRecords).where(eq(workflowRecords.module, "farms"));
  const listings = await Promise.all(farms.filter(isPublicFarm).map(async f => ({ ...(await farmDTO(f)), isSample: f.data.isSample === true && !(await currentApproval(f)) })));
  listings.sort((a, b) => Number(a.isSample) - Number(b.isSample) || a.name.localeCompare(b.name));
  res.json(ListPublicFarmsResponse.parse(listings.map(f => ({ ...f, image: f.images[0]?.url }))));
});
export async function treeInventory() {
  const farms = (await db.select().from(workflowRecords).where(eq(workflowRecords.module, "farms"))).filter(isPublicFarm);
  const trees = (await db.select().from(workflowRecords).where(eq(workflowRecords.module, "trees"))).filter(isPublicTree);
  // Batch the latest approval review per tree (catalogue can hold 500+ trees).
  const approvalRows = trees.length ? await db.select().from(adoptionApprovals)
    .where(inArray(adoptionApprovals.recordId, trees.map(t => t.id)))
    .orderBy(desc(adoptionApprovals.reviewSequence)) : [];
  const latestReview = new Map<string, (typeof approvalRows)[number]>();
  for (const row of approvalRows) if (!latestReview.has(row.recordId)) latestReview.set(row.recordId, row);
  const listings = await Promise.all(trees.map(async t => {
    const farm = farms.find(f => f.id === t.farmId);
    if (!farm) return null;
    const images = await photos(t.data.imageIds);
    const review = latestReview.get(t.id);
    const approval = review?.decision === "approve" && review.sourceVersion === t.version &&
      (!review.validUntil || review.validUntil >= new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())) ? review : undefined;
    const offers = approval ? await treeOffers(t) : [];
    const used = offers.length ? await capacityUsed(t.id, paymentAvailability().mode) : [];
    const units = used.reduce((sum, o) => sum + o.capacityBps, 0);
    const available = offers.some(a => {
      const c = a.snapshot.configuration as { allocationType: string; maxAdopters: number; sharePercent: number };
      const weight = c.allocationType === "fixed-quantity" ? Math.ceil(10000 / c.maxAdopters) : c.allocationType === "exclusive-harvest" ? 10000 : Math.ceil(c.sharePercent * 100);
      return units + weight <= 10000 && used.filter(o => o.approvalId === a.id).length < c.maxAdopters;
    });
    return { id: t.id, treeCode: t.data.treeCode, name: t.title, species: t.data.species, variety: t.data.variety,
      farmName: farm.title, zone: t.data.zone, status: t.status, description: t.data.description, age: t.data.age,
      inspectedAt: approval?.snapshot.inspectedOn ?? t.data.inspectedAt, productiveAssessment: t.data.productiveAssessment,
      images, image: images[0]?.url, farmId: farm.id, isSample: t.data.isSample === true && !approval,
      adoptionEligible: available };
  }));
  return listings.filter((t): t is NonNullable<typeof t> => t !== null)
    .sort((a, b) => Number(a.isSample) - Number(b.isSample) || String(a.variety).localeCompare(String(b.variety)) || String(a.treeCode).localeCompare(String(b.treeCode)));
}
router.get("/v1/public/trees", async (req, res): Promise<void> => {
  const query = ListPublicTreesQueryParams.parse(req.query);
  const trees = (await treeInventory()).filter(t => (!query.species || String(t.species).toLowerCase() === query.species.toLowerCase()) &&
    (!query.search || `${t.name} ${t.variety} ${t.treeCode} ${t.farmName} ${t.species}`.toLowerCase().includes(query.search.toLowerCase())));
  res.json(ListPublicTreesResponse.parse(trees));
});
const pinCache = new Map<string, { city: string; state: string }>();
router.get("/v1/public/pincode/:pin", async (req, res): Promise<void> => {
  const pin = String(req.params.pin ?? "");
  if (!/^[1-9]\d{5}$/.test(pin)) throw new PlatformError(400, "Enter a 6-digit PIN code.");
  const cached = pinCache.get(pin);
  if (cached) { res.json({ pin, ...cached }); return; }
  let payload: unknown;
  try {
    const upstream = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: AbortSignal.timeout(5000) });
    if (!upstream.ok) throw new Error("upstream");
    payload = await upstream.json();
  } catch {
    throw new PlatformError(502, "We could not look up that PIN code right now. Please type your city and state.");
  }
  const first = Array.isArray(payload) ? payload[0] : null;
  const offices = first?.Status === "Success" && Array.isArray(first.PostOffice) ? first.PostOffice : [];
  const office = offices.find((item: { DeliveryStatus?: string }) => item.DeliveryStatus === "Delivery") ?? offices[0];
  if (!office?.District || !office?.State)
    throw new PlatformError(404, "We could not find that PIN code. Check it, or type your city and state yourself.");
  const result = { city: String(office.District), state: String(office.State) };
  pinCache.set(pin, result);
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.json({ pin, ...result });
});
router.get("/v1/public/plans", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(ListPublicPlansResponse.parse(await publishedPlanListings()));
});
router.get("/v1/public/trees/:id", async (req, res): Promise<void> => {
  const tree = (await treeInventory()).find(t => t.id === req.params.id || t.treeCode === req.params.id);
  if (!tree) throw new PlatformError(404, "This tree is not in the public directory.");
  const [record] = await db.select().from(workflowRecords).where(eq(workflowRecords.id, tree.id));
  res.json(GetPublicTreeResponse.parse({ tree, schemes: await publishedSchemesForTree(record!) }));
});
router.get("/v1/public/articles", async (_req, res): Promise<void> => {
  const articles = await db.select().from(workflowRecords).where(and(eq(workflowRecords.module, "articles"), eq(workflowRecords.status, "published")));
  const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
  const complete = articles.filter(article =>
    text(article.title) && ["category", "titleTa", "categoryTa", "excerpt", "excerptTa", "body", "bodyTa"]
      .every(key => text(article.data[key])),
  );
  res.json(ListArticlesResponse.parse(complete.map(a => ({
    id: a.id, title: a.title, titleTa: String(a.data.titleTa),
    category: String(a.data.category), categoryTa: String(a.data.categoryTa),
    excerpt: String(a.data.excerpt), excerptTa: String(a.data.excerptTa),
    body: String(a.data.body), bodyTa: String(a.data.bodyTa), readingMinutes: a.data.readingMinutes,
  }))));
});
router.get("/v1/public/faqs", async (_req, res): Promise<void> => {
  const records = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.module, "faqs"), eq(workflowRecords.status, "published"),
  )).orderBy(asc(workflowRecords.createdAt), asc(workflowRecords.id));
  const faqs = records.map(record => ({
    id: record.id,
    category: String(record.data.category ?? ""),
    questionEn: String(record.data.questionEn ?? ""),
    answerEn: String(record.data.answerEn ?? ""),
    questionTa: String(record.data.questionTa ?? ""),
    answerTa: String(record.data.answerTa ?? ""),
  })).filter(item => item.category && item.questionEn && item.answerEn && item.questionTa && item.answerTa);
  res.json(ListPublicFaqsResponse.parse(faqs));
});
router.get("/v1/public/home-banner", async (_req, res): Promise<void> => {
  const records = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.module, "home-banners"), eq(workflowRecords.status, "published"),
  )).orderBy(desc(workflowRecords.updatedAt), desc(workflowRecords.createdAt)).limit(50);
  const keys = [
    "eyebrowEn", "eyebrowTa", "line1En", "line2En", "line3En", "line1Ta", "line2Ta", "line3Ta",
    "descriptionEn", "descriptionTa",
  ] as const;
  const record = records.find(candidate => keys.every(key =>
    typeof candidate.data[key] === "string" && String(candidate.data[key]).trim().length > 0,
  ));
  if (!record) {
    res.json(GetPublicHomeBannerResponse.parse(null));
    return;
  }
  res.json(GetPublicHomeBannerResponse.parse({
    id: record.id,
    eyebrowEn: String(record.data.eyebrowEn),
    eyebrowTa: String(record.data.eyebrowTa),
    line1En: String(record.data.line1En), line2En: String(record.data.line2En), line3En: String(record.data.line3En),
    line1Ta: String(record.data.line1Ta), line2Ta: String(record.data.line2Ta), line3Ta: String(record.data.line3Ta),
    descriptionEn: String(record.data.descriptionEn), descriptionTa: String(record.data.descriptionTa),
  }));
});
router.post("/v1/public/enquiries", async (req, res): Promise<void> => {
  const input = SubmitEnquiryBody.parse(req.body);
  if (input.consent !== true) throw new PlatformError(400, "Please explicitly consent to being contacted about this enquiry.");
  if (input.eventDate && (!/^\d{4}-\d{2}-\d{2}$/.test(input.eventDate) || Number.isNaN(Date.parse(input.eventDate)))) throw new PlatformError(400, "Event date must be a valid date.");
  const id = await db.transaction(async tx => {
    const [row] = await tx.insert(workflowRecords).values({ module: "enquiries", title: `${input.kind} enquiry`, status: "new", data: { ...input, consent: undefined } }).returning();
    await tx.insert(consentEvents).values({ recordId: row!.id, purpose: "enquiry-contact", version: "enquiry-contact-1", accepted: "true" });
    return row!.id;
  });
  res.status(201).json(SubmitEnquiryResponse.parse({ id, message: "Your enquiry has been recorded. Keep this reference for follow-up. This does not reserve a tree or confirm an order." }));
});
export default router;
