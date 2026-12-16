# Pick My Tree — current operating notes

This document describes implemented controls, not production launch acceptance.
The full remaining-work register is `docs/implementation-status.md`.

## Access and navigation

- Customers sign in with mobile OTP and use `/portal`.
- Farms/photos: `/manage/farms`. Schemes: `/manage/schemes`.
- Administrators manage personal, wedding and corporate gift campaigns at
  `/manage/gifts`. Optional quantity tiers apply an administrator-set percentage
  discount at each threshold. The server recalculates the amount in integer
  paise and saves the chosen tier and unit price into the order snapshot.
- `/gift` displays the applicable price break and updated tax estimate as the
  purchaser changes quantity. The final amount is recalculated before payment.
- After a verified gift payment, the purchaser can add one recipient name per
  certificate number on the order page or import a CSV with `name` or
  `sequence,name` columns. The import accepts names only, not phone numbers or
  email addresses. Claimed certificate names cannot be changed; download the
  certificate batches again to print updated names.
- Actual authority/inspection/agreement reviews: `/manage/adoption-readiness`.
- Support staff: `/workspace/support`; customers: `/portal/support`.
- Private notifications: `/portal/notifications`.
- Own activated Tree Passport: open an adoption from My Trees, then Open Tree
  Passport. Reservations and payment-review records cannot open a Passport.
- User roles and scope: `/manage/access`. Users must complete verified mobile
  sign-in before they can receive a grant. The screen never provisions passwords.
- Sales role changes use `/manage/sales` and require a Super Admin’s recent MFA.
  A Super Admin can add an existing signed-in user as an Agent, then promote an
  active Agent to Team Head. The one-time initial team setup may select a
  non-admin signed-in user only when no sales team exists; later Team Head
  promotions require an active Agent. Promotion creates a new team and keeps
  the person’s prior Agent membership, booking history and commission ledger.
  Team Heads can invite new Agents to their own team but cannot promote existing
  accounts. A dual-role user sees Team Head controls only for their own team and
  can select the Agent team separately for personal commissions, withdrawals
  and booking history. Never combine balances across those teams.
- Operational metrics and aggregate CSV: `/manage/reports`.
- Office counter bookings: `/manage/office-bookings` (Super Admin,
  Administrator or Office Staff; recent MFA required). Choose the listed tree,
  its current approved offer and fulfilment, then enter the customer's
  international-format phone number. Cash bookings can use either:
  - **Signed paper:** record the signed-form reference and unique cash receipt
    reference. The adoption activates immediately; the customer can claim it by
    OTP later, and staff can print its certificate.
  - **Customer OTP:** copy/share the consent link. The customer signs in with
    that phone, reviews and accepts the agreement, then the booking appears as
    **Cash due**. Staff records the receipt to activate the adoption and enable
    certificate printing.
  Online bookings create a customer OTP checkout link; the customer completes
  Razorpay payment. The app does not send links through SMS or WhatsApp. Office
  booking and cash recording are available only when owner-enabled live
  collection is on. Cash refunds are not processed in the app.
- Agent and Team Head booking links are under `/manage/sales` and are online-only.
  Team Heads select the Agent credited for each booking; existing commission
  rules apply.
- In `/workspace/trees`, open an approved tree to generate its permanent QR label.
  Generation requires recent MFA and farm scope and writes an audit event. The
  QR opens only the public tree page; it contains no restricted coordinates.
  Preview-generated labels may contain a development URL. Print physical labels
  only from the deployed public website. Assigned workers can scan or paste the
  public label URL from an in-progress task; the server checks the assigned tree
  and task version and audits matches and mismatches.
- Farm managers can draft stable zone codes and boundary/access notes in
  `/workspace/zones`; codes are unique within a farm, and an administrator must
  approve a zone before it can be assigned to a newly listed tree. The tree form
  offers only approved zones belonging to that farm; the server checks the same
  relationship and stores the approved zone name. These notes are not surveyed
  boundary geometry or proof of legal farm authority.
