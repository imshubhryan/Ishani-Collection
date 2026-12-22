import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-register-retry-tests-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import { otpTokenDao } from "../dao/otpToken.dao";
import { userDao } from "../dao/user.dao";
import { authService } from "../services/auth.service";
import { mailerService } from "../services/mailer.service";
import { AppError } from "../types/common";

afterEach(() => {
  mock.restoreAll();
});

describe("Register Retry & Unverified Login Flow", () => {
  it("reuses unverified non-Google user on register retry, updates name/password, and invalidates older OTP", async () => {
    const userId = new mongoose.Types.ObjectId();
    let storedHash = await bcrypt.hash("OldPassword1!", 4);
    let storedName = "Old Name";

    mock.method(userDao, "findByEmail", async () => ({
      _id: userId,
      name: storedName,
      email: "meera@example.com",
      emailVerified: false,
      googleId: undefined,
      isActive: true,
      passwordHash: storedHash,
    }));

    const createMock = mock.method(userDao, "createUser", async () => {
      throw new Error("Should not create a second user");
    });

    const updateUnverifiedMock = mock.method(
      userDao,
      "updateUnverifiedRegistration",
      async (_id: unknown, data: { name: string; passwordHash: string }) => {
        storedName = data.name;
        storedHash = data.passwordHash;
        return {
          _id: userId,
          name: storedName,
          email: "meera@example.com",
          emailVerified: false,
        };
      }
    );

    mock.method(otpTokenDao, "findByUserAndPurpose", async () => null);
    let savedOtpHash = "";
    const replaceOtpMock = mock.method(
      otpTokenDao,
      "replaceToken",
      async (data: { otpHash: string }) => {
        savedOtpHash = data.otpHash;
        return data;
      }
    );
    const mailMock = mock.method(
      mailerService,
      "sendVerificationOtpEmail",
      async () => undefined
    );

    const res = await authService.register({
      name: "New Meera",
      email: "meera@example.com",
      password: "NewPassword2!",
      termsAccepted: true,
      privacyPolicyAccepted: true,
    });

    assert.match(res.message, /registration successful/i);
    assert.equal(createMock.mock.callCount(), 0);
    assert.equal(updateUnverifiedMock.mock.callCount(), 1);
    assert.equal(replaceOtpMock.mock.callCount(), 1);
    assert.ok(savedOtpHash.length > 0);
    assert.equal(mailMock.mock.callCount(), 1);
    assert.equal(mailMock.mock.calls[0]?.arguments[0], "meera@example.com");
    assert.equal(storedName, "New Meera");
    assert.equal(await bcrypt.compare("NewPassword2!", storedHash), true);
  });

  it("rejects re-registration for an already verified user without changing their password", async () => {
    const userId = new mongoose.Types.ObjectId();
    const originalHash = await bcrypt.hash("VerifiedPass1!", 4);

    mock.method(userDao, "findByEmail", async () => ({
      _id: userId,
      name: "Verified User",
      email: "verified@example.com",
      emailVerified: true,
      googleId: undefined,
      isActive: true,
      passwordHash: originalHash,
    }));

    const updateUnverifiedMock = mock.method(
      userDao,
      "updateUnverifiedRegistration",
      async () => null
    );

    await assert.rejects(
      () =>
        authService.register({
          name: "Attacker",
          email: "verified@example.com",
          password: "HackedPassword9!",
          termsAccepted: true,
          privacyPolicyAccepted: true,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 409 &&
        err.code === "EMAIL_EXISTS"
    );

    assert.equal(updateUnverifiedMock.mock.callCount(), 0);
    assert.equal(await bcrypt.compare("VerifiedPass1!", originalHash), true);
  });

  it("rejects re-registration for a Google user", async () => {
    const userId = new mongoose.Types.ObjectId();
    mock.method(userDao, "findByEmail", async () => ({
      _id: userId,
      name: "Google User",
      email: "guser@example.com",
      emailVerified: false,
      googleId: "google-sub-123",
      isActive: true,
    }));

    await assert.rejects(
      () =>
        authService.register({
          name: "Google User",
          email: "guser@example.com",
          password: "SomePassword1!",
          termsAccepted: true,
          privacyPolicyAccepted: true,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 409 &&
        err.code === "EMAIL_EXISTS"
    );
  });

  it("returns 403 EMAIL_NOT_VERIFIED on unverified login with correct password, but 401 on wrong password", async () => {
    const userId = new mongoose.Types.ObjectId();
    const realHash = await bcrypt.hash("CorrectPass1!", 4);

    mock.method(userDao, "findByEmail", async () => ({
      _id: userId,
      name: "Unverified",
      email: "unverified@example.com",
      emailVerified: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockUntil: null,
      passwordHash: realHash,
    }));
    mock.method(userDao, "recordFailedLogin", async () => undefined);
    mock.method(otpTokenDao, "findByUserAndPurpose", async () => null);
    mock.method(otpTokenDao, "replaceToken", async () => undefined);
    const mailMock = mock.method(
      mailerService,
      "sendVerificationOtpEmail",
      async () => undefined
    );

    await assert.rejects(
      () =>
        authService.login(
          { email: "unverified@example.com", password: "WrongPassword1!" },
          { userAgent: "", ip: "" }
        ),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 401 &&
        err.code === "INVALID_CREDENTIALS"
    );
    assert.equal(mailMock.mock.callCount(), 0);

    await assert.rejects(
      () =>
        authService.login(
          { email: "unverified@example.com", password: "CorrectPass1!" },
          { userAgent: "", ip: "" }
        ),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 403 &&
        err.code === "EMAIL_NOT_VERIFIED"
    );
    assert.equal(mailMock.mock.callCount(), 1);
  });
});
