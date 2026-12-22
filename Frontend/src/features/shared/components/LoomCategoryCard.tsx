import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import { MediaImage } from "./MediaImage";

export interface LoomCategoryCardProps {
  id?: string;
  name: string;
  imageUrl: string;
  to: string;
  className?: string;
}

export function LoomCategoryCard({
  id,
  name,
  imageUrl,
  to,
  className = "",
}: LoomCategoryCardProps): ReactElement {
  return (
    <Link
      id={id}
      to={to}
      className={`ic-loom-card ${className}`.trim()}
      aria-label={`Browse ${name}`}
    >
      <MediaImage
        src={imageUrl}
        alt={name}
        className="ic-loom-card-img"
        loading="lazy"
      />
      <div className="ic-loom-card-gradient" aria-hidden="true" />
      <div className="ic-loom-card-content">
        <h3 className="ic-loom-card-title">{name}</h3>
      </div>
    </Link>
  );
}