- In `/manage/farms`, upload the executed authority agreement as a private PDF.
  Upload requires recent MFA, accepts PDFs up to 20 MB and 300 pages, and ties
  evidence to the exact farm revision. A different MFA-verified administrator
  must review and approve it before the farm can pass adoption readiness. Farm
  edits invalidate that approval. Authorized farm staff can download the source;
  it is never served publicly. Upload and review are workflow controls, not legal
  advice or independent proof of authority.
- Farm staff create field observations in `/workspace/updates`. Attach one to
  eight JPEG, PNG or WebP photos to the exact draft version before submission.
  The API validates the image, removes metadata, converts it to private WebP
  storage and records a SHA-256 fingerprint. Editing the observation makes
  earlier photos ineligible for that draft; attach new photos after editing.
  An independent, MFA-verified reviewer must approve the observation before
  its photos appear in the adopting customer’s Passport. Only the owner of the
  active adoption for that tree can retrieve those customer-facing images.
  Review is a software control; it does not prove the image depicts a real
  inspection or replace physical QR and field acceptance.
- In `/workspace/assessments`, choose the farm, tree and an agronomist from the
  farm-scoped roster. The assigned agronomist can use “Show only assessments
  assigned to me” for their queue. Attach one to eight JPEG, PNG or WebP photos
  before submission. The server sanitizes each image, removes metadata, stores
  it privately, fingerprints it, and binds it to the exact assessment version.
  Assessment submission and approval both require a current photo; a different
  authorized reviewer must approve the assessment. A care recommendation also
  requires current approved assessment photos and the current independently
  reviewed product safety document. On or after the follow-up date, the
  assigned agronomist receives one deduplicated in-app reminder for that
  assessment version. The reminder is not sent by SMS, email or WhatsApp.
- The private Passport includes measured harvest allocations tied to the
  customer's activated adoption. Gift recipients see their own measured yield
  after claiming the QR. At `/workspace/harvest`, staff can pack full or partial
  portions without exceeding the measured allocation, mark packages ready,
  dispatch delivery with carrier/tracking details, record pickup or delivery
  proof references, raise/resolve exceptions, or cancel packages that have not
  left the farm. Staff can attach up to eight private JPEG, PNG or WebP proof
  photos per package and label each photo by operational stage. The server
  re-encodes photos, removes embedded location metadata, checks the stored
  SHA-256 on retrieval and limits access to authorized staff for that farm.
  Each status change and upload is audited. Customers can confirm receipt from
  `/portal/harvest` or `/portal/gifts`. These are operational records only:
  operator-entered references and photos are not independent carrier
  confirmation; no package state proves carrier acceptance, food-handling
  compliance, delivery or sale settlement.
- The Passport timeline includes only approved observations linked to the tree,
  captured on or after that customer's activation and approved for the exact
  current version. It records the review timestamp separately from the field
  capture date.
- Customers manage up to ten saved delivery addresses at `/portal/profile`.
  Exactly one saved address can be the default; checkout pre-fills from it and
  lets the customer choose another saved address or edit the delivery text.
  The verified sign-in number remains read-only in profile editing.
- The profile page downloads a rate-limited, private JSON export of the signed-in
  customer's profile, adoption/gift orders, owned records, customer-visible
  support messages, notifications and consent history. It excludes internal
  support notes, gift-recipient contact details and private certificate tokens.

Staff writes and report exports require real recent Auth0 MFA, not merely
another primary SMS login. `/api/auth/step-up` initiates the second-factor
challenge. Auth0 tenant enrollment/enforcement must actually support it.
Grant changes also require a global Super Admin, a written reason and a
different target user. The configured owner's bootstrap grant is protected.
At `/manage/access`, a Super Admin with recent MFA can manually review each
active grant, record why it should remain, or revoke it immediately. Both
decisions enter the permission audit. No recurring review interval is configured;
set the organization’s review schedule and emergency break-glass policy before
relying on this as a complete access-governance program.

