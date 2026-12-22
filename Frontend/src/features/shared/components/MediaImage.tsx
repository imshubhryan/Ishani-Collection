import { useEffect, useState, type ImgHTMLAttributes, type ReactElement } from "react";

const loadedImageUrls = new Set<string>();

const CLOUDINARY_UPLOAD_SEGMENT = "/image/upload/";

export interface CloudinaryOptimizeOptions {
  quality?: "auto" | "auto:good" | "auto:best";
  dprAuto?: boolean;
}

export function optimizeCloudinaryUrl(
  rawUrl: string,
  targetWidth?: number | string,
  options: CloudinaryOptimizeOptions = {}
): string {
  if (!rawUrl || !rawUrl.includes("res.cloudinary.com") || !rawUrl.includes(CLOUDINARY_UPLOAD_SEGMENT)) {
    return rawUrl;
  }
  const [prefix, rest] = rawUrl.split(CLOUDINARY_UPLOAD_SEGMENT);
  if (!rest || rest.startsWith("f_auto") || rest.startsWith("q_auto")) {
    return rawUrl;
  }
  const widthNum = Number(targetWidth);
  const quality = options.quality ?? "auto";
  const transforms = ["f_auto", `q_${quality}`];
  if (options.dprAuto) {
    transforms.push("dpr_auto");
  }
  if (Number.isFinite(widthNum) && widthNum > 0) {
    transforms.push(`w_${Math.round(widthNum)}`, "c_limit");
  }
  return `${prefix}${CLOUDINARY_UPLOAD_SEGMENT}${transforms.join(",")}/${rest}`;
}

export function buildCloudinarySrcSet(
  rawUrl: string,
  widths: number[],
  options: CloudinaryOptimizeOptions = {}
): string | undefined {
  if (!rawUrl || !rawUrl.includes("res.cloudinary.com") || !rawUrl.includes(CLOUDINARY_UPLOAD_SEGMENT)) {
    return undefined;
  }
  return widths
    .map((w) => `${optimizeCloudinaryUrl(rawUrl, w, options)} ${w}w`)
    .join(", ");
}

interface MediaImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src: string;
  alt: string;
  fallbackSrc?: string;
  wrapperClassName?: string;
}

export function MediaImage({
  src,
  alt,
  fallbackSrc,
  wrapperClassName = "",
  className = "",
  onLoad,
  onError,
  decoding = "async",
  width,
  ...rest
}: MediaImageProps): ReactElement {
  const optimizedSrc = optimizeCloudinaryUrl(src, width);
  const [activeSrc, setActiveSrc] = useState(optimizedSrc);
  const [loaded, setLoaded] = useState(() => loadedImageUrls.has(optimizedSrc));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setActiveSrc(optimizedSrc);
    setLoaded(loadedImageUrls.has(optimizedSrc));
    setFailed(false);
  }, [optimizedSrc]);

  return (
    <span className={`ic-media-wrap ${wrapperClassName}`.trim()}>
      {!loaded && !failed ? (
        <span className="ic-skeleton-block ic-media-skeleton" aria-hidden="true" />
      ) : null}
      {failed ? (
        <span className="ic-media-fallback" role="img" aria-label={alt}>
          <span>Image unavailable</span>
        </span>
      ) : (
        <img
          src={activeSrc}
          alt={alt}
          width={width}
          decoding={decoding}
          className={`ic-media-img ${loaded ? "is-loaded" : ""} ${className}`.trim()}
          onLoad={(event) => {
            loadedImageUrls.add(activeSrc);
            setLoaded(true);
            onLoad?.(event);
          }}
          onError={(event) => {
            if (fallbackSrc && activeSrc !== fallbackSrc) {
              setActiveSrc(fallbackSrc);
              setLoaded(loadedImageUrls.has(fallbackSrc));
              return;
            }
            setFailed(true);
            setLoaded(true);
            onError?.(event);
          }}
          {...rest}
        />
      )}
    </span>
  );
}
