import { apiRequest } from "../../shared/api/apiClient";
import type {
  AuthResponse,
  ChangePasswordPayload,
  ForgotPasswordPayload,
  GoogleLoginPayload,
  LoginPayload,
  MessageResponse,
  RegisterPayload,
  ResendOtpPayload,
  ResetPasswordPayload,
  UpdateProfilePayload,
  VerifyEmailPayload,
} from "../types/auth.types";

const SESSION_HINT_KEY = "ishani_has_session";

const setSessionHint = (active: boolean): void => {
  if (typeof localStorage === "undefined") return;
  try {
    if (active) {
      localStorage.setItem(SESSION_HINT_KEY, "1");
    } else {
      localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // ignore storage errors
  }
};

const hasSessionHint = (): boolean => {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === "1";
  } catch {
    return false;
  }
};

let getMeInFlight: Promise<AuthResponse> | null = null;

export const authService = {
  register(payload: RegisterPayload): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/api/auth/register", {
      method: "POST",
      body: payload,
      skipRefresh: true,
    });
  },

  async verifyEmail(payload: VerifyEmailPayload): Promise<AuthResponse> {
    const res = await apiRequest<AuthResponse>("/api/auth/verify-email", {
      method: "POST",
      body: payload,
      skipRefresh: true,
    });
    setSessionHint(true);
    return res;
  },

  resendOtp(payload: ResendOtpPayload): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/api/auth/resend-otp", {
      method: "POST",
      body: payload,
      skipRefresh: true,
    });
  },

  async login(payload: LoginPayload): Promise<AuthResponse> {
    const res = await apiRequest<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: payload,
      skipRefresh: true,
    });
    setSessionHint(true);
    return res;
  },

  async googleLogin(payload: GoogleLoginPayload): Promise<AuthResponse> {
    const res = await apiRequest<AuthResponse>("/api/auth/google", {
      method: "POST",
      body: payload,
      skipRefresh: true,
    });
    setSessionHint(true);
    return res;
  },

  issueConsentToken(payload: {
    termsAccepted: boolean;
    privacyPolicyAccepted: boolean;
    termsVersion?: string | null;
    privacyPolicyVersion?: string | null;
    source: "login_page_google" | "register_page_google";
  }): Promise<{
    consentToken: string;
    termsVersion: string | null;
    privacyPolicyVersion: string | null;
  }> {
    return apiRequest("/api/auth/consent-token", {
      method: "POST",
      body: payload,
      skipRefresh: true,
    });
  },

  async refresh(): Promise<AuthResponse> {
    const res = await apiRequest<AuthResponse>("/api/auth/refresh", {
      method: "POST",
      skipRefresh: true,
    });
    setSessionHint(true);
    return res;
  },

  async logout(): Promise<MessageResponse> {
    setSessionHint(false);
    return apiRequest<MessageResponse>("/api/auth/logout", {
      method: "POST",
      skipRefresh: true,
    });
  },

  async logoutAll(): Promise<MessageResponse> {
    const res = await apiRequest<MessageResponse>("/api/auth/logout-all", {
      method: "POST",
    });
    setSessionHint(false);
    return res;
  },

  forgotPassword(payload: ForgotPasswordPayload): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/api/auth/forgot-password", {
      method: "POST",
      body: payload,
      skipRefresh: true,
    });
  },

  resetPassword(payload: ResetPasswordPayload): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/api/auth/reset-password", {
      method: "POST",
      body: payload,
      skipRefresh: true,
    });
  },

  getMe(): Promise<AuthResponse> {
    if (getMeInFlight) {
      return getMeInFlight;
    }
    const skipRefresh = !hasSessionHint();
    getMeInFlight = apiRequest<AuthResponse>("/api/auth/me", {
      method: "GET",
      skipRefresh,
    })
      .then((res) => {
        setSessionHint(true);
        return res;
      })
      .catch((err) => {
        if (err && typeof err === "object" && "status" in err && err.status === 401) {
          setSessionHint(false);
        }
        throw err;
      })
      .finally(() => {
        getMeInFlight = null;
      });
    return getMeInFlight;
  },

  updateMe(payload: UpdateProfilePayload): Promise<AuthResponse> {
    return apiRequest<AuthResponse>("/api/auth/me", {
      method: "PATCH",
      body: payload,
    });
  },

  changePassword(payload: ChangePasswordPayload): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/api/auth/change-password", {
      method: "POST",
      body: payload,
    });
  },
};
