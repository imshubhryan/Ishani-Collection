import type { ReactElement } from "react";

export type AppIconSize = 16 | 18 | 20 | 24;

export interface AppIconProps {
  name: string;
  size?: AppIconSize;
  className?: string;
}

export function AppIcon({
  name,
  size = 18,
  className = "",
}: AppIconProps): ReactElement {
  return (
    <i
      className={`ri-${name} ic-icon ic-icon-${size} ${className}`.trim()}
      aria-hidden="true"
    />
  );
}
