export type UserRole = "user" | "admin";

export type OtpPurpose = "verify_email" | "reset_password";

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  role: UserRole;
  emailVerified: boolean;
  isActive: boolean;
  hasPassword: boolean;
  googleLinked: boolean;
  notificationPreferences: {
    orderEmails: boolean;
    offerEmails: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  jti?: string;
  iat?: number;
  exp?: number;
  iatMs?: number;
}

export interface AuthResponse {
  user: PublicUser;
}

export interface MessageResponse {
  message: string;
}

export interface ClientContext {
  userAgent: string;
  ip: string;
}
