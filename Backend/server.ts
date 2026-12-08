import app from "./src/app";
import { connectDB } from "./src/config/db";
import { env } from "./src/config/env";

const startServer = async (): Promise<void> => {
  await connectDB(env.MONGO_URI);

  app.listen(env.PORT, () => {
    console.log(`Server running on http://localhost:${env.PORT}`);
  });
};

startServer().catch((error: unknown) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
