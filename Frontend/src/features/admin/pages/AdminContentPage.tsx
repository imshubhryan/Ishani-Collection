import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type ReactElement } from "react";
import { useBlocker } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useAutosaveDraft } from "../../shared/hooks/useAutosaveDraft";
import { useToast } from "../../shared/state/toastContext";
import { adminService } from "../services/admin.service";
import {
  ADMIN_FAQ_CATEGORIES,
  type AdminContactInquiry,
  type AdminContentPage,
  type AdminContentSection,
  type AdminContentSectionType,
  type AdminFaq,
  type AdminFaqCategory,
  type ContactInquiryStatus,
} from "../types/admin.types";
import {
  PRIVACY_POLICY_DRAFT_SECTIONS,
  TERMS_OF_SERVICE_DRAFT_SECTIONS,
} from "../utils/legalDraftTemplates";
import { sanitizeContentForRender } from "../utils/sanitizeContent";

const SECTION_TYPE_OPTIONS: Array<{ label: string; value: AdminContentSectionType }> = [
  { label: "Rich Text", value: "rich_text" },
  { label: "Heading", value: "heading" },
  { label: "Image + Text", value: "image_text" },
  { label: "Text + Image", value: "text_image" },
  { label: "Image", value: "image" },
  { label: "Bullet List", value: "list" },
  { label: "Highlighted Callout", value: "highlight" },
];

