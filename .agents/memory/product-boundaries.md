---
name: Product boundaries
description: Pick My Tree branding, scope, sample inventory and sign-in requirements.
---

Build everything in the supplied PICK A TREE specification, not only the MVP. Unavailable providers and business approvals must remain explicit blockers, never silently omitted.

**Why:** The user asked for every feature without anything missed.

**How to apply:** Track the full coverage plan and report partial delivery honestly.

The commercial model is tree adoption with harvest entitlements, not direct investment. One scheme gives a fixed quantity of yield; another gives the tree's full yield. The full yield can be delivered or sold, with the sale money sent to the customer. The owner will configure these as normal schemes, and checkout must support both.

**Why:** The user initially used investment/ROI terminology, then clarified: "This is not direct investment, this part of tree adoption, one scheme will give fixed size of yield and another one give full yield of that tree, either deliver the full yield or will sell the yield and send that money to customer". They also said they will configure the schemes manually and asked to remove the blanket "no investment" content. The harvest-entitlement clarification supersedes the earlier standalone-investment interpretation.

**How to apply:** Use normal scheme configuration for fixed-quantity and full-harvest entitlements, with delivery or sale-proceeds settlement as applicable. Do not invent a separate investment-plan type or ROI calculator, and do not restore blanket "not an investment"/"no returns" copy. Distinguish the initial purchase payment from later payments of harvest-sale proceeds. Keep scheme-specific terms, deductions, risks and legal-review notices. Describe the actual model, including the cash-settlement option, when confirming payment-provider eligibility; do not infer its legal classification from the label.

Checkout should be very smooth and easy to pay, using plan comparisons with features and a guided Next → Next → Pay flow.

**Why:** The user asked: "Check-out purchase should be very smooth and easy to pay. It should drive the user to pay without any second thoughts". They later rejected the long tree-details purchase page and specified "next,next,pay like ui" and "show all the plan like software subsription with features".

**How to apply:** Compare all published plans with their actual features and matching trees, then guide the customer through one step at a time. Minimize required fields and repeated sign-in, show the scheme and full payable amount before payment, support the connected provider's available payment methods, and preserve progress on back navigation, sign-in and failed payments. Confirm purchases only after server-side payment verification; keep scheme terms and risks visible.

The user wants Razorpay as the payment gateway, not Shopify.

**Why:** The user said: "No need of Shopify. Just integrate razor pay payment gateway".

**How to apply:** Do not add Shopify or substitute another gateway without the user's approval. Do not treat the physical harvest as permission to disregard this explicit provider choice.

Use the direct Razorpay Orders API and Standard Checkout path rather than treating the Agent-only Razorpay connector as the application's payment API.

**Why:** Official Replit documentation confirmed that applications can use third-party SDKs directly with credentials in Secrets, even without a native runtime connector. Earlier guidance incorrectly treated the guided connection flow's limitation as a reason to replace Razorpay.

**How to apply:** Keep connector availability separate from runtime SDK capability. Request Razorpay application credentials through the secure Secrets flow, verify payments server-side against stored orders and captured status, and validate the flow without real charges before live activation. Do not repeat the declined Shopify or Stripe connection offers.

The brand is **Pick My Tree**, renamed from PICK A TREE.

**Why:** The user explicitly renamed the brand.

**How to apply:** Use Pick My Tree for visible branding and copy; retain the original specification's requirements.

The user wants usable farm administration with persistent photo uploads, no prelaunch messaging, and no customer-facing development labels. Keep one editable farm, a few trees and a few editable schemes.

**Why:** After initially asking for test inventory, the user superseded that presentation: "Remove sample text and sample items. Now the system should be ready with production data. Keep one farm, few trees, few schemes. I can edit and update that later. But nowhere I should see the test or sample those kind of words".

**How to apply:** Use ordinary catalogue names and concise, accurate availability notices instead of sample/test/demo labels. The user reiterated that customers must not see “waiting for approval” wording either; keep internal readiness and approval diagnostics in staff tools, with useful enquiry options on unavailable listings. Removing development wording must not fabricate inspections, farm authority, legal approval, real-tree photo evidence or payment readiness.

The login page must not have lengthy content.

**Why:** The user explicitly asked for a short login page.

**How to apply:** Keep the login surface focused on mobile-number/OTP access rather than explanatory steps and cards.

Sign-in should be very simple: mobile number and OTP.

**Why:** The user explicitly requested this instead of the initially provisioned email-based sign-in.

**How to apply:** Use a managed identity provider that actually supports phone OTP and real SMS delivery; do not substitute email/password or a demo OTP. Replit-managed Clerk does not support SMS sign-in, as confirmed in official documentation during setup.

Use Twilio as the SMS delivery provider behind Auth0.

