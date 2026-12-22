import type { ReactElement } from "react";
import type { PublicContentSection } from "../../shared/api/publicStore.service";
import { MediaImage } from "../../shared/components/MediaImage";

export function CmsSectionRenderer({
  sections,
  fallbackBody = "",
}: {
  sections?: PublicContentSection[];
  fallbackBody?: string;
}): ReactElement {
  const ordered = Array.isArray(sections)
    ? [...sections].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    : [];

  if (ordered.length > 0) {
    return (
      <div className="ic-cms-sections">
        {ordered.map((section) => {
          if (section.type === "heading") {
            return (
              <div key={section.id} className="ic-cms-sec-heading">
                {section.heading ? (
                  <h2 className="ic-cms-h2">{section.heading}</h2>
                ) : null}
                {section.body ? (
                  <p className="ic-cms-prose">{section.body}</p>
                ) : null}
              </div>
            );
          }

          if (section.type === "highlight") {
            return (
              <aside key={section.id} className="ic-cms-highlight">
                {section.heading ? (
                  <h2 className="ic-cms-h3">{section.heading}</h2>
                ) : null}
                {section.body ? (
                  <p className="ic-cms-prose">{section.body}</p>
                ) : null}
                {section.items && section.items.length > 0 ? (
                  <ul className="ic-cms-list">
                    {section.items.map((item, idx) => (
                      <li key={`${section.id}-item-${String(idx)}`}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </aside>
            );
          }

          if (section.type === "list") {
            return (
              <article key={section.id} className="ic-cms-block">
                {section.heading ? (
                  <h2 className="ic-cms-h2">{section.heading}</h2>
                ) : null}
                {section.body ? (
                  <p className="ic-cms-prose">{section.body}</p>
                ) : null}
                {section.items && section.items.length > 0 ? (
                  <ul className="ic-cms-list">
                    {section.items.map((item, idx) => (
                      <li key={`${section.id}-item-${String(idx)}`}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </article>
            );
          }

          if (section.type === "image" && section.image?.url) {
            return (
              <figure key={section.id} className="ic-cms-figure">
                <MediaImage
                  src={section.image.url}
                  alt={section.image.alt || section.heading || "Ishani Collection textile"}
                  className="ic-cms-img"
                  loading="lazy"
                />
                {section.heading || section.body ? (
                  <figcaption className="ic-cms-caption">
                    {section.heading ? <strong>{section.heading}</strong> : null}
                    {section.body ? <span> {section.body}</span> : null}
                  </figcaption>
                ) : null}
              </figure>
            );
          }

          if (
            (section.type === "image_text" || section.type === "text_image") &&
            section.image?.url
          ) {
            const isImageRight = section.type === "text_image";
            return (
              <article
                key={section.id}
                className={`ic-cms-split ${isImageRight ? "is-image-right" : ""}`}
              >
                <div className="ic-cms-split-media">
                  <MediaImage
                    src={section.image.url}
                    alt={section.image.alt || section.heading || "Ishani Collection weave"}
                    className="ic-cms-split-img"
                    loading="lazy"
                  />
                </div>
                <div className="ic-cms-split-copy">
                  {section.heading ? (
                    <h2 className="ic-cms-h2">{section.heading}</h2>
                  ) : null}
                  {section.body ? (
                    <p className="ic-cms-prose">{section.body}</p>
                  ) : null}
                  {section.items && section.items.length > 0 ? (
                    <ul className="ic-cms-list">
                      {section.items.map((item, idx) => (
                        <li key={`${section.id}-item-${String(idx)}`}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </article>
            );
          }

          return (
            <article key={section.id} className="ic-cms-block">
              {section.heading ? (
                <h2 className="ic-cms-h2">{section.heading}</h2>
              ) : null}
              {section.body ? (
                <p className="ic-cms-prose">{section.body}</p>
              ) : null}
            </article>
          );
        })}
      </div>
    );
  }

  const paragraphs = fallbackBody
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <div className="ic-cms-sections">
      <article className="ic-cms-block">
        {paragraphs.map((para, idx) => (
          <p key={`p-${String(idx)}`} className="ic-cms-prose">
            {para}
          </p>
        ))}
      </article>
    </div>
  );
}