export function AdminContentPage(): ReactElement {
  const { showToast } = useToast();

  const [tab, setTab] = useState<"pages" | "faqs" | "inquiries">("pages");
  const [pages, setPages] = useState<AdminContentPage[]>([]);
  const [faqs, setFaqs] = useState<AdminFaq[]>([]);
  const [inquiries, setInquiries] = useState<AdminContactInquiry[]>([]);
  const [inquiryStatusFilter, setInquiryStatusFilter] = useState<ContactInquiryStatus | "">("");
  const [inquirySearch, setInquirySearch] = useState("");
  const [selectedInquiry, setSelectedInquiry] = useState<AdminContactInquiry | null>(null);
  const [inquiryNotes, setInquiryNotes] = useState("");
  const [inquiryNextStatus, setInquiryNextStatus] = useState<ContactInquiryStatus>("new");
  const [savingInquiry, setSavingInquiry] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected page editor state
  const [selectedPage, setSelectedPage] = useState<AdminContentPage | null>(null);
  const [pageTitle, setPageTitle] = useState("");
  const [pageMetaTitle, setPageMetaTitle] = useState("");
  const [pageMetaDesc, setPageMetaDesc] = useState("");
  const [pageBody, setPageBody] = useState("");
  const [pageSections, setPageSections] = useState<AdminContentSection[]>([]);
  const [pagePublished, setPagePublished] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [savingPage, setSavingPage] = useState(false);
  const [uploadingSectionId, setUploadingSectionId] = useState<string | null>(null);

  // Create/delete page dialog
  const [newPageModal, setNewPageModal] = useState(false);
  const [newSlug, setNewSlug] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [deletePageTarget, setDeletePageTarget] = useState<AdminContentPage | null>(null);

  // FAQ modal state
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<AdminFaq | null>(null);
  const [faqQuestion, setFaqQuestion] = useState("");
  const [faqAnswer, setFaqAnswer] = useState("");
  const [faqCategory, setFaqCategory] = useState<AdminFaqCategory>("Ordering & Shopping");
  const [customFaqCategory, setCustomFaqCategory] = useState("");
  const [faqCategoryFilter, setFaqCategoryFilter] = useState<string>("All");
  const [deleteFaqTarget, setDeleteFaqTarget] = useState<AdminFaq | null>(null);
  const [faqOrder, setFaqOrder] = useState("1");
  const [faqActive, setFaqActive] = useState(true);
  const [savingFaq, setSavingFaq] = useState(false);

  const selectPageForEdit = useCallback((page: AdminContentPage): void => {
    setSelectedPage(page);
    setPageTitle(page.title);
    setPageMetaTitle(page.metaTitle ?? "");
    setPageMetaDesc(page.metaDescription ?? "");
    setPageBody(page.body);
    setPageSections(Array.isArray(page.sections) ? page.sections : []);
    setPagePublished(page.isPublished);
  }, []);

  const loadContent = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [pagesRes, faqsRes, inqRes] = await Promise.all([
        adminService.getContentPages(),
        adminService.getFaqs(),
        adminService.getInquiries({
          page: 1,
          limit: 30,
          status: inquiryStatusFilter,
          search: inquirySearch || undefined,
        }),
      ]);
      setPages(pagesRes.items);
      setFaqs(faqsRes.items);
      setInquiries(inqRes.items);
      setSelectedPage((prev) => {
        if (prev || pagesRes.items.length === 0) {
          return prev;
        }
        const first = pagesRes.items[0];
        setPageTitle(first.title);
        setPageMetaTitle(first.metaTitle ?? "");
        setPageMetaDesc(first.metaDescription ?? "");
        setPageBody(first.body);
        setPageSections(Array.isArray(first.sections) ? first.sections : []);
        setPagePublished(first.isPublished);
        return first;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load content.");
    } finally {
      setLoading(false);
    }
  }, [inquiryStatusFilter, inquirySearch]);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  const isPageDirty = Boolean(
    selectedPage &&
      (pageTitle !== selectedPage.title ||
        pageMetaTitle !== (selectedPage.metaTitle ?? "") ||
        pageMetaDesc !== (selectedPage.metaDescription ?? "") ||
        pageBody !== selectedPage.body ||
        JSON.stringify(pageSections) !== JSON.stringify(selectedPage.sections ?? []) ||
        pagePublished !== selectedPage.isPublished)
  );
  const isPageValid = pageTitle.trim().length >= 2;

  const autosave = useAutosaveDraft({
    scopeKey: selectedPage?._id ?? "",
    value: {
      id: selectedPage?._id ?? "",
      title: pageTitle,
      metaTitle: pageMetaTitle,
      metaDescription: pageMetaDesc,
      body: pageBody,
      sections: pageSections,
      isPublished: pagePublished,
    },
    isDirty: isPageDirty && !savingPage,
    isValid: isPageValid,
    delayMs: 1200,
    onSave: async (snapshot) => {
      if (!snapshot.id) return;
      const res = await adminService.updateContentPage(snapshot.id, {
        title: snapshot.title.trim(),
        metaTitle: snapshot.metaTitle.trim(),
        metaDescription: snapshot.metaDescription.trim(),
        body: snapshot.body,
        sections: snapshot.sections,
        isPublished: snapshot.isPublished,
      });
      setPages((prev) => prev.map((p) => (p._id === res.page._id ? res.page : p)));
      setSelectedPage((prev) => (prev && prev._id === res.page._id ? res.page : prev));
    },
  });

  const navBlocker = useBlocker(isPageDirty || autosave.status === "saving");

  useEffect(() => {
    const shouldWarn = isPageDirty || autosave.status === "saving";
    if (!shouldWarn) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isPageDirty, autosave.status]);

  const handleSavePage = async (): Promise<void> => {
    if (!selectedPage) return;
    if (pageTitle.trim().length < 2) {
      showToast("Page title must be at least 2 characters.", "error");
      return;
    }
    setSavingPage(true);
    try {
      const res = await adminService.updateContentPage(selectedPage._id, {
        title: pageTitle.trim(),
        metaTitle: pageMetaTitle.trim(),
        metaDescription: pageMetaDesc.trim(),
        body: pageBody,
        sections: pageSections,
        isPublished: pagePublished,
      });
      setPages((prev) => prev.map((p) => (p._id === res.page._id ? res.page : p)));
      selectPageForEdit(res.page);
      autosave.markSaved();
      showToast("Content page saved.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to save page.", "error");
    } finally {
      setSavingPage(false);
    }
  };

  const handleCreatePage = async (): Promise<void> => {
    const cleanSlug = newSlug.trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(cleanSlug)) {
      showToast("Slug may only contain lowercase letters, numbers, and hyphens.", "error");
      return;
    }
    if (newTitle.trim().length < 2) {
      showToast("Title is required.", "error");
      return;
    }
    setSavingPage(true);
    try {
      const res = await adminService.createContentPage({
        slug: cleanSlug,
        title: newTitle.trim(),
        body: "",
        sections: [],
        isPublished: false,
      });
      setPages((prev) => [...prev, res.page]);
      selectPageForEdit(res.page);
      setNewPageModal(false);
      setNewSlug("");
      setNewTitle("");
      showToast("Content page created.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to create page.", "error");
    } finally {
      setSavingPage(false);
    }
  };

  const handleDeletePage = async (): Promise<void> => {
    if (!deletePageTarget) return;
    setSavingPage(true);
    try {
      await adminService.deleteContentPage(deletePageTarget._id);
      const remaining = pages.filter((p) => p._id !== deletePageTarget._id);
      setPages(remaining);
      if (selectedPage?._id === deletePageTarget._id) {
        if (remaining[0]) {
          selectPageForEdit(remaining[0]);
        } else {
          setSelectedPage(null);
        }
      }
      setDeletePageTarget(null);
      showToast("Content page deleted.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to delete page.", "error");
    } finally {
      setSavingPage(false);
    }
  };

  const addSection = (type: AdminContentSectionType): void => {
    setPageSections((prev) => [
      ...prev,
      {
        id: `sec_${Date.now()}_${String(prev.length)}`,
        type,
        heading: "",
        body: "",
        image: null,
        items: type === "list" ? [""] : [],
        order: prev.length,
      },
    ]);
  };

  const updateSection = (id: string, patch: Partial<AdminContentSection>): void => {
    setPageSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveSection = (index: number, direction: -1 | 1): void => {
    setPageSections((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy.map((s, idx) => ({ ...s, order: idx }));
    });
  };

  const removeSection = (id: string): void => {
    setPageSections((prev) =>
      prev.filter((s) => s.id !== id).map((s, idx) => ({ ...s, order: idx }))
    );
  };

  const handleSectionImageUpload = async (
    sectionId: string,
    e: ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSectionId(sectionId);
    try {
      const uploadedRes = await adminService.uploadImages([file]);
      const uploaded = uploadedRes.images[0];
      if (!uploaded) {
        showToast("Image upload failed.", "error");
        return;
      }
      updateSection(sectionId, {
        image: { url: uploaded.url, publicId: uploaded.publicId, alt: "" },
      });
      showToast("Image uploaded to Cloudinary.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to upload image.", "error");
    } finally {
      setUploadingSectionId(null);
      e.target.value = "";
    }
  };

  const openCreateFaq = (): void => {
    setEditingFaq(null);
    setFaqQuestion("");
    setFaqAnswer("");
    setFaqCategory("Ordering & Shopping");
    setCustomFaqCategory("");
    setFaqOrder(String(faqs.length + 1));
    setFaqActive(true);
    setFaqModalOpen(true);
  };

  const openEditFaq = (faq: AdminFaq): void => {
    setEditingFaq(faq);
    setFaqQuestion(faq.question);
    setFaqAnswer(faq.answer);
    setFaqCategory(faq.category ?? "Ordering & Shopping");
    setCustomFaqCategory("");
    setFaqOrder(String(faq.order));
    setFaqActive(faq.isActive);
    setFaqModalOpen(true);
  };

  const allFaqCategories = useMemo(() => {
    const set = new Set<string>(ADMIN_FAQ_CATEGORIES);
    for (const f of faqs) {
      if (f.category?.trim()) set.add(f.category.trim());
    }
    return Array.from(set);
  }, [faqs]);

  const filteredFaqs = useMemo(() => {
    if (faqCategoryFilter === "All") return faqs;
    return faqs.filter((f) => (f.category ?? "Ordering & Shopping") === faqCategoryFilter);
  }, [faqs, faqCategoryFilter]);

  const handleSaveFaq = async (): Promise<void> => {
    const resolvedCategory =
      faqCategory === "__custom__" ? customFaqCategory.trim() : faqCategory.trim();
    if (resolvedCategory.length < 2) {
      showToast("Please select or enter a valid FAQ category.", "error");
      return;
    }
    if (faqQuestion.trim().length < 3 || faqAnswer.trim().length < 3) {
      showToast("Question and answer must be at least 3 characters.", "error");
      return;
    }
    setSavingFaq(true);
    try {
      if (editingFaq) {
        const res = await adminService.updateFaq(editingFaq._id, {
          question: faqQuestion.trim(),
          answer: faqAnswer.trim(),
          category: resolvedCategory,
          order: Number(faqOrder) || 0,
          isActive: faqActive,
        });
        setFaqs((prev) => prev.map((f) => (f._id === res.faq._id ? res.faq : f)));
        showToast("FAQ updated.", "success");
      } else {
        const res = await adminService.createFaq({
          question: faqQuestion.trim(),
          answer: faqAnswer.trim(),
          category: resolvedCategory,
          order: Number(faqOrder) || 0,
          isActive: faqActive,
        });
        setFaqs((prev) => [...prev, res.faq]);
        showToast("FAQ created.", "success");
      }
      setFaqModalOpen(false);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to save FAQ.", "error");
    } finally {
      setSavingFaq(false);
    }
  };

  const handleToggleFaqActive = async (faq: AdminFaq): Promise<void> => {
    try {
      const res = await adminService.updateFaq(faq._id, { isActive: !faq.isActive });
      setFaqs((prev) => prev.map((f) => (f._id === res.faq._id ? res.faq : f)));
      showToast(res.faq.isActive ? "FAQ enabled on storefront." : "FAQ hidden from storefront.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to update FAQ status.", "error");
    }
  };

  const [deletingFaq, setDeletingFaq] = useState(false);

  const handleDeleteFaq = async (id: string): Promise<void> => {
    if (deletingFaq) return;
    setDeletingFaq(true);
    try {
      await adminService.deleteFaq(id);
      setFaqs((prev) => prev.filter((f) => f._id !== id));
      setDeleteFaqTarget(null);
      showToast("FAQ deleted.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to delete FAQ.", "error");
    } finally {
      setDeletingFaq(false);
    }
  };

  const handleMoveFaq = async (index: number, direction: -1 | 1): Promise<void> => {
    const target = index + direction;
    if (target < 0 || target >= faqs.length) return;
    const copy = [...faqs];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    const reordered = copy.map((f, idx) => ({ ...f, order: idx + 1 }));
    setFaqs(reordered);
    try {
      await adminService.reorderFaqs(reordered.map((f) => ({ id: f._id, order: f.order })));
    } catch {
      showToast("Could not persist FAQ order.", "error");
    }
  };

  const handleUpdateInquiry = async (): Promise<void> => {
    if (!selectedInquiry) return;
    setSavingInquiry(true);
    try {
      const res = await adminService.updateInquiryStatus(selectedInquiry._id, {
        status: inquiryNextStatus,
        adminNotes: inquiryNotes,
      });
      setInquiries((prev) => prev.map((i) => (i._id === res.inquiry._id ? res.inquiry : i)));
      setSelectedInquiry(res.inquiry);
      showToast("Inquiry status updated.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to update inquiry.", "error");
    } finally {
      setSavingInquiry(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton variant="line" count={6} />
      </div>
    );
  }

  if (error) {
    return <ErrorState title="Content Error" message={error} onRetry={() => void loadContent()} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[var(--color-text-muted)]">
            Storefront CMS
          </p>
          <h1 className="font-serif text-2xl font-normal text-[var(--color-text)] sm:text-3xl">
            Content, FAQs &amp; Inquiries
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant={tab === "pages" && selectedPage?.slug !== "privacy-policy" && selectedPage?.slug !== "terms" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("pages")}
          >
            CMS Pages ({pages.length})
          </Button>
          <Button
            variant={tab === "faqs" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("faqs")}
          >
            FAQs &amp; Cut Guide ({faqs.length})
          </Button>
          <Button
            variant={tab === "pages" && selectedPage?.slug === "privacy-policy" ? "primary" : "secondary"}
            size="sm"
            onClick={() => {
              setTab("pages");
              const p = pages.find((item) => item.slug === "privacy-policy");
              if (p) selectPageForEdit(p);
            }}
          >
            Privacy Policy
          </Button>
          <Button
            variant={tab === "pages" && selectedPage?.slug === "terms" ? "primary" : "secondary"}
            size="sm"
            onClick={() => {
              setTab("pages");
              const p = pages.find((item) => item.slug === "terms");
              if (p) selectPageForEdit(p);
            }}
          >
            Terms of Service
          </Button>
          <Button
            variant={tab === "inquiries" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("inquiries")}
          >
            Inquiries ({inquiries.length})
          </Button>
        </div>
      </div>

      {tab === "pages" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-2 border border-[var(--color-border)] bg-[var(--color-surface)] p-4 lg:col-span-4">
            <div className="flex items-center justify-between pb-2">
              <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
                Storefront Pages
              </h2>
              <Button variant="text" size="sm" onClick={() => setNewPageModal(true)}>
                + New
              </Button>
            </div>
            <div className="space-y-1.5">
              {pages.map((p) => (
                <button
                  key={p._id}
                  type="button"
                  onClick={() => selectPageForEdit(p)}
                  className={`flex w-full items-center justify-between border px-3 py-2.5 text-left text-sm transition-colors ${
                    selectedPage?._id === p._id
                      ? "border-[var(--color-primary)] bg-[var(--color-bg)] font-medium"
                      : "border-[var(--color-border)] hover:bg-[var(--color-bg)]/50"
                  }`}
                >
                  <div>
                    <p className="text-[var(--color-text)]">{p.title}</p>
                    <p className="text-xs text-[var(--color-text-muted)]">/{p.slug}</p>
                  </div>
                  <Badge variant={p.isPublished ? "success" : "neutral"}>
                    {p.isPublished ? "Live" : "Draft"}
                  </Badge>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6 lg:col-span-8">
            {selectedPage ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-[var(--color-text-muted)]">
                      Editing /{selectedPage.slug} · Updated{" "}
                      {new Date(selectedPage.updatedAt).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {autosave.status === "saving" ? (
                      <span className="ic-helper" role="status">Saving draft...</span>
                    ) : autosave.status === "saved" ? (
                      <span className="ic-helper" role="status">Saved</span>
                    ) : autosave.status === "dirty" ? (
                      <span className="ic-helper" role="status">Unsaved changes</span>
                    ) : autosave.status === "error" ? (
                      <span className="ic-helper" style={{ color: "var(--color-error)" }} role="alert">
                        Save failed{" "}
                        <button
                          type="button"
                          className="ic-link"
                          onClick={autosave.retry}
                          style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}
                        >
                          Retry
                        </button>
                      </span>
                    ) : null}
                    <Button
                      type="button"
                      variant="text"
                      size="sm"
                      onClick={() => setShowPreview((v) => !v)}
                    >
                      {showPreview ? "Hide Preview" : "Show Preview"}
                    </Button>
                    {(selectedPage.slug === "privacy-policy" || selectedPage.slug === "terms") ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          const template =
                            selectedPage.slug === "privacy-policy"
                              ? PRIVACY_POLICY_DRAFT_SECTIONS
                              : TERMS_OF_SERVICE_DRAFT_SECTIONS;
                          setPageSections(template.map((s) => ({ ...s, items: [...(s.items ?? [])] })));
                          showToast(
                            "Loaded recommended draft template.",
                            "info"
                          );
                        }}
                      >
                        Load Recommended Draft
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setDeletePageTarget(selectedPage)}
                    >
                      Delete
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void handleSavePage()}
                      disabled={savingPage}
                    >
                      {savingPage ? "Saving..." : "Save Page"}
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    id="content-page-title"
                    label="Page Title"
                    value={pageTitle}
                    onChange={(e) => setPageTitle(e.target.value)}
                  />
                  <Input
                    id="content-page-meta-title"
                    label="SEO Meta Title"
                    value={pageMetaTitle}
                    onChange={(e) => setPageMetaTitle(e.target.value)}
                    placeholder="Enter page SEO title (optional)"
                  />
                </div>

                <Input
                  id="content-page-meta-desc"
                  label="SEO Meta Description"
                  value={pageMetaDesc}
                  onChange={(e) => setPageMetaDesc(e.target.value)}
                  placeholder="Write a short search-engine description (optional)"
                />

                <label className="flex items-center gap-2 text-sm text-[var(--color-text)]">
                  <input
                    type="checkbox"
                    checked={pagePublished}
                    onChange={(e) => setPagePublished(e.target.checked)}
                  />
                  Published (visible on public storefront)
                </label>

                {/* Structured Sections Builder */}
                <div className="space-y-3 border-t border-[var(--color-border)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
                      Structured Sections ({pageSections.length})
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {SECTION_TYPE_OPTIONS.map((opt) => (
                        <Button
                          key={opt.value}
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => addSection(opt.value)}
                        >
                          + {opt.label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {pageSections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      className="space-y-2.5 border border-[var(--color-border)] bg-[var(--color-bg)] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary)]">
                          #{idx + 1} · {sec.type.replace("_", " ")}
                        </span>
                        <div className="flex gap-1.5">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={idx === 0}
                            onClick={() => moveSection(idx, -1)}
                          >
                            Up
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={idx === pageSections.length - 1}
                            onClick={() => moveSection(idx, 1)}
                          >
                            Down
                          </Button>
                          <Button
                            type="button"
                            variant="text"
                            size="sm"
                            onClick={() => removeSection(sec.id)}
                          >
                            Remove
                          </Button>
                        </div>
                      </div>

                      <Input
                        id={`sec-head-${sec.id}`}
                        label="Section Heading"
                        value={sec.heading ?? ""}
                        onChange={(e) => updateSection(sec.id, { heading: e.target.value })}
                      />

                      {sec.type !== "image" ? (
                        <div className="space-y-1">
                          <label
                            htmlFor={`sec-body-${sec.id}`}
                            className="block text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]"
                          >
                            Content
                          </label>
                          <textarea
                            id={`sec-body-${sec.id}`}
                            rows={3}
                            value={sec.body ?? ""}
                            onChange={(e) => updateSection(sec.id, { body: e.target.value })}
                            className="w-full border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-sm"
                          />
                        </div>
                      ) : null}

                      {sec.type === "list" || sec.type === "highlight" ? (
                        <div className="space-y-1">
                          <label
                            htmlFor={`sec-items-${sec.id}`}
                            className="block text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]"
                          >
                            List Items (one per line)
                          </label>
                          <textarea
                            id={`sec-items-${sec.id}`}
                            rows={3}
                            value={(sec.items ?? []).join("\n")}
                            onChange={(e) =>
                              updateSection(sec.id, {
                                items: e.target.value.split(/\r?\n/),
                              })
                            }
                            className="w-full border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-sm"
                          />
                        </div>
                      ) : null}

                      {sec.type === "image" || sec.type === "image_text" || sec.type === "text_image" ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-3">
                            <input
                              type="file"
                              accept="image/*"
                              aria-label={`Upload image for section ${idx + 1}`}
                              disabled={uploadingSectionId === sec.id}
                              onChange={(e) => void handleSectionImageUpload(sec.id, e)}
                            />
                            {sec.image?.url ? (
                              <span className="text-xs text-[var(--color-text-muted)]">
                                Image attached
                              </span>
                            ) : null}
                          </div>
                          {sec.image?.url ? (
                            <Input
                              id={`sec-alt-${sec.id}`}
                              label="Image Alt Text"
                              value={sec.image.alt ?? ""}
                              onChange={(e) =>
                                updateSection(sec.id, {
                                  image: { ...sec.image!, alt: e.target.value },
                                })
                              }
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>

                {/* Fallback / Legacy Body */}
                <div className={`grid gap-4 ${showPreview ? "md:grid-cols-2" : "grid-cols-1"}`}>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="content-page-body"
                      className="block text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]"
                    >
                      Body (Plain text / fallback paragraphs)
                    </label>
                    <textarea
                      id="content-page-body"
                      rows={8}
                      value={pageBody}
                      onChange={(e) => setPageBody(e.target.value)}
                      placeholder="Write page content paragraphs"
                      className="w-full border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-text)] focus:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] focus-visible:outline-offset-2"
                    />
                  </div>
                  {showPreview ? (
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
                        Sanitized Body Preview
                      </span>
                      <div
                        className="min-h-[180px] border border-[var(--color-border)] bg-[var(--color-bg)] p-4 text-sm leading-relaxed text-[var(--color-text)]"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeContentForRender(pageBody),
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="text-sm text-[var(--color-text-muted)]">
                Select a page on the left to edit its content.
              </p>
            )}
          </div>
        </div>
      ) : tab === "faqs" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div style={{ minWidth: "240px" }}>
              <Select
                id="admin-faq-cat-filter"
                label="Filter by Category"
                value={faqCategoryFilter}
                onChange={(e) => setFaqCategoryFilter(e.target.value)}
                options={[
                  { label: `All Categories (${faqs.length})`, value: "All" },
                  ...allFaqCategories.map((c) => ({ label: c, value: c })),
                ]}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" to="/faq">
                Preview Public /faq
              </Button>
              <Button variant="primary" size="sm" onClick={openCreateFaq}>
                + Add FAQ
              </Button>
            </div>
          </div>
          {filteredFaqs.length === 0 ? (
            <div className="border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center">
              <p className="text-sm text-[var(--color-text-muted)]">
                No FAQ items match this category. Add questions about ordering, fabric cuts, or shipping.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredFaqs.map((faq) => {
                const idx = faqs.findIndex((item) => item._id === faq._id);
                return (
                <div
                  key={faq._id}
                  className="flex flex-wrap items-start justify-between gap-3 border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
                >
                  <div className="max-w-3xl space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-[var(--color-text-muted)]">
                        #{faq.order}
                      </span>
                      <Badge variant="neutral">{faq.category ?? "Ordering & Shopping"}</Badge>
                      <h3 className="font-medium text-[var(--color-text)]">{faq.question}</h3>
                      <Badge variant={faq.isActive ? "success" : "neutral"}>
                        {faq.isActive ? "Active" : "Hidden"}
                      </Badge>
                    </div>
                    <p className="text-sm text-[var(--color-text-muted)]">{faq.answer}</p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Updated {new Date(faq.updatedAt).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={idx <= 0}
                      onClick={() => void handleMoveFaq(idx, -1)}
                    >
                      Up
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={idx === faqs.length - 1}
                      onClick={() => void handleMoveFaq(idx, 1)}
                    >
                      Down
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleToggleFaqActive(faq)}
                    >
                      {faq.isActive ? "Disable" : "Enable"}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => openEditFaq(faq)}>
                      Edit
                    </Button>
                    <Button
                      variant="text"
                      size="sm"
                      onClick={() => setDeleteFaqTarget(faq)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 border border-[var(--color-border)] bg-[var(--color-surface)] p-4 lg:col-span-6">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                id="inq-search"
                label="Search Inquiries"
                value={inquirySearch}
                onChange={(e) => setInquirySearch(e.target.value)}
                placeholder="Search inquiries by name, email, or subject"
              />
              <Select
                id="inq-status-filter"
                label="Filter by Status"
                value={inquiryStatusFilter}
                onChange={(e) =>
                  setInquiryStatusFilter(e.target.value as ContactInquiryStatus | "")
                }
                options={[
                  { label: "All Statuses", value: "" },
                  { label: "New", value: "new" },
                  { label: "In Progress", value: "in_progress" },
                  { label: "Resolved", value: "resolved" },
                ]}
              />
            </div>

            {inquiries.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--color-text-muted)]">
                No contact inquiries match the current filter.
              </p>
            ) : (
              <div className="space-y-2">
                {inquiries.map((inq) => (
                  <button
                    key={inq._id}
                    type="button"
                    onClick={() => {
                      setSelectedInquiry(inq);
                      setInquiryNextStatus(inq.status);
                      setInquiryNotes(inq.adminNotes ?? "");
                    }}
                    className={`flex w-full items-start justify-between gap-3 border p-3 text-left text-sm ${
                      selectedInquiry?._id === inq._id
                        ? "border-[var(--color-primary)] bg-[var(--color-bg)]"
                        : "border-[var(--color-border)]"
                    }`}
                  >
                    <div>
                      <p className="font-medium text-[var(--color-text)]">{inq.subject}</p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {inq.name} · {inq.email}
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {new Date(inq.createdAt).toLocaleString("en-IN")}
                      </p>
                    </div>
                    <Badge
                      variant={
                        inq.status === "resolved"
                          ? "success"
                          : inq.status === "in_progress"
                            ? "primary"
                            : "neutral"
                      }
                    >
                      {inq.status.replace("_", " ")}
                    </Badge>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4 border border-[var(--color-border)] bg-[var(--color-surface)] p-5 lg:col-span-6">
            {selectedInquiry ? (
              <>
                <div>
                  <p className="text-xs uppercase tracking-wider text-[var(--color-text-muted)]">
                    Received {new Date(selectedInquiry.createdAt).toLocaleString("en-IN")}
                  </p>
                  <h2 className="mt-1 font-serif text-xl text-[var(--color-text)]">
                    {selectedInquiry.subject}
                  </h2>
                  <p className="text-sm text-[var(--color-text-muted)]">
                    From: {selectedInquiry.name} ({selectedInquiry.email})
                  </p>
                </div>

                <div className="border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-sm whitespace-pre-line">
                  {selectedInquiry.message}
                </div>

                <Select
                  id="inq-next-status"
                  label="Inquiry Status"
                  value={inquiryNextStatus}
                  onChange={(e) => setInquiryNextStatus(e.target.value as ContactInquiryStatus)}
                  options={[
                    { label: "New", value: "new" },
                    { label: "In Progress", value: "in_progress" },
                    { label: "Resolved", value: "resolved" },
                  ]}
                />

                <div className="space-y-1">
                  <label
                    htmlFor="inq-admin-notes"
                    className="block text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]"
                  >
                    Internal Admin Notes
                  </label>
                  <textarea
                    id="inq-admin-notes"
                    rows={3}
                    value={inquiryNotes}
                    onChange={(e) => setInquiryNotes(e.target.value)}
                    className="w-full border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 text-sm"
                  />
                </div>

                <Button
                  variant="primary"
                  loading={savingInquiry}
                  disabled={savingInquiry}
                  onClick={() => void handleUpdateInquiry()}
                >
                  {savingInquiry ? "Updating..." : "Update Inquiry"}
                </Button>
              </>
            ) : (
              <p className="text-sm text-[var(--color-text-muted)]">
                Select an inquiry on the left to inspect details and update its status.
              </p>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={newPageModal}
        title="Create Content Page"
        confirmLabel={savingPage ? "Creating..." : "Create Page"}
        confirmDisabled={savingPage}
        onConfirm={() => void handleCreatePage()}
        onClose={() => setNewPageModal(false)}
      >
        <div className="space-y-3 pt-2">
          <Input
            id="new-page-slug"
            label="Slug"
            value={newSlug}
            onChange={(e) => setNewSlug(e.target.value.toLowerCase())}
            placeholder="Enter URL slug"
          />
          <Input
            id="new-page-title"
            label="Title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Enter page title"
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(deletePageTarget)}
        title={`Delete /${deletePageTarget?.slug ?? ""}?`}
        description="This permanently removes this CMS page and its sections."
        confirmLabel={savingPage ? "Deleting..." : "Delete Page"}
        confirmDisabled={savingPage}
        onConfirm={() => void handleDeletePage()}
        onClose={() => setDeletePageTarget(null)}
      />

      <ConfirmDialog
        open={faqModalOpen}
        title={editingFaq ? "Edit FAQ" : "Add FAQ"}
        confirmLabel={savingFaq ? "Saving..." : "Save FAQ"}
        confirmDisabled={savingFaq}
        onConfirm={() => void handleSaveFaq()}
        onClose={() => setFaqModalOpen(false)}
      >
        <div className="space-y-3 pt-2">
          <Select
            id="faq-category"
            label="Category"
            value={faqCategory}
            onChange={(e) => setFaqCategory(e.target.value as AdminFaqCategory)}
            options={[
              ...allFaqCategories.map((c) => ({ label: c, value: c })),
              { label: "+ Create new category", value: "__custom__" },
            ]}
          />
          {faqCategory === "__custom__" ? (
            <Input
              id="faq-custom-category"
              label="New Category Name"
              value={customFaqCategory}
              onChange={(e) => setCustomFaqCategory(e.target.value)}
              placeholder="Enter collection or section title"
            />
          ) : null}
          <Input
            id="faq-question"
            label="Question"
            value={faqQuestion}
            onChange={(e) => setFaqQuestion(e.target.value)}
          />
          <div className="space-y-1">
            <label
              htmlFor="faq-answer"
              className="block text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]"
            >
              Answer
            </label>
            <textarea
              id="faq-answer"
              rows={4}
              value={faqAnswer}
              onChange={(e) => setFaqAnswer(e.target.value)}
              className="w-full border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] focus-visible:outline-offset-2"
            />
          </div>
          <Input
            id="faq-order"
            label="Display Order"
            type="number"
            min="0"
            value={faqOrder}
            onChange={(e) => setFaqOrder(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={faqActive}
              onChange={(e) => setFaqActive(e.target.checked)}
            />
            Active (visible on storefront)
          </label>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(deleteFaqTarget)}
        title="Delete FAQ?"
        description={`Permanently remove "${deleteFaqTarget?.question ?? ""}" from the FAQ list?`}
        confirmLabel={deletingFaq ? "Deleting..." : "Delete FAQ"}
        confirmDisabled={deletingFaq}
        confirmLoading={deletingFaq}
        onConfirm={() => {
          if (deleteFaqTarget && !deletingFaq) void handleDeleteFaq(deleteFaqTarget._id);
        }}
        onClose={() => {
          if (!deletingFaq) setDeleteFaqTarget(null);
        }}
      />

      <ConfirmDialog
        open={navBlocker.state === "blocked"}
        title="Unsaved CMS Changes"
        description="You have unsaved content changes. Leave this page and discard them?"
        confirmLabel="Discard & Leave"
        onConfirm={() => {
          autosave.reset();
          navBlocker.proceed?.();
        }}
        onClose={() => navBlocker.reset?.()}
      />
    </div>
  );
}
