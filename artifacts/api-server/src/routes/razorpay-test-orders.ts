import { Router, type IRouter } from "express";
import {
  CreateRazorpayTestOrderBody, CreateRazorpayTestOrderResponse, GetRazorpayTestOrderParams, GetRazorpayTestOrderResponse,
  StartRazorpayTestPaymentParams, StartRazorpayTestPaymentResponse, VerifyRazorpayTestPaymentParams, VerifyRazorpayTestPaymentBody, VerifyRazorpayTestPaymentResponse,
} from "@workspace/api-zod";
import { actor, identify, PlatformError } from "../lib/platform/access";
import { paymentAvailability, verifyCheckoutSignature } from "../lib/platform/razorpay";
import { createTestOrder, ownTestOrder, testOrderDTO, startTestPayment, checkTestPayment, requireTestMode } from "../lib/platform/razorpay-test-orders";
import { attachCertificateRoutes } from "../lib/platform/certificates/certificate-routes";

const router: IRouter = Router();
router.use("/v1/payment-tests", identify, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.post("/v1/payment-tests", async (req, res) => {
  const input = CreateRazorpayTestOrderBody.parse(req.body);
  res.status(201).json(CreateRazorpayTestOrderResponse.parse(testOrderDTO(await createTestOrder(actor(req).id, req.patSession!.mobileIdentity!.phone, input))));
});
router.get("/v1/payment-tests/:orderId", async (req, res) => {
  const { orderId } = GetRazorpayTestOrderParams.parse(req.params);
  let row = await ownTestOrder(orderId, actor(req).id);
  if (row.providerOrderId && row.state !== "active" && paymentAvailability().mode === "test") {
    try { row = await checkTestPayment(row); } catch { req.log.warn({ event: "test-payment-status-delayed", orderId }, "Test payment status refresh deferred"); }
  }
  res.json(GetRazorpayTestOrderResponse.parse(testOrderDTO(row)));
});
router.post("/v1/payment-tests/:orderId/payment", async (req, res) => {
  const { orderId } = StartRazorpayTestPaymentParams.parse(req.params);
  res.json(StartRazorpayTestPaymentResponse.parse(await startTestPayment(orderId, actor(req).id)));
});
router.post("/v1/payment-tests/:orderId/verify", async (req, res) => {
  requireTestMode();
  const { orderId } = VerifyRazorpayTestPaymentParams.parse(req.params);
  const proof = VerifyRazorpayTestPaymentBody.parse(req.body);
  const row = await ownTestOrder(orderId, actor(req).id);
  if (!row.providerOrderId || row.providerOrderId !== proof.providerOrderId ||
    !verifyCheckoutSignature(row.providerOrderId, proof.paymentId, proof.signature)) throw new PlatformError(400, "Test payment signature verification failed.");
  res.json(VerifyRazorpayTestPaymentResponse.parse(testOrderDTO(await checkTestPayment(row, proof.paymentId))));
});
attachCertificateRoutes(router, true);
export default router;
