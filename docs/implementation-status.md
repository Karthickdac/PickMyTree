# Pick My Tree — requirements and implementation register

The full-platform task is **in progress**, not complete. A draft editor is not a
completed domain workflow. Publication of a price is not physical verification,
legal approval, a live payment or fulfilment. The original C01–C20 identifiers
refer to `.local/tasks/pick-a-tree-full-platform.md` and the supplied requirements.

## Working screens and persistent behavior

- Public website, searchable tree catalogue and compact tree details.
- Homepage story section with user-provided gift imagery and an optimized,
  play-on-demand orchard clip; assets are labelled as campaign visuals, not
  customer testimonials or specific-farm proof.
- Editable farm/tree catalogue with scoped permissions, version conflicts,
  archive/restore and real persistent App Storage photo uploads.
- Full scheme configuration, revision history, publish/unpublish, assigned-tree
  listings and immutable independently approved commercial snapshots.
- Actual authority/inspection review records with expiry, source-version checks,
  reviewer separation and reasoned owner-review override.
- Transactional ten-minute adoption holds, server-owned totals, accepted
  agreements, direct Razorpay Orders and Standard Checkout, captured-payment
  verification, signed raw-body webhooks and pending-payment reconciliation.
- Own orders, payment recovery/status and printable agreement/receipt.
- Private tree-adoption certificates after verified payment, with saved purchaser,
  tree and scheme facts, private purchase-verification QRs, stable certificate
  numbers, illustrated previews and A4 landscape PDF downloads. Test certificates
  are visibly marked and never claim an actual adoption.
- Personal, wedding, corporate and other occasion gifts built on existing
  configured schemes: yield-pool or shared-tree allocations, server-priced
  prepaid batches, private one-use recipient QR codes, mobile-OTP redemption,
  account entitlements, printable PDF ranges and purchaser redemption status.
  Gifts do not create exclusive adoptions for guests or charge recipients.
- Own activated adoption Passport, compact tree imagery, masked location,
  current inspection status, immutable accepted agreement and approved field
  observations with private, reviewed photo evidence. Agronomy assessments use
  farm-scoped expert assignments, private version-bound photo evidence and due
  in-app follow-up reminders.
- Support conversations, internal staff notes, assignee validation, optimistic
  status changes, resolution, customer reopening and satisfaction feedback.
- Persisted response/resolution targets and deduplicated automatic escalation.
- Private in-app notification inbox with English/Tamil event copy, unread/read
  tracking and safe links for support, adoption, gift, care offers, approved tree updates
  and verified harvest allocation/fulfilment events. Administrators can draft bilingual templates,
  publish them with an independent reviewer, and retain the published revision.
- Super Admin MFA-protected staff grants/revocations, scope validation,
  protected owner access, self-change prevention and permission-change audit.
- Permission-scoped operational metrics, date filters, payment-mode separation,
  documented definitions and MFA-protected audited aggregate CSV exports.
- Customer profile, verified read-only sign-in number, language/channel
  preferences, real enquiries and privacy-request records.

## Coverage register — no omitted requirements

All rows below are partial until their remaining acceptance is satisfied.
Software gaps and external dependencies are deliberately distinguished.

