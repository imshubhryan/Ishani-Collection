import mongoose from "mongoose";

export const connectDB = async (mongoUri: string): Promise<void> => {
  if (!mongoUri.trim()) {
    console.warn(
      "Warning: MONGO_URI is empty. Starting server without a database connection."
    );
    return;
  }

  await mongoose.connect(mongoUri);
  console.log("Connected to MongoDB");
};
