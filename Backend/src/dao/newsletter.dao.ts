import {
  NewsletterSubscriber,
  type INewsletterSubscriber,
} from "../models/newsletterSubscriber.model";

export const newsletterDao = {
  findByEmail(email: string): Promise<INewsletterSubscriber | null> {
    return NewsletterSubscriber.findOne({ email }).exec();
  },

  create(email: string, source = "homepage"): Promise<INewsletterSubscriber> {
    return NewsletterSubscriber.create({
      email,
      status: "subscribed",
      source,
      subscribedAt: new Date(),
    });
  },

  resubscribe(subscriber: INewsletterSubscriber): Promise<INewsletterSubscriber> {
    subscriber.status = "subscribed";
    subscriber.subscribedAt = new Date();
    return subscriber.save();
  },
};