**Why:** The user selected “Set up Twilio (recommended)” when choosing how to enable mobile OTP delivery.

**How to apply:** Prefer Auth0's native Twilio phone-provider configuration while keeping the existing mobile-OTP identity flow. A provider selection is not proof that an account, sender or working delivery has been configured.

The Auth0 connection form observed here accepts only an unqualified, hyphenated tenant name. A regional `.us.auth0.com` tenant resolved successfully through its discovery endpoint, but adding `.us` to the form's subdomain field failed validation; omitting it reached an unrecognized tenant.

**Why:** Repeated connection attempts cannot fix a regional-domain mismatch in the form.

**How to apply:** Do not ask the user to repeat those two failed inputs. Use direct Auth0 application configuration with the verified issuer, or a connector only after regional support is established.

Scheme publication is separate from permission to buy an adoption.

**Why:** The user asked to publish the configured schemes without supplying additional farm photos. Showing the configured prices and benefits must not falsely assert an inspection, completed legal review or payment eligibility.

**How to apply:** Permit published catalogue listings on their explicitly assigned, species/variety-compatible trees. Keep genuine farm/tree verification, immutable approved agreement terms and captured-payment checks separate. Do not label a published listing as an approved adoption contract.

Explicit Test Mode notices are permitted for Razorpay test checkout; the earlier ban on development wording still applies to ordinary farm, tree and scheme names.

**Why:** The user subsequently requested: "make the razor pay test and keep the flow properly". A test checkout must not misrepresent a payment as real or imply that an adoption was granted.

**How to apply:** Keep testing clearly distinguished from real purchases and keep live adoption requirements intact. Do not interpret the request as permission to activate live charging or invent commercial approvals.

Provide a premium and elegant Tree Adoption Certificate after successful payment.

**Why:** The user asked: "once payment success, we need to provide the premium and elegant Tree Adoption Certificate".

**How to apply:** Make the certificate available from the verified payment confirmation and on later visits. Keep test certificates clearly distinguished from actual adoptions.

Bulk wedding return gifts provide scheme-based yield entitlements or membership in a shared-tree group, not a separate tree for every recipient.

**Why:** The user clarified: "for the bulk wedding return gifts ,we wont be able to allocate a individual tree,instead we'll allocate the yields to customer as per the plan or will group the users for particular tree". This supersedes the earlier preassigned-individual-tree choice.

**How to apply:** Let staff configure yield-pool or shared-tree gifting against the scheme's benefits. Each certificate needs its own single-use redemption QR, but claiming it must not falsely create an exclusive tree adoption.

Gift campaigns cover individual, wedding, corporate and other occasions; do not make the gifting model wedding-only.

**Why:** The user clarified: "not only wedding gifts, corporate gifts,individual gifts etc".

**How to apply:** Support quantity one through bulk batches where the scheme allows. Let the purchaser customise the occasion and message while keeping all recipient entitlements tied to the configured scheme.

Pick My Tree belongs to Kavora Agro Ventures Private Limited.

**Why:** The user stated this business affiliation.

**How to apply:** Use the company name when identifying Pick My Tree's stated owner. Do not infer additional legal or payment roles from this statement alone.

Sales teams use a commission pool per Team Head, with agent shares configured by that Team Head. Commission uses the full collected booking amount; customers confirm and pay agent-created bookings themselves. Withdrawals are requested and paid manually under Super Admin-configured minimum amount and waiting-day rules.

**Why:** The user specified this team hierarchy and chose the full collected amount, customer-confirmed checkout, and manual withdrawals.

**How to apply:** Keep team rates and booking-time agent splits attributable and auditable. Do not introduce automated payouts or let agents accept customer terms or pay as the customer without explicit approval.

For Pick My Tree branding, use the supplied horizontal logo image as-is and enlarge it responsively; do not add a separate tagline line because the tagline is already part of the image.

**Why:** The user explicitly asked to use the supplied image and clarified that they want the logo larger, not an additional tagline.

**How to apply:** Keep the shared logo component image-only. Adjust its responsive image size while preserving the embedded tagline.

When an Agent is promoted to Team Head, keep both memberships and preserve the Agent's existing history.

**Why:** The user explicitly chose to keep both memberships during promotion.

**How to apply:** Scope Team Head controls to the new team. Keep Agent bookings, commissions and withdrawal history tied to the original team.

Office cash bookings may use either signed-paper consent or customer OTP consent. First-time walk-ins may book at the counter and claim their account later by OTP. Team Heads choose the Agent credited for each booking; Agents and Team Heads may create online-only bookings for customers.

**Why:** The user selected both consent methods, deferred account claiming for walk-ins, and Agent selection per Team Head booking.

**How to apply:** Keep cash collection and customer consent as separate, auditable steps where OTP is used. Do not enable cash collection for Agent or Team Head booking links.
