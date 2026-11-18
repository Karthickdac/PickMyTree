import type { IRouter } from "express";
import rateLimit from "express-rate-limit";
import { GetAdoptionCertificateParams, GetAdoptionCertificateResponse } from "@workspace/api-zod";
import { actor } from "../access";
import { readCertificate } from "./certificate-data";
import { certificatePdf, certificatePreview } from "./certificate-files";

const renderLimit = rateLimit({
  windowMs: 60_000, limit: 12, standardHeaders: "draft-8", legacyHeaders: false,
  keyGenerator: req => actor(req).id,
  message: { error: "Please wait a minute before generating another certificate." },
});

// Attach only after each order router's existing identify middleware.
export function attachCertificateRoutes(router: IRouter, testTable: boolean) {
  const base = `/v1/${testTable ? "payment-tests" : "adoption-orders"}/:orderId`;
  router.get(`${base}/certificate`, async (req, res) => {
    const { orderId } = GetAdoptionCertificateParams.parse(req.params);
    const data = await readCertificate(orderId, actor(req).id, testTable);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetAdoptionCertificateResponse.parse(data));
  });
  router.get(`${base}/certificate/preview.svg`, renderLimit, async (req, res) => {
    const { orderId } = GetAdoptionCertificateParams.parse(req.params);
    const data = await readCertificate(orderId, actor(req).id, testTable);
    const svg = certificatePreview(data);
    res.set({
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    });
    res.send(svg);
  });
  router.get(`${base}/certificate.pdf`, renderLimit, async (req, res) => {
    const { orderId } = GetAdoptionCertificateParams.parse(req.params);
    const data = await readCertificate(orderId, actor(req).id, testTable);
    const pdf = await certificatePdf(data);
    res.set({
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="Pick-My-Tree-${data.id}.pdf"`,
      "X-Content-Type-Options": "nosniff",
    });
    res.send(Buffer.from(pdf));
  });
}
