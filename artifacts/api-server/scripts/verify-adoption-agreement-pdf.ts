import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import type { AdoptionOrderRecord } from "@workspace/db";
import { adoptionAgreementPdf } from "../src/lib/platform/certificates/agreement-pdf";

const date = new Date("2026-01-15T12:00:00.000Z");
const agreement = {
  name: "Mango Harvest",
  version: "v2",
  benefit: "10 kg across 12 months",
  inclusions: "Tree care and seasonal updates",
  exclusions: "Delivery outside approved regions",
  risks: "Harvest may vary by season",
  shortfallPolicy: "As stated in the accepted scheme",
  fulfilmentPolicy: "Collection from the farm",
  deliveryRegions: "Tamil Nadu",
  cancellationPolicy: "As stated in the accepted scheme",
  disclosures: "No yield is guaranteed",
  terms: "The customer accepted this saved agreement at checkout.",
};
const base = {
  id: "22222222-2222-4222-8222-222222222222",
  customerId: "33333333-3333-4333-8333-333333333333",
  treeId: "44444444-4444-4444-8444-444444444444",
  approvalId: "55555555-5555-4555-8555-555555555555",
  idempotencyKey: "66666666-6666-4666-8666-666666666666",
  state: "active",
  mode: "live",
  capacityBps: 5000,
  feePaise: 988800,
  taxPaise: 0,
  deliveryFeePaise: 0,
  totalPaise: 988800,
  fulfilment: "collection",
  customerName: "Test adopter",
  verifiedPhone: "test-phone-unavailable",
  deliveryAddress: "",
  treeSnapshot: { name: "Mango Tree", treeCode: "PAT-001", farmName: "Vaigai Orchard" },
  agreement,
  consentedAt: date,
  providerOrderId: "order_Test123",
  paymentId: "pay_Test123",
  expiresAt: date,
  activatedAt: date,
  endsAt: date,
  lastCheckedAt: date,
  createdAt: date,
  updatedAt: date,
} as AdoptionOrderRecord;

async function main() {
  const liveBytes = await adoptionAgreementPdf(base);
  assert.equal(Buffer.from(liveBytes).toString("ascii", 0, 5), "%PDF-");
  const livePdf = await PDFDocument.load(liveBytes);
  assert.equal(livePdf.getTitle(), `Pick My Tree agreement · ${base.id}`);
  assert.equal(livePdf.getPageCount(), 1);

  const testOrder = {
    ...base,
    mode: "test",
    customerName: "தமிழ் & Adopter",
    agreement: {
      ...agreement,
      name: "மாங்காய் திட்டம்",
      terms: "Seasonal terms and customer disclosures. ".repeat(300),
    },
  } as AdoptionOrderRecord;
  const testBytes = await adoptionAgreementPdf(testOrder);
  const testPdf = await PDFDocument.load(testBytes);
  assert.match(testPdf.getSubject() ?? "", /TEST MODE/);
  assert.ok(testPdf.getPageCount() > 1, "long saved terms should paginate");

  console.log(`Adoption agreement PDF checks passed: ${livePdf.getPageCount()} live page, ${testPdf.getPageCount()} test pages.`);
}

void main();
