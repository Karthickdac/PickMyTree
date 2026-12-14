import app from "./app";
import { logger } from "./lib/logger";
import { reconcilePendingPayments } from "./lib/platform/adoption-orders";
import { reconcilePendingCarePayments } from "./routes/care-commerce";
import { escalateOverdueCases } from "./lib/platform/support";
import { cleanupExpiredTaskEvidenceUploads } from "./lib/platform/field-task-evidence-cleanup";
import { cleanupExpiredHarvestEvidenceUploads } from "./lib/platform/harvest-evidence-cleanup";
import { cleanupExpiredFulfilmentEvidenceUploads } from "./lib/platform/harvest-fulfilment-evidence-cleanup";
import { cleanupExpiredInventoryEvidenceUploads } from "./lib/platform/inventory-evidence-cleanup";
import { cleanupExpiredObservationEvidenceUploads } from "./lib/platform/observation-evidence-cleanup";
import { cleanupExpiredProductSafetyUploads } from "./lib/platform/product-safety-evidence-cleanup";
import { cleanupExpiredFarmAuthorityUploads } from "./lib/platform/farm-authority-evidence-cleanup";
import { cleanupExpiredSupportAttachmentUploads } from "./lib/platform/support-attachment-cleanup";
import { notifyDueAssessmentFollowups } from "./lib/platform/assessment-followups";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  const reconciliation = setInterval(() => {
    void reconcilePendingPayments().catch(() => logger.warn({ event: "payment-reconciliation-delayed" }, "Payment reconciliation will retry"));
    void reconcilePendingCarePayments().catch(() => logger.warn({ event: "care-payment-reconciliation-delayed" }, "Care payment reconciliation will retry"));
  }, 60_000);
  reconciliation.unref();
  const supportEscalation = setInterval(() => {
    void escalateOverdueCases().catch(() => logger.warn({ event: "support-escalation-delayed" }, "Support escalation will retry"));
  }, 60_000);
  supportEscalation.unref();
  const assessmentFollowups = setInterval(() => {
    void notifyDueAssessmentFollowups().catch(() =>
      logger.warn({ event: "assessment-follow-up-reminder-delayed" }, "Assessment follow-up reminders will retry"),
    );
  }, 5 * 60_000);
  assessmentFollowups.unref();
  void notifyDueAssessmentFollowups().catch(() =>
    logger.warn({ event: "assessment-follow-up-reminder-delayed" }, "Assessment follow-up reminders will retry"),
  );
  const cleanEvidenceUploads = () => Promise.all([
    cleanupExpiredTaskEvidenceUploads(), cleanupExpiredHarvestEvidenceUploads(), cleanupExpiredFulfilmentEvidenceUploads(), cleanupExpiredInventoryEvidenceUploads(),
    cleanupExpiredObservationEvidenceUploads(),
    cleanupExpiredProductSafetyUploads(),
    cleanupExpiredFarmAuthorityUploads(),
    cleanupExpiredSupportAttachmentUploads(),
  ]).then(([tasks, harvest, fulfilment, inventory, observations, products, farmAuthority, support]) => {
    const result = {
      taskUploadsExpired: tasks.expired, taskSourcesCleaned: tasks.cleaned,
      harvestUploadsExpired: harvest.expired, harvestSourcesCleaned: harvest.cleaned,
      fulfilmentUploadsExpired: fulfilment.expired, fulfilmentSourcesCleaned: fulfilment.cleaned,
      inventoryUploadsExpired: inventory.expired, inventorySourcesCleaned: inventory.cleaned,
      observationUploadsExpired: observations.expired, observationSourcesCleaned: observations.cleaned,
      productUploadsExpired: products.expired, productSourcesCleaned: products.cleaned,
      farmAuthorityUploadsExpired: farmAuthority.expired, farmAuthoritySourcesCleaned: farmAuthority.cleaned,
      supportAttachmentsExpired: support.expired, supportAttachmentsCleaned: support.cleaned,
    };
    if (Object.values(result).some(value => value > 0)) logger.info(result, "Cleaned abandoned evidence uploads");
  });
  void cleanEvidenceUploads().catch(() => logger.warn({ event: "evidence-upload-cleanup-delayed" }, "Evidence-upload cleanup will retry"));
  const taskEvidenceCleanup = setInterval(() => {
    void cleanEvidenceUploads().catch(() => logger.warn({ event: "evidence-upload-cleanup-delayed" }, "Evidence-upload cleanup will retry"));
  }, 5 * 60_000);
  taskEvidenceCleanup.unref();
});