## Harvest lot ledger

Staff use `/workspace/harvest`. Farm-scoped harvest operators and farm managers
can record lots; farm managers, agronomists and administrators can review.
Recording, correction, submission and review all require recent MFA. A reviewer
must be a different person from both the person who recorded the current
revision and the person who submitted it.

Record gross, retained and rejected weights in kilograms in the form; the API
stores exact integer grams and requires gross = retained + rejected. Grade
weights must equal retained weight; loss weights must equal rejected weight.
Choose a calibrated scale or a standard container and enter its method
reference. Calibrated scales also require their calibration reference. The
scale ticket/source field stores a reference, not a photo. Separately attach at
least one actual JPEG, PNG or WebP photo (up to 10 MB each, at most eight per
revision) before submitting. The server validates the image bytes, removes
metadata, converts the image to WebP, stores it privately and records a SHA-256
fingerprint. Temporary uploads expire after 30 minutes and the API cleanup job
removes abandoned originals. Only authorized staff for that farm can view the
private photo; independent reviewers inspect the submitted revision and its
photos. A photo and a fingerprint still do not prove the physical weight.

Lots move from draft to submitted, then to verified or rejected. A verified or
rejected lot can only be changed through a reasoned correction, which creates a
new revision and sends it through independent review again. The summary uses
only each lot's current verified revision; rejected, submitted and superseded
measurements are excluded. These totals are operational farm records only:
they are not proof of a physical harvest. Never enter invented field weights.

When a verified harvest is available, a farm-scoped MFA reviewer who did not
record, submit or verify that revision can run **Allocate verified harvest**
once. The system uses paid live adoption orders active at the recorded India-local
harvest time when supplied. Without a time, orders must cover the full recorded
date; a same-day start or end blocks allocation. The system preserves the exact
approved scheme version and gram-rounding rule, and caps fixed-quantity plans
across lots. Test-mode orders never receive allocations. The run is immutable; a
later source correction requires an approved remedy first. Gift-pool and
sale-settlement trees are blocked until their recipient-level or realized-sale/
payout workflows are ready. A saved allocation is an entitlement quantity only;
it does not mean the crop was packed, dispatched, received or sold.

## Product and stock batches

Create product records in `/workspace/products` with accurate manufacturer,
composition, approved-use text, explicit approved-use codes, pack/unit, storage
and safety-document reference. Attach at least one PDF to the exact draft version
before submitting. The API checks that the source is a readable, unencrypted PDF
of at most 20 MB and 300 pages, preserves the original bytes, and records a
SHA-256 fingerprint. A different administrator or agronomist must download and
review the source before the product can be approved. The file remains staff-only;
this workflow does not establish product authorization, label authenticity or
suitability. Editing the product requires a new safety-document upload for the
new version. A code such as `SOIL-CARE` is an identifier, not a safety claim or
permission to prescribe. Do not enter a product or use code without its real
approval source.

At `/workspace/batches`, a farm-scoped manager can receive a supplier batch
using its supplier number, source reference, date, expiry, unit and integer
quantity. Every receipt starts quarantined. A different authorized manager
must review and release it; an expired batch cannot be released. Stock increases
must be recorded as a new receipt. A reasoned negative adjustment records a
verified stock loss, and a recall blocks further applications. These actions
append movements; they do not rewrite the receipt history.

