import { Router, type IRouter } from "express";
import { db, auditEvents } from "@workspace/db";
import { GetOperationsReportQueryParams, GetOperationsReportResponse, ExportOperationsReportBody, ExportOperationsReportResponse } from "@workspace/api-zod";
import { identify, actor, requireMfa } from "../lib/platform/access";
import { operationsReport, reportCSV } from "../lib/platform/reports";
const router: IRouter = Router();
router.use("/v1/operations/report", identify, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.get("/v1/operations/report", async (req, res): Promise<void> => {
  res.json(GetOperationsReportResponse.parse(await operationsReport(actor(req), GetOperationsReportQueryParams.parse(req.query))));
});
router.post("/v1/operations/report", async (req, res): Promise<void> => {
  const a = actor(req), input = ExportOperationsReportBody.parse(req.body);
  requireMfa(a);
  const report = await operationsReport(a, input);
  const [event] = await db.insert(auditEvents).values({ actorId: a.id, action: "operations-report-exported", module: "reports", reason: input.reason,
    after: { mode: report.mode, from: input.from, to: input.to, metrics: report.metrics.map(m => m.key) } }).returning();
  res.json(ExportOperationsReportResponse.parse({ filename: `pick-my-tree-${report.mode}-${event!.id}.csv`, csv: reportCSV(report) }));
});
export default router;