| ID / requirements | Screen and API evidence | Persistent rules / checks | Remaining software and acceptance |
|---|---|---|---|
| C01 Public website | `/`, `/adopt`, `/adopt/:id`, `/farms`, `/farms/:id`, information/gift/contact/learning pages; `platform-public.ts` | Public listings, real enquiry persistence, farm-specific public tree cards, no fabricated adoption availability; content managers can draft bilingual FAQs and homepage hero copy, with administrator publication; the FAQ page and hero use complete English/Tamil records while preserving readable built-in copy until records are published; baseline FAQ and hero copy can be imported as unpublished CMS drafts; articles now require English and Tamil fields and render by selected language; page titles, descriptions and Open Graph/Twitter metadata update with the selected locale where translated copy exists | Content staff must import and review baseline drafts before publishing; SEO/accessibility acceptance; genuine operational content |
| C02 Accounts/portal | `/sign-in`, `/portal`, profile/orders/adoptions/support/notifications; `platform-account.ts` | Auth0 verified mobile identity, own records, consent history, saved delivery address book with one default, checkout address selection/prefill, private customer-data export, sign-in number cannot be rewritten through profile | Critical-account-change/recovery and deletion/retention fulfilment; actual signed-in/mobile acceptance |
| C03 Farm/tree inventory | `/manage/farms`, `/workspace/zones`, farm/tree/photo editor, private authority-document panel, `/manage/adoption-readiness`; catalogue and review routes | Optimistic locking, permanent tree codes, current-source approval, real-photo checks, expiry and independent review; private farm authority PDFs require MFA upload and a different administrator's exact-version approval; edits invalidate that evidence; MFA/farm-scoped permanent QR labels point only to the public tree page and audit each generation; farm-scoped zone codes are normalized and unique; new tree listings require an independently approved zone from the same farm; assigned workers can record version-checked QR matches/mismatches on in-progress tasks | Surveyed boundary mapping, approved replacement/reassignment and broader scoped team workflows; real inspections and legal authority acceptance |
| C04 Schemes | `/manage/schemes`, revisions/preview, public published cards | Exact paise; plans are species-specific with optional variety refinement, selectable matching trees, and public tree pages show only same-species plans; each selected tree still needs its own approval; published listings separate from immutable purchase approval | Purchased-formula harvest calculation and full commercial/legal operational acceptance |
| C05 Reservation/commerce | `/checkout/:treeId`, `/adoption-orders/:id`, `/manage/refunds`; `adoption-checkout.ts`, `adoption-orders.ts`, `adoption-refunds.ts` | Transactional capacity, idempotency, exact captures, raw signatures, late-payment review, immutable agreements; private accepted-agreement PDF after verified activation; customer refund requests, separate MFA staff review, one-time provider submission, signed refund-webhook reconciliation and audited manual dashboard reconciliation | Statutory invoice; renewal and closure rules; actual paid provider test and webhook delivery |
| C06 Passport/media | `/portal/trees/:adoptionId`; `/workspace/updates`; `passport.ts`, `observation-evidence.ts` | Own activated adoption only; masks exact GPS/private documents; current inspection distinct from accepted agreement; versioned field photos require independent review; timeline includes approved care updates and verified measured harvest allocations without claiming fulfilment | Full seasonal/lifecycle timeline, real-world inspection and media authenticity acceptance |
| C07 Field operations | `/workspace/tasks` with private task photos, review, local task-note/status drafts and IndexedDB offline photo drafts | Farm-scoped assignment; sanitized uploads; independent MFA review; rejection/resubmission; seven-day user-scoped task-list cache across reloads with task-only fields, no location/customer/evidence data, and sign-out clearing; seven-day user/task-scoped notes/status intents/photos; status changes stay local until task refresh and explicit online confirmation; metadata-free offline WebP, 8-photo/24 MB limits, version-checked sync/rebase; assigned workers can record in-progress tree QR matches/mismatches; 30-minute temporary uploads are cleaned with retry | Broader mobile/device acceptance, submitted-evidence retention policy and real field acceptance |
| C08 Agronomy | `/workspace/assessments`, `/workspace/recommendations`; `platform-workspace.ts`, `observation-evidence.ts` | Farm-scoped agronomist roster and assignment; “assigned to me” queue; MFA-protected private JPEG/PNG/WebP assessment evidence, metadata removal, SHA-256, exact draft-version binding and independent review; due follow-up creates a deduplicated in-app reminder for the currently assigned, authorized agronomist; recommendations require a current independently approved assessment with approved photo evidence for the same tree, a currently approved product safety PDF and an exact matching approved-use code; no automatic orders or customer charges | Real credential, field-photo authenticity, external reminder delivery and treatment acceptance |
| C09 Optional Nourish | `/portal/care`; `care-commerce.ts`; `care-commerce.ts` schema; recommendation editor | Current paid offers require agronomist approval, a current assessment and approved product safety record; expiry, versioned view/decline/consent, separate Razorpay order and no-cancellation/no-refund disclosure; verified live payment creates a farm-scoped task, independently reviewed evidence verifies application; test payments never create work; customer export and Tamil notifications include care decisions/status | Legal/professional acceptance of the no-refund terms, live gateway and webhook acceptance, real farm execution, and operator acceptance of task timing/scheduling |
| C10 Products/batches | Product safety-document panel; `/workspace/batches`, `/workspace/suppliers`; `inventory-ledger.ts`, `product-safety-evidence.ts` | Staff-only supplier directory with draft/submission/approval states and explicit limits on internal review; product submission/approval requires a version-bound private PDF, parsed and fingerprinted without altering source bytes, independent authorized review, staff-only attachment downloads; batch release requires a farm-scoped sanitized supplier photo; append-only inventory movements and safety checks | External verification of supplier/product labels/authorization; treatment application still depends on current released stock, the exact recommendation and farm evidence; qualified safety acceptance and real stock records |
| C11 Harvest capture | `/workspace/harvest`; `harvest-ledger.ts` | Farm-scoped measured lots; exact gram totals; grade/loss reconciliation; calibrated-scale or standard-container method; recent MFA; recorder/submitter-independent reviews; monotonic review sequence; append-only corrections; sanitized private photos tied to exact revisions, SHA-256 fingerprints, upload-expiry cleanup and photo-required submission; only current verified revisions enter summary totals | Real field/weight acceptance and operational validation of photo provenance |
| C12 Entitlement/fulfilment | `/workspace/harvest`; customer `/portal/harvest`, `/portal/gifts` and linked `/portal/support` requests; `harvest-ledger.ts`, `harvest-fulfilment.ts`, `customer-service.ts` | One-time allocation from the current independently verified lot revision; optional India-local harvest time; date-only lots require paid live adoption or gift terms to cover the full date and fail closed on same-day starts/ends or gift-expiry ambiguity; separate MFA reviewer; saved approval/version terms and rounding rules; fixed-quantity caps per adoption order and per gift certificate; certificate-to-tree sequence mapping; combined adoption/gift capacity checks; no test-order allocations; immutable run/replay protection; recipient yield appears only after gift claim; partial package quantities cannot exceed an allocation; audited packing/dispatch/receipt events and farm-scoped private proof photos; customers can request review from their own adoption or claimed-gift allocation; support stores the purchased plan policy snapshot, checks ownership, and does not auto-approve a replacement or refund; `verify-harvest-ledger.ts` covers same-day ambiguity and recorded-time allocation | Approved automatic shortfall remedies, carrier acceptance and operational validation; realized-sale evidence, costs and settlement ledger |
| C13 Personal/corporate gifting | `/gift`, `/manage/gifts`, `/gift-orders`, `/redeem`, `/verify`, `/portal/gifts`; `tree-gifts.ts` | Existing scheme-version price/terms, test/live separation, backed yield capacity, own-batch access, unique encrypted one-use claim tokens, locked/idempotent redemption, no recipient contact exposure; admin-configured quantity discount tiers apply server-side using exact paise and are saved in the paid order snapshot; purchaser can assign names to individual certificate numbers, import names-only CSV, print personalized certificates, and cannot change a claimed recipient's name | Business approval for live gifting, real public deployment URL, provider-paid bulk acceptance; bespoke quote approval/conversion above online limits, artwork approval/branding, scheduled dispatch and proof-approval workflow |
| C14 Experiences | Visit enquiries only | No unapproved visit availability is advertised | Approved offers, capacity/availability, safety/accessibility/consent, paid/free booking, weather cancellation/refunds and fulfilment |
| C15 Notifications/localization | `/portal/notifications`, `/workspace/notification-templates`, localized event DTOs, profile language/preferences | Admin-only MFA-protected bilingual template drafts; independent publication review and one active template per event; support, adoption, gift, approved care-offer/payment/completion, approved tree-update, verified harvest allocation/fulfilment and due agronomy follow-up events use the published revision transactionally and retain its version; deduplicated in-app events and own read markers; no unconfigured SMS/WhatsApp send claims | Complete event inventory and reviewed default templates, full Tamil UI/content, durable external delivery outbox/retry/operator controls and approved providers |
| C16 Support/privacy | `/portal/support`, `/workspace/support`, `/workspace/support-policies`, profile privacy requests; `customer-service.ts`, `support.ts` | Own/queue separation, private internal notes and image attachments, audience-scoped sanitized files, idempotent replies, real first-response times, MFA-protected business-hour targets per severity with independent publication and per-case policy snapshots, escalation, owners, resolution/reopen/rating, rate-limited own-data JSON export; staff privacy-request writes require MFA; customers can file a linked grievance; retention decisions require a recorded basis and future review date | Approved financial remedies; actual deletion/closure execution under an approved retention policy; legal and operational acceptance of grievance handling |
| C17 Administration/CMS | `/manage/access`, `/manage/sales`, `/manage/office-bookings`, scoped workspace; `access-management.ts`, `team-sales.ts`, `office-bookings.ts`; staff navigation grouped by work area with independent expand/collapse, active-route indication, keyboard-accessible mobile drawer and Tamil labels | Super Admin + recent MFA for grants, existing-user-to-Agent assignment and Agent-to-Team-Head promotion; one-time non-admin Team Head bootstrap only when no team exists; Team Heads can invite new Agents only; promotion keeps the Agent’s existing membership/history and scopes head operations to the new team; personal commissions and withdrawals are selected and filtered by team; office staff/admin can create a customer-specific online checkout or cash booking, using either signed-paper consent with immediate receipt or OTP agreement followed by receipt entry; cash remains pending until receipt, then activates and can print a certificate; one-time OTP claim links attach signed-paper cash bookings to a customer account; Agents and Team Heads retain online-only booking links; no self change for general grants; protected owner; immediately effective revocation; permission audit | Review schedule and break-glass policy, complete CMS/settings, DB-level protected-history enforcement and every remaining named admin console; authenticated browser acceptance of the grouped menu and counter form; cash refunds remain outside the application |
| C18 Reports/KPIs | `/manage/reports`; `operations-reports.ts`; Replit Analytics for published-site page views and acquisition sources | Scoped task/support/payment metrics including due-today, overdue, blocked, weather-delayed and unassigned tasks; India-date-filtered verified harvest/allocation and inventory ledgers, including gift certificates; adoption checkout capture/activation funnel; exact paise and test/live separation; live refund requests/open work/provider-confirmed amounts; gift batches, paid totals, certificates and claim rates; farm-scoped package packed/ready/dispatch/delivery/pickup/receipt event counts and current open exceptions; privacy-safe adoption, gifting and care checkout events; audited contact-free CSV | Enable Replit Analytics in Publishing and publish/republish to collect page views, acquisition and custom events; internal cost/margin and visit/renewal KPIs still need source workflows; unavailable data is not represented as zero |
| C19 Security/reliability | Access middleware, origin/CSRF controls, headers/rate limiting, SDK auth, upload validation and commerce safeguards | Private-schema API permission/concurrency tests; private task, assessment, observation, harvest, product, supplier-batch and fulfilment evidence is sanitized or validated, fingerprinted where applicable, version-bound and scoped; temporary uploads are cleaned; no credentials in responses; customer data isolation; latest dependency audit reports 0 findings and SAST/privacy-dataflow scans report no findings | Manual security/access review, broader private-upload scanning/lifecycle, external job/outbox delivery controls, alerts and recovery/incident acceptance |
| C20 Delivery/acceptance | Generated API contracts, shared type checks, verification scripts, existing public/mobile browser pass | Tests are evidence only for their exercised paths, not full release approval | Full reference journey, signed-in screens, paid sandbox flow, accessibility/load/device/field acceptance, recovery rehearsal, operational training and external deployment handover |