An application is available only for released, unexpired stock and an
in-progress farm task explicitly linked to a currently approved expert
recommendation. Product, farm, tree, approved-use code and unit must all match,
and cumulative applications cannot exceed the recommendation's exact quantity
or batch balance. A farm worker may apply only on their assigned task.
Idempotency keys prevent a retry from deducting stock twice. The batch ledger
requires a private sanitized supplier-batch photo before a different manager can
release quarantined stock. The reviewer can inspect the photo, and the system
records its SHA-256 fingerprint; this does not establish the supplier, invoice
contents, product safety, product approval or batch quality. Product safety
source PDFs have a separate private upload/review flow; application evidence is
   still a reference only and is not uploaded here. Optional customer-funded care
   uses a separate Nourish checkout and does not use this stock ledger. Temporary
   batch-photo uploads expire after 30 minutes and the cleanup job removes abandoned
   originals.

## Agronomy review

Record the observed date, symptoms and qualification reference in
`/workspace/assessments`. An assessment becomes approved only after a different
MFA-verified agronomist reviews it. A care recommendation must reference that
current assessment for the same tree, an independently approved product with a
current private safety PDF, and an exact approved-use code from the product
record. The recommending agronomist must review and approve the dose, quantity,
unit, method, timing and safety restrictions. A paid recommendation also needs
an offer expiry date and customer-facing service terms. It appears only to the
owner of an active adoption for that tree. Customers can view or decline it, or
accept a versioned consent and pay through a separate checkout. The checkout
shows the independent fee and the selected no-cancellation/no-refund policy;
it never adds care to the adoption amount. A captured live payment creates an
unassigned farm task; only an assigned worker and independent reviewer can
complete the application through the normal task evidence flow. Test payments
never schedule a real task. The API has no customer cancellation or refund
action for care orders. Legal review of those terms, real professional
credential acceptance and actual field service acceptance remain required.

Field tasks should be assigned from the farm, tree and authorized-worker lists.
The server requires a farm-worker role grant for that exact farm, and task access
changes immediately on reassignment. Workers can accept and progress assigned
work but cannot rewrite supervisor instructions. Workers upload field photos
through the task panel; the server validates image bytes, removes metadata and
serves the sanitized photo only to assigned workers and scoped farm reviewers.
Workers submit the photos with a reason. A different MFA-verified farm reviewer
must approve or return the submission before completion. Do not manually add
evidence references or mark a task complete through a draft editor. During a
task session, the worker's note is saved in browser storage by user and task for
up to seven days. Offline photos are converted to metadata-free WebP before
entering user/task-scoped IndexedDB storage. A task keeps at most eight photos
and 24 MB for up to seven days. The worker must refresh the task and explicitly
sync while online; the server rechecks task access. If the task version changed, review its current
details and explicitly rebase the saved note/photos before syncing. Upload
success removes each local photo. A task status request may be saved locally,
but workers must refresh the task and explicitly confirm it online before the
server changes its status. Evidence submissions remain online-only; do not tell
workers that a task is complete until server review approves it. Avoid customer contact or other sensitive details in local
notes. Temporary uploads expire after 30 minutes. The API cleanup job runs every
five minutes, retries failed temporary-object deletions, and records an audit
event when an upload expires. Sanitized photos kept with submitted task history
do not yet have an archival/retention policy.
Assigned workers can scan the public tree label from an in-progress task using
the device camera; if the browser lacks QR detection, paste the label URL. The
server checks the assigned tree and task version, then audits both matches and
mismatches. The first task-list page is saved for seven days in a user-scoped
browser cache so it survives reloads. The cache omits customer fields, location,
evidence references and completion notes. Sign-out clears it. Offline status
changes and photos remain local drafts until the worker refreshes online and
explicitly syncs; the server still checks the task assignment, status and
revision. Mobile-device acceptance remains open.

## Listings, verification and purchases

Published schemes expose prices/benefits on explicitly assigned compatible
trees. They are not approved adoption contracts. Farm/tree edits invalidate
source-version approval; expired authority/inspection also removes eligibility.
Do not remove these checks to make a purchase button appear.

Purchase requires real current inventory approvals, complete approved terms,
capacity and a configured enabled payment environment. Amounts and agreements
are derived server-side. A browser success callback is not payment confirmation.

