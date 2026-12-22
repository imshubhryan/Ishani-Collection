const DANGEROUS_BLOCK_TAGS =
  /<\/?(script|iframe|object|embed|applet|style|link|meta|base|form|input|button|textarea|select|svg|math)[^>]*>[\s\S]*?<\/\1>|<\/?(script|iframe|object|embed|applet|style|link|meta|base|form|input|button|textarea|select|svg|math)\b[^>]*\/?>/gi;

const EVENT_HANDLER_ATTRS = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const DANGEROUS_URI_ATTRS =
  /(href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*'|[^\s>]*javascript:[^\s>]*)/gi;

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "strong",
  "b",
  "em",
  "i",
  "ul",
  "ol",
  "li",
  "a",
  "blockquote",
  "code",
  "pre",
  "hr",
]);

export const sanitizeContentForRender = (raw: string): string => {
  let cleaned = raw.replace(/\r\n/g, "\n");
  cleaned = cleaned.replace(DANGEROUS_BLOCK_TAGS, "");
  cleaned = cleaned.replace(EVENT_HANDLER_ATTRS, "");
  cleaned = cleaned.replace(DANGEROUS_URI_ATTRS, "");

  cleaned = cleaned.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, tagName: string) => {
    const lower = tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(lower)) {
      return "";
    }
    if (full.startsWith("</")) {
      return `</${lower}>`;
    }
    if (lower === "a") {
      const hrefMatch = full.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? "").trim();
      const isSafeHref =
        href.startsWith("https://") ||
        href.startsWith("http://") ||
        (href.startsWith("/") && !href.startsWith("//")) ||
        href.startsWith("mailto:");
      return isSafeHref
        ? `<a href="${href.replace(/"/g, "&quot;")}" rel="noopener noreferrer">`
        : "<a>";
    }
    if (lower === "br" || lower === "hr") {
      return `<${lower} />`;
    }
    return `<${lower}>`;
  });

  // Convert basic markdown headings / bold / italic / line breaks if plain markdown is written
  const looksLikeHtml = /<(p|h[1-4]|ul|ol|li|blockquote|div)\b/i.test(cleaned);
  if (!looksLikeHtml) {
    cleaned = cleaned
      .replace(/^### (.+)$/gm, "<h3>$1</h3>")
      .replace(/^## (.+)$/gm, "<h2>$1</h2>")
      .replace(/^# (.+)$/gm, "<h1>$1</h1>")
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>")
      .replace(/\n{2,}/g, "</p><p>")
      .replace(/\n/g, "<br />");
    if (cleaned.trim()) {
      cleaned = `<p>${cleaned}</p>`;
    }
  }

  return cleaned;
};
