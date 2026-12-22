import rateLimit from "express-rate-limit";

export const createStrictAuthLimiter = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      message: "Too many attempts. Please wait a few minutes and try again.",
      code: "RATE_LIMITED",
    },
  });

export const generalAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many requests. Please try again shortly.",
    code: "RATE_LIMITED",
  },
});

export const adminRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many admin requests. Please slow down and try again shortly.",
    code: "RATE_LIMITED",
  },
});