The current configured gateway environment is Test Mode. A signing secret being
present does not prove that Razorpay delivered an event. Confirm real dashboard
delivery separately. Never switch to live mode or enable real collection merely
to eliminate a warning; obtain explicit owner approval and complete the actual
commercial/provider readiness work.

For payment review: ask the customer not to pay again, retain the order/provider
reference, inspect provider records and follow an approved remedy. Customers can
submit a refund request for a captured live adoption from its order page. A
separate Finance or administrator reviewer with recent MFA must check the saved
agreement and record a decision reason. An approved request still needs a
separate, confirmed provider submission. Signed provider events reconcile the
result; uncertain submissions are blocked from automatic retry until a separate
MFA reviewer checks Razorpay and records the provider result with a reason.
Changing a support status never performs a refund.

The refund workflow is software-tested with a stubbed provider only. No actual
paid refund, provider dashboard operation or live webhook has been accepted.
The current environment is Test Mode, so do not describe refunds as operational
for customers or enable live collection without the required owner approval.

After a verified adoption activates, its owner can download the saved accepted
agreement and payment record from the confirmation page. The endpoint checks
ownership and does not cache the PDF. Test-mode copies are labeled as non-live;
the PDF is not a statutory tax invoice.

## Support targets

Persisted operational target defaults:

| Priority | First response | Resolution |
|---|---:|---:|
| Normal | 24 hours | 72 hours |
| High | 4 hours | 24 hours |
| Urgent | 1 hour | 8 hours |

These defaults are not approved commercial service promises or emergency
response arrangements. Business-hours/holiday configuration is unfinished.
Public staff replies set first-response time; internal notes do not.
Resolving requires a written shared resolution. Customers can rate and reopen
resolved or closed cases. Reopening resets current targets and satisfaction,
while the audit trail retains the prior changes.

Every minute, the running API finds overdue unresolved cases and escalates them.
Rows are locked and notifications are deduplicated. If the process is down,
the database keeps state and elapsed targets are handled on a later interval.
This is not an external notification queue; no SMS/email send is implied.

Support messages accept one JPEG, PNG or WebP image up to 8 MB. The API checks
the uploaded bytes, strips source metadata by re-encoding to WebP, and serves the
private image only to the case participant and the message's audience. Pending
or unattached uploads expire after 30 minutes. Attached images remain with the
case; retention and deletion periods still require an approved privacy policy.
Do not use support attachments for payment-card data, one-time codes or other
credentials.

## Reports

Date filters use India calendar days and the source record's creation date.
Current-state counts can change after the selected period. Payment metrics
always separate live and non-live records. Captured gross collections include
payments requiring adoption review and are not revenue, provider settlement or
profit. Unknown averages are unavailable, not zero.

CSV exports contain only authorized aggregate metrics with definitions, not
customer contacts. Exports require fresh MFA and an auditable reason.
Unsupported source workflows do not produce invented KPIs.

## Development verification and recovery

Managed workflows:

- `artifacts/api-server: API Server`
- `artifacts/pick-a-tree: web`

Restart once after a coherent batch, then inspect startup/browser logs. API
changes need a rebuild/restart; a fresh frontend can otherwise call an older
running API and receive route-not-found errors.

Run shared API codegen after contract changes and the leaf TypeScript checks.
The customer-service verification script creates isolated temporary fixtures,
uses an isolated loopback server and removes its disposable schema. It does not
send SMS, email, charge a card or change the actual public catalogue.

Apply new schema in development through the existing Drizzle workflow. Do not
add startup/deploy-build DDL. For Replit-managed production databases, use the
supported Publish schema-diff flow, with explicit publication approval.

For recovery, use supported platform checkpoint/production recovery controls;
do not add a dump cron, backup tables or a second backup schema to this app.
Recovery rehearsal, incident ownership, retention and deployment handover still
need the acceptance recorded in the full requirement register.
