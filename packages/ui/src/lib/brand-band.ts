/**
 * The phone's brand band (plans/research/mobile-web.md, after DigiKhata): the top bar, a page's
 * header and a full-screen form's title bar share one gradient. Red and green mark money going
 * out and coming in (You gave / You got).
 */
export type BandTone = "accent" | "danger" | "success";

export const BAND: Record<BandTone, string> = {
  accent: "bg-gradient-to-r from-accent-600 to-accent-500 text-white",
  danger: "bg-gradient-to-r from-danger-700 to-danger-600 text-white",
  success: "bg-gradient-to-r from-success-700 to-success-600 text-white",
};

/** The same, on phones only (a Modal's title bar is plain on wider screens). */
export const PHONE_BAND: Record<BandTone, string> = {
  accent: "max-md:bg-gradient-to-r max-md:from-accent-600 max-md:to-accent-500 max-md:text-white",
  danger: "max-md:bg-gradient-to-r max-md:from-danger-700 max-md:to-danger-600 max-md:text-white",
  success: "max-md:bg-gradient-to-r max-md:from-success-700 max-md:to-success-600 max-md:text-white",
};
