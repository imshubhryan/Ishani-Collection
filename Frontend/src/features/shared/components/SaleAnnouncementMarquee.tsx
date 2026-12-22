import { useEffect, useState, type ReactElement } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  getPublicBanners,
  invalidatePublicStoreCache,
  type PublicBanner,
} from "../api/publicStore.service";
import { subscribeStorefrontSync } from "../api/storefrontSync";

interface ActiveAnnouncement {
  text: string;
  link: string;
  endsAt: string | null;
}

const isSafeHref = (raw: string): boolean => {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return trimmed.startsWith("/") || /^https?:\/\//i.test(trimmed);
};

const isWithinSchedule = (banner: PublicBanner, nowMs: number): boolean => {
  if (banner.startsAt) {
    const startMs = new Date(banner.startsAt).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (banner.endsAt) {
    const endMs = new Date(banner.endsAt).getTime();
    if (Number.isFinite(endMs) && nowMs >= endMs) return false;
  }
  return true;
};

export function SaleAnnouncementMarquee(): ReactElement | null {
  const location = useLocation();
  const [announcement, setAnnouncement] = useState<ActiveAnnouncement | null>(null);

  useEffect(() => {
    let active = true;
    let expiryTimer: ReturnType<typeof setTimeout> | null = null;

    const loadAnnouncement = (force = false): void => {
      void getPublicBanners(force)
        .then((banners) => {
          if (!active) return;

          const nowMs = Date.now();
          const stripBanner = banners.find(
            (b) => b.placement === "strip" && isWithinSchedule(b, nowMs)
          );

          if (!stripBanner) {
            setAnnouncement(null);
            return;
          }

          const bannerText = [stripBanner.title?.trim(), stripBanner.subtitle?.trim()]
            .filter(Boolean)
            .join(" · ");

          if (!bannerText) {
            setAnnouncement(null);
            return;
          }

          setAnnouncement({
            text: bannerText,
            link: stripBanner.link?.trim() ?? "",
            endsAt: stripBanner.endsAt ?? null,
          });

          if (stripBanner.endsAt) {
            const delayMs = new Date(stripBanner.endsAt).getTime() - Date.now();
            if (delayMs > 0 && delayMs <= 2_147_483_647) {
              expiryTimer = setTimeout(() => {
                invalidatePublicStoreCache();
                loadAnnouncement(true);
              }, delayMs);
            }
          }
        })
        .catch(() => {
          if (active) {
            setAnnouncement(null);
          }
        });
    };

    loadAnnouncement();
    const unsubBanners = subscribeStorefrontSync(["banners"], () => {
      loadAnnouncement(true);
    });

    return () => {
      active = false;
      unsubBanners();
      if (expiryTimer !== null) {
        clearTimeout(expiryTimer);
      }
    };
  }, [location.pathname]);

  if (!announcement) {
    return null;
  }

  const hasLink = isSafeHref(announcement.link);
  const isExternal = /^https?:\/\//i.test(announcement.link);

  const renderContent = (): ReactElement => (
    <span className="ic-announcement-text">{announcement.text}</span>
  );

  return (
    <aside className="ic-announcement-strip" aria-label="Store announcement">
      {hasLink ? (
        isExternal ? (
          <a
            href={announcement.link}
            target="_blank"
            rel="noopener noreferrer"
            className="ic-announcement-link"
          >
            {renderContent()}
          </a>
        ) : (
          <Link to={announcement.link} className="ic-announcement-link">
            {renderContent()}
          </Link>
        )
      ) : (
        <div className="ic-announcement-static">{renderContent()}</div>
      )}
    </aside>
  );
}
