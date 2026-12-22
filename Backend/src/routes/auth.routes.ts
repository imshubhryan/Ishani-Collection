import { Router } from "express";
import { authController } from "../controllers/auth.controller";
import { requireAuth } from "../middlewares/auth.middleware";
import { tokenService } from "../services/token.service";
import {
  createStrictAuthLimiter,
  generalAuthLimiter,
} from "../middlewares/rateLimiter";
import { validateBody } from "../middlewares/validate";
import {
  changePasswordSchema,
  consentTokenSchema,
  forgotPasswordSchema,
  googleLoginSchema,
  loginSchema,
  registerSchema,
  resendOtpSchema,
  resetPasswordSchema,
  updateMeSchema,
  verifyEmailSchema,
} from "../validators/auth.validator";

const authRouter = Router();

authRouter.get("/csrf-token", (_req, res) => {
  const csrfToken = tokenService.setCsrfCookie(res);
  res.status(200).json({ csrfToken });
});

authRouter.post(
  "/consent-token",
  generalAuthLimiter,
  validateBody(consentTokenSchema),
  authController.issueConsentToken
);

authRouter.post(
  "/register",
  createStrictAuthLimiter(),
  validateBody(registerSchema),
  authController.register
);

authRouter.post(
  "/verify-email",
  createStrictAuthLimiter(),
  validateBody(verifyEmailSchema),
  authController.verifyEmail
);

authRouter.post(
  "/resend-otp",
  createStrictAuthLimiter(),
  validateBody(resendOtpSchema),
  authController.resendOtp
);

authRouter.post(
  "/login",
  createStrictAuthLimiter(),
  validateBody(loginSchema),
  authController.login
);

authRouter.post(
  "/google",
  generalAuthLimiter,
  validateBody(googleLoginSchema),
  authController.googleLogin
);

authRouter.post("/refresh", generalAuthLimiter, authController.refresh);

authRouter.post("/logout", generalAuthLimiter, authController.logout);

authRouter.post(
  "/logout-all",
  generalAuthLimiter,
  requireAuth,
  authController.logoutAll
);

authRouter.post(
  "/forgot-password",
  createStrictAuthLimiter(),
  validateBody(forgotPasswordSchema),
  authController.forgotPassword
);

authRouter.post(
  "/reset-password",
  generalAuthLimiter,
  validateBody(resetPasswordSchema),
  authController.resetPassword
);

authRouter.get("/me", generalAuthLimiter, requireAuth, authController.me);

authRouter.patch(
  "/me",
  generalAuthLimiter,
  requireAuth,
  validateBody(updateMeSchema),
  authController.updateMe
);

authRouter.post(
  "/change-password",
  generalAuthLimiter,
  requireAuth,
  validateBody(changePasswordSchema),
  authController.changePassword
);

export default authRouter;
