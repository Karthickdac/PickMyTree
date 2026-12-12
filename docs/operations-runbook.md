# Pick My Tree — current operating notes

This document describes implemented controls, not production launch acceptance.
The full remaining-work register is `docs/implementation-status.md`.

## Access and navigation

- Customers sign in with mobile OTP and use `/portal`.
- Farms/photos: `/manage/farms`. Schemes: `/manage/schemes`.
- Actual authority/inspection/agreement reviews: `/manage/adoption-readiness`.
- Support staff: `/workspace/support`; customers: `/portal/support`.
- Private notifications: `/portal/notifications`.
- Own activated Tree Passport: open an adoption from My Trees, then Open Tree
  Passport. Reservations and payment-review records cannot open a Passport.
- User roles and scope: `/manage/access`. Users must complete verified mobile
  sign-in before they can receive a grant. The screen never provisions passwords.
- Operational metrics and aggregate CSV: `/manage/reports`.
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
reference, inspect provider records and follow an approved remedy. Changing a
support status never performs a refund. A refund-execution ledger is not yet
implemented; do not mark a case as refunded based on a note.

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
