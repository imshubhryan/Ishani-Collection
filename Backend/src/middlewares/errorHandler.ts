import type { NextFunction, Request, Response } from "express";
import type { ErrorResponse, HttpError } from "../types/common";

export const errorHandler = (
  err: HttpError,
  _req: Request,
  res: Response<ErrorResponse>,
  _next: NextFunction
): void => {
  const statusCode =
    typeof err.statusCode === "number" && err.statusCode >= 400
      ? err.statusCode
      : 500;

  res.status(statusCode).json({
    message: err.message || "Internal Server Error",
  });
};