## Verification evidence

- `verify-farm-management.ts`: catalogue persistence/access, stale edits,
  actual storage PUT/CORS/photo sealing and disguised content rejection.
- `verify-scheme-management.ts`: five groups including exact paise, calendar
  validation, concurrent edits, retained versions, publication transitions and
  no approval bypass.
- `verify-adoption-commerce.ts`: five groups in an isolated schema, including
  approval chronology/MFA, capacity, accepted agreements and provider rejection.
  It created one unpaid Razorpay Test Mode order. Its domain capture assertions
  used simulated trusted-provider responses, not an actual paid checkout.
- `verify-adoption-refunds.ts`: isolated customer ownership, idempotent request,
  refund balance caps, finance-only queue, recent-MFA approval, one-time provider
  submission, duplicate webhook reconciliation and no-retry uncertain outcomes.
  Provider calls were stubbed; no real refund or live dashboard flow was tested.
  Finance report assertions cover live refund counts, open work, confirmed
  amounts, CSV output and omission of unsupported test-mode refund metrics.
- `verify-adoption-agreement-pdf.ts`: checks the downloadable saved agreement,
  payment metadata, Tamil content, test-mode labeling metadata and multi-page
  output for long saved terms. The private endpoint still requires the owner's
  authenticated session and a verified active order.
