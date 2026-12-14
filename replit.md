# Pick My Tree

Tree adoption with configurable fixed-quantity or full-tree harvest schemes.
Customers may receive harvest or, where the approved plan permits, actual
realised sale proceeds. No guaranteed yield or return is invented.

## Run & Operate

- Use the managed `artifacts/api-server: API Server` and `artifacts/pick-a-tree: web`
  workflows. API changes need a rebuild/restart; do not create duplicate servers.
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/pick-a-tree` — responsive public, customer and staff web app.
- `artifacts/api-server` — Express API and private-schema verification scripts.
- `lib/api-spec/openapi.yaml` — contract source; regenerate clients after changes.
- `lib/db/src/schema` — Drizzle schemas. Apply schema in development only;
  never add production migrations to app startup.
- `docs/implementation-status.md` — full requirements coverage and honest gaps.
- `docs/operations-runbook.md` — operating controls and current limitations.

## Architecture decisions

- Auth0 mobile OTP is the actual identity provider. Do not substitute Clerk or
  email/password because unused packages or old credentials exist.
- Primary SMS OTP is not privileged MFA. Reviews, staff writes, role changes
  and report exports must retain real recent second-factor checks.
- Published scheme listings and approved adoption contracts are separate.
  Never remove actual inspection/authority/term approval to display a price.
- Use direct Razorpay Orders/Standard Checkout. No Shopify/Stripe substitution.
  Mode must stay explicit; do not activate live collection without approval.
- Workflow documents are not financial, stock or verified harvest ledgers.
  Draft editors do not complete the corresponding domain requirements.

## Product

Public catalogue, editable farm/tree photos, published schemes, controlled
adoption approvals, transactional checkout, own agreements/Passport, support
conversations, localized in-app notifications, staff access and scoped reports.
The full platform remains in progress; see the coverage register before claiming
that a module or the platform is complete.

## User preferences

Use **Pick My Tree**, concise mobile/OTP login, compact tree photos and clear
navigation. Keep editable starting catalogue data with ordinary names and no
public development labels. This never permits fabricated farm proof or hiding
the non-live nature of a payment.
Use DM Sans for English body copy, Plus Jakarta Sans for headings, and Noto Sans
Tamil for Tamil text. Keep monospaced styling for codes, not promotional labels.

## Gotchas

- Keep Auth0's actual regional issuer intact; an unqualified tenant can reach
  an unknown host. Do not print credentials or verified personal phone numbers.
- Set `AUTH0_BASE_URL` separately in production to the exact published HTTPS
  origin. Allow `<origin>/api/auth/callback` and the logout URL in Auth0; matching
  client ID and secret values alone do not enable production OTP login.
- Order approval events by monotonic review sequence, not transaction-start
  timestamps. Reservations and approvals share transactional serialization.
- App Storage SDK major upgrades require a real sidecar PUT check, not only
  successful provisioning or TypeScript compilation.
- Signed-in browser acceptance and real paid gateway/webhook delivery remain
  separate from synthetic private-schema API verification.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
