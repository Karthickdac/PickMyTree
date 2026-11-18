import assert from "node:assert/strict";
import type { AdoptionCheckout, AdoptionOffer } from "@workspace/api-client-react";
import {
  adoptionDetailsError, adoptionEstimate, canReserveAdoption, consumeAdoptionPayment,
  requestAdoptionPayment, resolveAdoptionOffer, prepareAdoptionRequest, clearAdoptionRequest,
} from "../../pick-a-tree/src/lib/adoption-flow";
import { readDraft, writeDraft } from "../../pick-a-tree/src/components/adoption/draft";

// Pure client invariants and read-only public API checks. No orders, grants,
// payment sessions, database fixtures or customer communications are created.
const offer: AdoptionOffer = {
  id: "approval-one", schemeId: "scheme-one", name: "Harvest plan", version: 2,
  feePaise: 10000, taxBps: 1800, deliveryFeePaise: 500, durationMonths: 12,
  benefit: "A recorded harvest entitlement", fulfilmentMethods: ["pickup", "delivery", "sale-settlement"],
  deliveryRegions: "Configured region", fulfilmentPolicy: "Plan-specific fulfilment",
  risks: "Actual yields vary", shortfallPolicy: "Plan-specific shortfall policy",
  cancellationPolicy: "Plan-specific cancellation terms", terms: "Immutable accepted terms",
  agreementVersion: "agreement-one", inclusions: "", exclusions: "",
};
const second = { ...offer, id: "approval-two", schemeId: "scheme-two" };
assert.equal(resolveAdoptionOffer([offer, second], "scheme-two"), second);
assert.equal(resolveAdoptionOffer([offer, second], "approval-two"), second);
assert.equal(resolveAdoptionOffer([offer], "missing"), undefined);
assert.deepEqual(adoptionEstimate(offer, "delivery"), { feePaise: 10000, taxPaise: 1800, deliveryFeePaise: 500, totalPaise: 12300 });
assert.equal(adoptionEstimate(offer, "pickup")?.totalPaise, 11800);
assert.equal(adoptionEstimate(offer, "sale-settlement")?.totalPaise, 11800);
assert.equal(adoptionEstimate(offer, "invalid"), null);
assert.equal(adoptionDetailsError("pickup", "  Adopter  ", ""), null);
assert.equal(adoptionDetailsError("sale-settlement", "Adopter", ""), null);
assert.ok(adoptionDetailsError("delivery", "Adopter", "short"));
assert.ok(adoptionDetailsError("pickup", "A", ""));
assert.ok(adoptionDetailsError("unknown", "Adopter", "A complete address"));
assert.equal(adoptionDetailsError("delivery", "Adopter", "House, street, district, PIN"), null);
console.log("PASS scheme/offer selection, paise totals and method-specific details validation");

const checkout = { tree: { adoptionEligible: true }, offers: [offer], payment: { acceptingPayments: true }, blockers: [] } as unknown as AdoptionCheckout;
const reserve = (data = checkout, consent = true, method = "pickup") =>
  canReserveAdoption(data, offer.id, method, "Adopter", "", consent);
assert.equal(reserve(), true);
assert.equal(reserve(checkout, false), false);
assert.equal(reserve(checkout, true, "delivery"), false);
assert.equal(reserve(checkout, true, "unknown"), false);
assert.equal(reserve({ ...checkout, offers: [] }), false);
assert.equal(reserve({ ...checkout, blockers: ["Unavailable"] }), false);
assert.equal(reserve({ ...checkout, tree: { ...checkout.tree, adoptionEligible: false } }), false);
assert.equal(reserve({ ...checkout, payment: { ...checkout.payment, acceptingPayments: false } }), false);
assert.equal(canReserveAdoption(checkout, "missing-offer", "pickup", "Adopter", "", true), false);
console.log("PASS final consent, current eligibility, actual offer and fulfilment safeguards");

