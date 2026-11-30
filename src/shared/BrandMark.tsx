import { getBrandLogoUrl, getBrandMark } from "../config/deployEnv";

export type BrandMarkSize = "sm" | "md" | "lg";

type BrandMarkProps = {
  size?: BrandMarkSize;
  className?: string;
  /** When true, prefer mark glyph even if a logo URL is configured (folder markers). */
  markOnly?: boolean;
};

const sizeClass: Record<BrandMarkSize, string> = {
  sm: "brandMarkSm",
  md: "brandMarkMd",
  lg: "brandMarkLg"
};

export function BrandMark({ size = "md", className, markOnly = false }: BrandMarkProps) {
  const logoUrl = markOnly ? undefined : getBrandLogoUrl();
  const mark = getBrandMark();

  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt=""
        aria-hidden="true"
        className={["brandMarkImg", sizeClass[size], className].filter(Boolean).join(" ")}
      />
    );
  }

  if (mark === "") return null;

  return (
    <span aria-hidden="true" className={["brandMarkGlyph", sizeClass[size], className].filter(Boolean).join(" ")}>
      {mark}
    </span>
  );
}
