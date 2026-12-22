export type UserRole = "user" | "admin";

export type OtpPurpose = "verify_email" | "reset_password";

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  role: UserRole;
  emailVerified: boolean;
  isActive: boolean;
  hasPassword: boolean;
  googleLinked?: boolean;
  notificationPreferences?: {
    orderEmails: boolean;
    offerEmails: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user: User;
}

export interface MessageResponse {
  message: string;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  termsAccepted: boolean;
  privacyPolicyAccepted: boolean;
  termsVersion?: string | null;
  privacyPolicyVersion?: string | null;
}

export interface VerifyEmailPayload {
  email: string;
  otp: string;
}

export interface ResendOtpPayload {
  email: string;
  purpose: OtpPurpose;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface GoogleLoginPayload {
  idToken: string;
  consentToken?: string;
  consentInitiated?: boolean;
  consentSource?: string;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface ResetPasswordPayload {
  email: string;
  otp: string;
  newPassword: string;
}

export interface UpdateProfilePayload {
  name: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export type AuthStatus =
  | "idle"
  | "loading"
  | "authenticated"
  | "unauthenticated";

export interface AuthState {
  user: User | null;
  status: AuthStatus;
  error: string | null;
}
