/**
 * Brand assets (client/public/brand, client/public/icons), cut from Matt's
 * Drive logo package: ZipShift = "ZipShift_logo_background_removed.png"
 * (ZipShift logos folder), GreenBook = stacked lockup from
 * "GreenBook_ZipShift_Transparent_Logos_Contact_Sheet.png", AOR = gold
 * lettermark from "AOR_blank_background_logo_lines_only.png". The
 * "Brand Technical Specs Poster v03" is the reference for this set.
 *
 * Files ending in -on-dark are recoloured for dark surfaces (navy / dark
 * green hero, dark theme). Logos never carry meaning on their own: pair them
 * with visible or screen-reader text and give decorative copies alt="".
 */
export const BRAND = {
  zipshiftMark: "/brand/zipshift-mark.png",
  zipshiftLogo: "/brand/zipshift-logo.png",
  zipshiftLogoOnDark: "/brand/zipshift-logo-on-dark.png",
  zipshiftWordmark: "/brand/zipshift-wordmark.png",
  zipshiftWordmarkOnDark: "/brand/zipshift-wordmark-on-dark.png",
  greenbookMark: "/brand/greenbook-mark.png",
  greenbookLogo: "/brand/greenbook-logo.png",
  greenbookLogoOnDark: "/brand/greenbook-logo-on-dark.png",
  aorLogo: "/brand/aor-logo.png",
} as const;

export type BrandAsset = (typeof BRAND)[keyof typeof BRAND];
