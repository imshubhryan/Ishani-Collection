import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { AppError } from "../types/common";

const formatZodIssues = (
  issues: z.ZodIssue[]
): { firstMessage: string; fieldErrors: Record<string, string[]> } => {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    fieldErrors[key].push(issue.message);
  }
  return {
    firstMessage: issues[0]?.message ?? "Invalid request parameters",
    fieldErrors,
  };
};

export const validateBody =
  <T>(schema: z.ZodType<T>) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const { firstMessage, fieldErrors } = formatZodIssues(result.error.issues);
      next(new AppError(400, firstMessage, "VALIDATION_ERROR", fieldErrors));
      return;
    }

    req.body = result.data;
    next();
  };

export const validateQuery =
  <T>(schema: z.ZodType<T>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      const { firstMessage, fieldErrors } = formatZodIssues(result.error.issues);
      next(new AppError(400, firstMessage, "VALIDATION_ERROR", fieldErrors));
      return;
    }

    res.locals.validatedQuery = result.data;
    next();
  };
