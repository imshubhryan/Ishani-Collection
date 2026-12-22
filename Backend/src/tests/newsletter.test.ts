import assert from "node:assert/strict";
import test from "node:test";
import { newsletterDao } from "../dao/newsletter.dao";
import type { INewsletterSubscriber } from "../models/newsletterSubscriber.model";
import { newsletterService } from "../services/newsletter.service";
import { newsletterSubscribeSchema } from "../validators/public.validator";

test("newsletterSubscribeSchema validates and normalizes email", () => {
  const parsed = newsletterSubscribeSchema.parse({
    email: "  Ananya.Silk@Example.COM ",
  });
  assert.equal(parsed.email, "ananya.silk@example.com");

  assert.throws(() => newsletterSubscribeSchema.parse({ email: "not-an-email" }));
  assert.throws(() => newsletterSubscribeSchema.parse({ email: "" }));
});

test("newsletterService creates new subscriber, handles duplicates, and resubscribes", async () => {
  const store = new Map<string, INewsletterSubscriber>();
  const origFind = newsletterDao.findByEmail;
  const origCreate = newsletterDao.create;
  const origResub = newsletterDao.resubscribe;

  newsletterDao.findByEmail = async (email: string) => store.get(email) ?? null;
  newsletterDao.create = async (email: string) => {
    const doc = {
      email,
      status: "subscribed",
      source: "homepage",
      subscribedAt: new Date(),
      async save() {
        return this;
      },
    } as unknown as INewsletterSubscriber;
    store.set(email, doc);
    return doc;
  };
  newsletterDao.resubscribe = async (sub: INewsletterSubscriber) => {
    sub.status = "subscribed";
    sub.subscribedAt = new Date();
    return sub;
  };

  try {
    const first = await newsletterService.subscribe("  Meera@Ishani.in ");
    assert.equal(first.alreadySubscribed, false);
    assert.equal(first.status, "subscribed");

    const duplicate = await newsletterService.subscribe("meera@ishani.in");
    assert.equal(duplicate.alreadySubscribed, true);
    assert.equal(duplicate.status, "subscribed");

    const existing = store.get("meera@ishani.in");
    assert.ok(existing);
    existing.status = "unsubscribed";
    const resub = await newsletterService.subscribe("MEERA@ISHANI.IN");
    assert.equal(resub.alreadySubscribed, false);
    assert.equal(existing.status, "subscribed");
  } finally {
    newsletterDao.findByEmail = origFind;
    newsletterDao.create = origCreate;
    newsletterDao.resubscribe = origResub;
  }
});
