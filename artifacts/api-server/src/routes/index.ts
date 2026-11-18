import { Router, type IRouter } from "express";
import healthRouter from "./health";
import publicRouter from "./platform-public";
import accountRouter from "./platform-account";
import workspaceRouter from "./platform-workspace";
import farmManagementRouter from "./farm-management";
import catalogueImagesRouter from "./catalogue-images";
import schemeManagementRouter from "./scheme-management";
import adoptionApprovalsRouter from "./adoption-approvals";
import adoptionCheckoutRouter from "./adoption-checkout";
import razorpayTestOrdersRouter from "./razorpay-test-orders";
import customerServiceRouter from "./customer-service";
import accessManagementRouter from "./access-management";
import passportRouter from "./passport";
import operationsReportsRouter from "./operations-reports";
import treeGiftsRouter from "./tree-gifts";

const router: IRouter = Router();

router.use(healthRouter);
router.use(treeGiftsRouter);
router.use(publicRouter);
router.use(accountRouter);
router.use(customerServiceRouter);
router.use(accessManagementRouter);
router.use(passportRouter);
router.use(operationsReportsRouter);
router.use(workspaceRouter);
router.use(adoptionApprovalsRouter);
router.use(adoptionCheckoutRouter);
router.use(razorpayTestOrdersRouter);
router.use(schemeManagementRouter);
router.use(farmManagementRouter);
router.use(catalogueImagesRouter);

export default router;
