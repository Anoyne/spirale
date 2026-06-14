import { Router, type IRouter } from "express";
import healthRouter from "./health";
import runsRouter from "./runs";
import statsRouter from "./stats";

const router: IRouter = Router();

router.use(healthRouter);
router.use(runsRouter);
router.use(statsRouter);

export default router;
