import { useEffect, useState, type ReactElement } from "react";

export const DEFAULT_PROFILE_AVATAR_URL =
  "/default-profile-picture-avatar-photo-placeholder-vector-illustration-default-profile-picture-avatar-photo-placeholder-vector-189495158.webp";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

interface AvatarProps {
  src?: string | null;
  alt: string;
  size?: AvatarSize;
  className?: string;
}

export function Avatar({
  src,
  alt,
  size = "md",
  className = "",
}: AvatarProps): ReactElement {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedSrc =
    src && src.trim().length > 0 && failedSrc !== src
      ? src
      : DEFAULT_PROFILE_AVATAR_URL;

  useEffect(() => {
    setFailedSrc(null);
  }, [src]);

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={`ic-avatar ic-avatar-${size} ${className}`.trim()}
      loading="lazy"
      onError={() => {
        if (src && resolvedSrc === src) {
          setFailedSrc(src);
        }
      }}
    />
  );
}
