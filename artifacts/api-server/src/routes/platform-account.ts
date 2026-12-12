import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, platformUsers, workflowRecords, auditEvents, consentEvents, adoptionOrders, customerNotifications } from "@workspace/db";
import { GetMeResponse, UpdateProfileBody, UpdateProfileResponse, GetCustomerDashboardResponse, GetPhoneAuthConfigResponse } from "@workspace/api-zod";
import { identify, actor } from "../lib/platform/access";
import { phoneAuthConfigured } from "../middlewares/auth0";
import { orderDTO } from "../lib/platform/adoption-orders";
import { PlatformError } from "../lib/platform/access";
import { notificationDTO } from "../lib/platform/notifications";
import { normalizeAddressBook } from "../lib/platform/profile-addresses";
const router: IRouter = Router();
router.get("/v1/auth/config", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetPhoneAuthConfigResponse.parse({ configured: phoneAuthConfigured, loginPath: "/api/auth/login", logoutPath: "/api/auth/logout" }));
});
router.use("/v1/me", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
function profileResponse(a: ReturnType<typeof actor>) {
  return { id: a.id, displayName: a.displayName, roles: [...new Set(a.grants.map(g => g.role))], profile: a.profile };
}
router.get("/v1/me", identify, (req, res) => {
  const a = actor(req);
  res.json(GetMeResponse.parse(profileResponse({ ...a, profile: { ...a.profile, phone: req.patSession!.mobileIdentity!.phone } })));
});
router.patch("/v1/me/profile", identify, async (req, res): Promise<void> => {
  const a = actor(req), input = UpdateProfileBody.parse(req.body);
  const verifiedPhone = req.patSession!.mobileIdentity!.phone;
  if (input.phone !== undefined && input.phone !== verifiedPhone) throw new PlatformError(400, "Your sign-in number is verified. Sign in with a new verified number to change identity; a profile edit cannot change it.");
  let profile: Record<string, unknown>;
  if (input.addresses !== undefined) {
    const addressBook = normalizeAddressBook(input.addresses);
    if (!addressBook.ok) throw new PlatformError(400, addressBook.error);
    const { addresses: _addresses, ...profileInput } = input;
    profile = { ...a.profile, ...profileInput, addresses: addressBook.addresses, address: addressBook.defaultAddress, phone: verifiedPhone };
  } else profile = { ...a.profile, ...input, phone: verifiedPhone };
  const name = input.displayName?.trim() || a.displayName;
  await db.transaction(async tx => {
    await tx.update(platformUsers).set({ displayName: name, profile, updatedAt: new Date() }).where(eq(platformUsers.id, a.id));
    for (const key of ["emailNotifications", "smsNotifications", "whatsappNotifications"] as const) {
      if (input[key] !== undefined && input[key] !== a.profile[key]) {
        await tx.insert(consentEvents).values({ userId: a.id, purpose: key, version: "notification-preferences-1", accepted: String(input[key]) });
      }
    }
    await tx.insert(auditEvents).values({ actorId: a.id, action: "profile-updated", module: "profile", recordId: a.id, reason: "Customer updated profile or channel preferences", before: null, after: { changedFields: Object.keys(input) } });
  });
  res.json(UpdateProfileResponse.parse(profileResponse({ ...a, displayName: name, profile })));
});
router.get("/v1/me/dashboard", identify, async (req, res): Promise<void> => {
  const a = actor(req);
  const records = await db.select().from(workflowRecords).where(eq(workflowRecords.customerId, a.id));
  const list = (module: string) => records.filter(r => r.module === module).map(r => ({ id: r.id, title: r.title, status: r.status, version: r.version, createdAt: r.createdAt.toISOString(), data: r.data }));
  const saved = await db.select().from(adoptionOrders).where(eq(adoptionOrders.customerId, a.id)).orderBy(desc(adoptionOrders.createdAt));
  const inbox = await db.select().from(customerNotifications).where(eq(customerNotifications.userId, a.id)).orderBy(desc(customerNotifications.createdAt)).limit(10);
  const orders = saved.map(o => { const d = orderDTO(o); return {
    id: o.id, title: `${d.schemeName} · ${d.treeName}`, status: d.status, version: d.schemeVersion,
    createdAt: d.createdAt, data: { treeId: o.treeId, treeCode: d.treeCode, schemeName: d.schemeName,
      totalPaise: d.totalPaise, fulfilment: d.fulfilment, paymentMode: o.mode === "test" ? "Non-live" : "Live",
      receipt: `/adoption-orders/${o.id}`, ...(d.status === "active" ? { passport: `/portal/trees/${o.id}` } : {}), endsAt: d.endsAt, message: d.message },
  }; });
  res.json(GetCustomerDashboardResponse.parse({ adoptions: orders.filter(o => o.status === "active"), harvests: [], orders,
    notifications: inbox.map(n => { const d = notificationDTO(n, a.profile.language); return { id: d.id, title: d.title, status: d.readAt ? "read" : "unread", version: 1, createdAt: d.createdAt, data: { body: d.body, href: d.href } }; }),
    tickets: list("tickets") }));
});
export default router;