assert.equal(consumeAdoptionPayment("order-one"), false);
requestAdoptionPayment("order-one");
assert.equal(consumeAdoptionPayment("another-order"), false);
assert.equal(consumeAdoptionPayment("order-one"), true);
assert.equal(consumeAdoptionPayment("order-one"), false);
requestAdoptionPayment("order-two");
requestAdoptionPayment("order-three");
assert.equal(consumeAdoptionPayment("order-two"), false);
assert.equal(consumeAdoptionPayment("order-three"), true);
console.log("PASS one-use explicit payment intent, order binding and duplicate-open prevention");

const storage = new Map<string, string>();
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
  getItem(key: string) { return storage.get(key) ?? null; },
  setItem(key: string, value: string) { storage.set(key, value); },
  removeItem(key: string) { storage.delete(key); },
} });
storage.set("pmt-reserve-keys", JSON.stringify({ '["legacy customer details"]': "00000000-0000-4000-8000-000000000001" }));
const fingerprint = JSON.stringify({ name: "Private adopter", deliveryAddress: "Private street", offerId: offer.id });
const first = await prepareAdoptionRequest(fingerprint);
assert.deepEqual(await prepareAdoptionRequest(fingerprint), first);
assert.match(first.storageKey, /^[a-f0-9]{64}$/);
const stored = storage.get("pmt-reserve-keys")!;
assert.equal(/Private|street|legacy/.test(stored), false);
clearAdoptionRequest(first.storageKey);
assert.notEqual((await prepareAdoptionRequest(fingerprint)).idempotencyKey, first.idempotencyKey);
writeDraft("tree", { scheme: offer.schemeId, method: "pickup", step: 1 });
assert.deepEqual(Object.keys(JSON.parse(storage.get("pmt-checkout-draft:tree")!)).sort(), ["at", "method", "scheme", "step"]);
assert.equal(readDraft("tree")?.method, "pickup");
storage.set("pmt-checkout-draft:tree", JSON.stringify({ at: Date.now() - 31 * 60_000, scheme: offer.schemeId }));
assert.equal(readDraft("tree"), null);
storage.set("pmt-checkout-draft:tree", JSON.stringify({ at: Date.now() + 60_000, scheme: offer.schemeId }));
assert.equal(readDraft("tree"), null);
storage.set("pmt-checkout-draft:tree", "{malformed");
assert.equal(readDraft("tree"), null);
console.log("PASS private-free idempotency keys, safe retries, draft allowlist and expiry validation");

const domain = process.env.REPLIT_DEV_DOMAIN;
assert.ok(domain, "REPLIT_DEV_DOMAIN is required for the read-only development API checks.");
const base = `https://${domain}/api/v1`;
async function read(path: string) {
  const response = await fetch(base + path);
  assert.equal(response.status, 200, `${path}: ${response.status}`);
  return response.json();
}
const plans = await read("/public/plans");
assert.ok(Array.isArray(plans) && plans.length > 0);
for (const plan of plans) {
  assert.ok(Number.isSafeInteger(plan.feePaise) && plan.feePaise >= 0);
  assert.ok(plan.durationMonths > 0 && plan.fulfilmentMethods.length > 0 && plan.trees.length > 0);
  assert.equal(plan.legalReviewReference, undefined);
  assert.equal(plan.configuration, undefined);
  assert.equal(plan.evidenceReference, undefined);
  assert.equal(plan.authorityReference, undefined);
  for (const tree of plan.trees) {
    const detail = await read(`/public/trees/${tree.id}`);
    const matching = detail.schemes.find((scheme: { id: string }) => scheme.id === plan.id);
    assert.ok(matching, "A comparison plan must actually be assigned to its public tree.");
    assert.equal(matching.feePaise, plan.feePaise);
    assert.equal(detail.tree.species, plan.species);
    const eligibility = await read(`/adoption-checkout/${tree.id}`);
    if (!eligibility.tree.adoptionEligible || eligibility.blockers.length || !eligibility.payment.acceptingPayments) {
      const actual = eligibility.offers[0];
      assert.equal(canReserveAdoption(eligibility, actual?.id ?? plan.id, plan.fulfilmentMethods[0], "Adopter", "A complete delivery address", true), false);
    }
  }
}
console.log(`PASS ${plans.length} real published plans, exact tree assignments, public data allowlist and preserved purchase gates`);
