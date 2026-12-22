import mongoose from "mongoose";
import { env } from "./env";

export const connectDB = async (mongoUri: string): Promise<void> => {
  if (!mongoUri.trim()) {
    if (env.NODE_ENV === "production") {
      throw new Error("MONGO_URI is required in production.");
    }
    console.warn(
      "Warning: MONGO_URI is empty. Starting server without a database connection."
    );
    return;
  }

  await mongoose.connect(mongoUri);
  console.log("Connected to MongoDB");
};
