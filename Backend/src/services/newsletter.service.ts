import { newsletterDao } from "../dao/newsletter.dao";

export interface SubscribeNewsletterResult {
  alreadySubscribed: boolean;
  status: "subscribed";
  message: string;
}

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

export const newsletterService = {
  async subscribe(rawEmail: string): Promise<SubscribeNewsletterResult> {
    const email = rawEmail.trim().toLowerCase();
    const existing = await newsletterDao.findByEmail(email);

    if (existing) {
      if (existing.status === "subscribed") {
        return {
          alreadySubscribed: true,
          status: "subscribed",
          message: "This email is already subscribed to Ishani loom updates.",
        };
      }
      await newsletterDao.resubscribe(existing);
      return {
        alreadySubscribed: false,
        status: "subscribed",
        message: "Thank you for subscribing to Ishani loom updates.",
      };
    }

    try {
      await newsletterDao.create(email);
      return {
        alreadySubscribed: false,
        status: "subscribed",
        message: "Thank you for subscribing to Ishani loom updates.",
      };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return {
          alreadySubscribed: true,
          status: "subscribed",
          message: "This email is already subscribed to Ishani loom updates.",
        };
      }
      throw error;
    }
  },
};
