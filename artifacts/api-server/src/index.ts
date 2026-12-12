import app from "./app";
import { logger } from "./lib/logger";
import { reconcilePendingPayments } from "./lib/platform/adoption-orders";
import { escalateOverdueCases } from "./lib/platform/support";
import { cleanupExpiredTaskEvidenceUploads } from "./lib/platform/field-task-evidence-cleanup";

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
  }, 60_000);
  reconciliation.unref();
  const supportEscalation = setInterval(() => {
    void escalateOverdueCases().catch(() => logger.warn({ event: "support-escalation-delayed" }, "Support escalation will retry"));
  }, 60_000);
  supportEscalation.unref();
  const cleanTaskEvidence = () => cleanupExpiredTaskEvidenceUploads().then(result => {
    if (result.expired || result.cleaned) logger.info(result, "Cleaned abandoned task-photo uploads");
  });
  void cleanTaskEvidence().catch(() => logger.warn({ event: "task-photo-cleanup-delayed" }, "Task-photo cleanup will retry"));
  const taskEvidenceCleanup = setInterval(() => {
    void cleanTaskEvidence().catch(() => logger.warn({ event: "task-photo-cleanup-delayed" }, "Task-photo cleanup will retry"));
  }, 5 * 60_000);
  taskEvidenceCleanup.unref();
});