- `verify-profile-addresses.ts`: checks normalized saved-address records, the
  exactly-one-default rule, unique identifiers, length limits and the ten-address
  cap. It does not replace signed-in browser acceptance.
- `verify-customer-service.ts`: twenty groups in a disposable private schema:
  case idempotency/access, conversations/internal notes/MFA, triage/reopening/
  escalation, notifications/Tamil/verified phone, private account export and
   cross-customer isolation, grants/revocation/audit, Passport ownership/masked
    data, exact-version private field photos/MFA/independent moderation and owner-
     only photo retrieval, assigned agronomist queues and roster scoping, version-
     bound private assessment photos and idempotent due reminders, version-bound private product PDFs/independent review/
     staff-only access, private farm authority PDFs/MFA/independent exact-version
     review/invalidation, agronomist-only recommendation checks, permanent tree
   QR privacy/MFA, supplier directory draft/submission/approval access, plus
   report scope/paise/mode/checkout funnel/export.
- `verify-harvest-ledger.ts`: isolated-schema checks cover farm scope, MFA,
  balanced measurement/grade/loss records, recorder/submitter separation,
  private sanitized harvest-photo uploads, SHA-256 fingerprints, mandatory
  photo evidence, cross-farm download denial, malformed-image rejection and
  expired-upload cleanup, independent review, rejection, append-only corrections,
  verified-only totals, date-filtered reports, scheme-versioned adoption and gift-certificate
  allocations, saved certificate-to-tree ranges, per-certificate fixed-quantity caps,
  claim-only gift allocation visibility, live/test separation, idempotent allocation
  runs, package over-allocation prevention, farm/MFA checks, carrier and proof-reference
  requirements, customer ownership, private receipt confirmation, and the correction lock. It also exercises a real signed private task-photo
  upload, WebP sanitization/serving, denied cross-farm access, invalid-image
  rejection, expired-upload cleanup, task assignment, evidence return and
  independent approval. These checks do not verify physical harvest weights,
  pack or deliver produce, or settle sale proceeds. The gift-allocation test uses
  isolated paid-order records and does not make a gateway call or create a real
  customer entitlement.
