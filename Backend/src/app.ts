import express from "express";
import { errorHandler } from "./middlewares/errorHandler";
import healthRouter from "./routes/health.routes";

const app = express();

app.use(express.json());
app.use("/api", healthRouter);
app.use(errorHandler);

export default app;
