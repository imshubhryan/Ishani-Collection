import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import {
  getPublicContentPage,
  getPublicSettings,
  submitContactInquiry,
  type PublicContentPage,
  type PublicStoreSettings,
} from "../../shared/api/publicStore.service";
import { subscribeStorefrontSync } from "../../shared/api/storefrontSync";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { Skeleton } from "../../shared/components/Skeleton";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import { useToast } from "../../shared/state/toastContext";
import { CmsSectionRenderer } from "../components/CmsSectionRenderer";

export function ContactPage(): ReactElement {
  const { showToast } = useToast();
  const [settings, setSettings] = useState<PublicStoreSettings | null>(null);
  const [cmsPage, setCmsPage] = useState<PublicContentPage | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  useDocumentTitle(
    cmsPage?.metaTitle || "Contact Us — Ishani Collection",
    cmsPage?.metaDescription ||
      "Reach Ishani Collection for fabric inquiries, bulk yardage requests, and order assistance."
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      getPublicSettings().catch(() => null),
      getPublicContentPage("contact").catch(() => null),
    ])
      .then(([s, p]) => {
        if (!active) return;
        setSettings(s);
        setCmsPage(p);
      })
      .finally(() => {
        if (active) setLoadingMeta(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    return subscribeStorefrontSync(["settings", "cms"], () => {
      void Promise.all([
        getPublicSettings(true).catch(() => null),
        getPublicContentPage("contact").catch(() => null),
      ]).then(([s, p]) => {
        if (!active) return;
        setSettings(s);
        setCmsPage(p);
      });
    });
  }, []);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    setFieldErrors({});

    const nextErrors: Record<string, string> = {};
    if (name.trim().length < 2) {
      nextErrors.name = "Please enter your full name.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = "Please enter a valid email address.";
    }
    if (subject.trim().length < 3) {
      nextErrors.subject = "Please enter a subject.";
    }
    if (message.trim().length < 10) {
      nextErrors.message = "Message must be at least 10 characters.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError(Object.values(nextErrors)[0]);
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitContactInquiry({
        name: name.trim(),
        email: email.trim(),
        subject: subject.trim(),
        message: message.trim(),
        website,
      });
      setSubmittedRef(res.inquiry.id);
      setName("");
      setEmail("");
      setSubject("");
      setMessage("");
      showToast("Inquiry submitted. Our support team will reply shortly.", "success");
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not send your message. Please try again.";
      setFormError(msg);
      showToast(msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const hasContactDetails = Boolean(
    settings?.supportEmail || settings?.whatsappNumber || settings?.supportHours
  );

  return (
    <section className="ic-info-shell" aria-labelledby="contact-page-title">
      <nav aria-label="Breadcrumb" className="ic-pdp-breadcrumb" style={{ marginBottom: "12px" }}>
        <Link to="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Contact Us</span>
      </nav>

      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Customer Care</p>
          <h1 id="contact-page-title" className="ic-page-title">
            {cmsPage?.title || "Contact Us"}
          </h1>
        </div>
        <Button variant="secondary" size="sm" to="/faq">
          FAQs &amp; Cut Guide
        </Button>
      </header>

      {cmsPage && (cmsPage.sections?.length || cmsPage.body.trim()) ? (
        <div style={{ marginBottom: "24px" }}>
          <CmsSectionRenderer sections={cmsPage.sections} fallbackBody={cmsPage.body} />
        </div>
      ) : null}

      <div className="ic-contact-grid">
        <form className="ic-card ic-contact-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
          <h2 className="ic-cms-h2" style={{ marginTop: 0 }}>
            Send an Inquiry
          </h2>

          {submittedRef ? (
            <div className="ic-alert ic-alert-success" role="status">
              Your inquiry has been received (Ref: <strong>{submittedRef.slice(-8).toUpperCase()}</strong>).
              Our team will respond via email.
            </div>
          ) : null}

          {formError ? (
            <div className="ic-alert ic-alert-error" role="alert">
              {formError}
            </div>
          ) : null}

          <Input
            id="contact-name"
            label="Full Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter your full name"
            error={fieldErrors.name}
            required
          />
          <Input
            id="contact-email"
            type="email"
            label="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email address"
            error={fieldErrors.email}
            required
          />
          <Input
            id="contact-subject"
            label="Subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Enter the subject of your inquiry"
            error={fieldErrors.subject}
            required
          />

          <div className="ic-field">
            <label htmlFor="contact-message" className="ic-label">
              Message
            </label>
            <textarea
              id="contact-message"
              className="ic-input"
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your message"
              aria-invalid={Boolean(fieldErrors.message)}
              aria-describedby={fieldErrors.message ? "contact-message-error" : undefined}
              required
            />
            {fieldErrors.message ? (
              <p id="contact-message-error" className="ic-field-error" role="alert">
                {fieldErrors.message}
              </p>
            ) : null}
          </div>

          {/* Honeypot field hidden from human users */}
          <div style={{ position: "absolute", left: "-9999px", width: "1px", height: "1px", overflow: "hidden" }} aria-hidden="true">
            <label htmlFor="contact-website">Website</label>
            <input
              id="contact-website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>

          <Button type="submit" variant="primary" size="lg" loading={submitting} disabled={submitting}>
            {submitting ? "Sending Inquiry..." : "Send Message"}
          </Button>
        </form>

        <aside className="ic-card ic-contact-aside">
          <p className="ic-eyebrow">Direct Channels</p>
          <h2 className="ic-cms-h2" style={{ marginTop: 0 }}>
            {settings?.storeName || "Ishani Collection"}
          </h2>

          {loadingMeta ? (
            <Skeleton variant="line" count={3} />
          ) : hasContactDetails ? (
            <dl className="ic-pdp-spec-list">
              {settings?.supportEmail ? (
                <div className="ic-pdp-spec-item">
                  <dt className="ic-pdp-spec-label">Email</dt>
                  <dd className="ic-pdp-spec-val">
                    <a className="ic-link" href={`mailto:${settings.supportEmail}`}>
                      {settings.supportEmail}
                    </a>
                  </dd>
                </div>
              ) : null}
              {settings?.whatsappNumber ? (
                <div className="ic-pdp-spec-item">
                  <dt className="ic-pdp-spec-label">WhatsApp</dt>
                  <dd className="ic-pdp-spec-val">{settings.whatsappNumber}</dd>
                </div>
              ) : null}
              {settings?.supportHours ? (
                <div className="ic-pdp-spec-item">
                  <dt className="ic-pdp-spec-label">Support Hours</dt>
                  <dd className="ic-pdp-spec-val">{settings.supportHours}</dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="ic-cms-prose">
              Please use the inquiry form to reach our customer support team.
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