- `verify-inventory-ledger.ts`: isolated-schema checks cover private sanitized
  supplier-batch photo upload, fingerprint, farm-scoped download, required proof
  before independent release and expired-upload cleanup; approved product
  use codes, quarantine and independent release, farm/MFA scope, exact stock
  movements, idempotent task-linked applications, recommendation limits,
  expiration, recall, adjustment, audit history and farm-scoped report metrics.
  It creates no live stock.
- `verify-guided-adoption.ts`: pure selection, paise totals, detail validation,
  consent/eligibility gates, one-use payment intent, hashed retry keys and
  non-sensitive draft checks; read-only comparison of all published plans with
  their actual public tree assignments. No orders or payments are created.
- `verify-office-bookings.ts` (`pnpm --filter @workspace/api-server run
  verify:office-bookings`): isolated-schema checks for staff role/MFA gates,
  signed-paper cash booking and later OTP claim, OTP-consented cash due and
  receipt activation, certificates, online checkout-link reservation and
  rejection of online payment for cash orders. It replaces gateway settings
  with private dummy values and blocks provider requests; no real charge or
  published data is involved. Authenticated browser and real live-payment
  acceptance remain separate.
- `pick-a-tree/scripts/verify-guided-ui.ts`: isolated DOM component checks for
  optional, session-deduplicated checkout analytics that cannot break flows;
  offline workspace reopening from a user-scoped persistent task list after reload,
  cache clearing on sign-out, field-only data, user/task-scoped
  offline note and photo retention, image sanitization, version
  rebase and explicit sync, farm-worker photo-upload and reviewer controls, harvest
  kilogram-to-gram conversion and reconciliation, required inventory
  receipt fields, all-plan comparison,
  cross-tree selection, Next/Back, delivery validation,
  saved-address prefill/selection, consent reset, totals, duplicate-click prevention, payment-intent handoff,
  sign-in return choices and unavailable-plan enquiry. HTTP is intercepted with
  local fixtures; this is not an authenticated browser or provider payment test.
- Razorpay Test Mode has an isolated payment path for published plans, with
  separate persistence, no tree reservation or real adoption, server-owned totals,
  version/consent checks, signed verification and webhook handling. Live-key
  operations are rejected on this path.
- `verify-razorpay-test-flow.ts`: four groups in a disposable schema covered
  auth/ownership, unavailable real adoption versus allowed test checkout, retry
  races, one real unpaid Razorpay test order, verification, simulated capture and
  webhook replay, no adoption/approval side effects and rejection with live keys.
  The component checks additionally covered automatic payment handoff, duplicate
  clicks, dismissal, same-order retry, decline, confirmation and reopening.
