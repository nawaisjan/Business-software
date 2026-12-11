import { useTranslation } from "react-i18next";
import { ImagePlus } from "lucide-react";
import { Button } from "@business-suite/ui";
import { resizeImageDataUrl } from "../lib/image";

/** Logos are kept small: they print in a ~40 mm receipt header and an A4 invoice corner. */
const LOGO_MAX_DIM = 320;

/** Opens the picture picker and returns a resized PNG data URL (keeps transparency), or null if cancelled. */
export async function pickLogo(): Promise<string | null> {
  const result = await window.api.pickImage();
  return "cancelled" in result ? null : resizeImageDataUrl(result.dataUrl, LOGO_MAX_DIM, 0.9, "image/png");
}

export interface LogoPickerProps {
  /** Data URL of the current logo, or null. */
  value: string | null;
  onPick: () => void;
  onRemove: () => void;
  isBusy?: boolean;
  /** Wording for another picture (the payment QR); the logo's by default. */
  texts?: {
    label: string;
    alt: string;
    add: string;
    change: string;
    remove: string;
    hint?: string;
  };
}

/** A shop picture field: the logo (onboarding and Settings) or the payment QR. The caller decides where it's stored. */
export function LogoPicker({ value, onPick, onRemove, isBusy, texts }: LogoPickerProps) {
  const { t } = useTranslation("onboarding");
  const copy = texts ?? {
    label: t("details.logo"),
    alt: t("details.logoAlt"),
    add: t("details.addLogo"),
    change: t("details.changeLogo"),
    remove: t("details.removeLogo"),
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-body font-medium text-neutral-800">{copy.label}</span>
      <div className="flex items-center gap-4">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-white">
          {value ? (
            <img src={value} alt={copy.alt} className="h-full w-full object-contain" />
          ) : (
            <ImagePlus className="h-6 w-6 text-neutral-400" aria-hidden="true" />
          )}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onPick} isLoading={isBusy}>
            {value ? copy.change : copy.add}
          </Button>
          {value && (
            <Button type="button" variant="ghost" size="sm" onClick={onRemove} disabled={isBusy}>
              {copy.remove}
            </Button>
          )}
        </div>
      </div>
      {copy.hint && <p className="text-caption text-neutral-500">{copy.hint}</p>}
    </div>
  );
}