- `verify-adoption-certificates.ts`: private-schema checks cover
  purchaser-only access, unpaid/review states, stable IDs and saved purchase
  details, test/legacy-test markings, escaped SVG, long Tamil names and single-page
  PDF output; public QR verification without personal/payment data; gift batch PDF
   issuance, test status, safe entitlements, redemption/retry/duplicate-claim
   controls; gift report mode separation, paid batches, exact paise, certificate
   issuance, claims and cohort rate. No gateway calls, public catalogue changes
   or real certificates.
  The isolated component checks covered automatic success-screen presentation,
  PDF download, double-click prevention, preview retry and download/metadata
  recovery without changing the payment confirmation.
- `verify-team-sales.ts`: disposable-schema checks cover the one-time first Team
  Head bootstrap, Super Admin MFA and existing-user-to-Agent assignment,
  Agent-to-Team-Head promotion, retained Agent membership, scoped team-head
  access, separate team commissions/withdrawals and preserved booking history.
- Current API and web TypeScript checks pass. The newly added signed-in screens
  have not had an authenticated browser acceptance pass.
- Existing browser checks covered public tree/blocked checkout, phone sign-in
  entry, signed-out gates and mobile navigation. No OTP was requested by that
  test, and no authenticated approval, payment or receipt flow was verified.
- Security scans on 2026-12-14: dependency audit found 0 critical/high/moderate/
  low findings; SAST and privacy-dataflow scans returned no findings. These
  automated checks do not replace manual review or production acceptance.

## Signed-in and payment acceptance run — 2026-12-16

- Production deployment metadata reports `https://pickmytree.replit.app` as the
  active URL with a successful build. Production `AUTH0_BASE_URL` matches that
  origin, and the public `/api/v1/auth/config` endpoint returned HTTP 200 with
  phone authentication configured.
- A production Auth0 authorization request used
  `https://pickmytree.replit.app/api/auth/callback` and `connection=sms`.
  Auth0 redirected to its `/u/login/identifier` screen, indicating that this
  production callback was accepted for authorization. No phone number was
  entered, no SMS was requested, and no OTP callback completed. The Auth0
  dashboard's full allowed-origin, callback and logout lists were not inspected.
- Isolated role tests passed: `verify-customer-service.ts` passed all 20 groups
  and `verify-team-sales.ts` passed all 4 groups. Their MFA cases use synthetic
  token claims; they confirm that SMS-only claims do not satisfy the privileged
  MFA gate, but do not establish Auth0's real MFA enrollment or enforcement.
- `verify-razorpay-test-flow.ts` passed all 4 groups and created one real unpaid
  Razorpay Test Mode order. Capture lookup and a valid signed webhook were
  simulated inside the isolated test. No payment was captured and no webhook
  was delivered by Razorpay, so the paid customer journey remains unverified.
- `verify-guided-ui.ts` passed its isolated component checks, including checkout,
  test-payment handoff, sign-in return choices, and certificate recovery. The
  API and web TypeScript checks passed. Mobile screenshots at 402 × 874 showed
  the public homepage and sign-in entry. The browser remained signed out; no
  authenticated customer or staff page was exercised.
- Role-permission behavior has isolated API evidence, but interactive
  accessibility acceptance (keyboard, screen reader and WCAG audit) and
  physical-device/field acceptance were not performed.
- No live payment was enabled or attempted. Do not represent these results as
  paid, signed-in, accessibility, field or launch acceptance.

## External dependencies — distinct from unfinished software

- Actual farm authority, current qualified inspections, real tree/farm photos
  and approved scheme agreements. Catalogue publication cannot substitute.
- Actual Auth0 MFA enrollment/enforcement for privileged approvals and roles.
  Primary mobile OTP alone is not a second factor.
- Razorpay is configured in **Test Mode**, including a webhook signing secret.
  Actual provider webhook delivery and paid sandbox completion are unverified.
  Live activation/publication are separate owner-approved actions.
- Approved legal/tax/privacy/care/food-handling/visit policies, professional
  reviews, weighing/delivery/settlement SOPs, qualified staff and support owners.
- Authorized external notification/logistics/payout providers and templates.

No production database was migrated by app startup. No real farm proof, expert
approval, live charge, customer payout or external notification was fabricated.
