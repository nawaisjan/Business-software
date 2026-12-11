import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@business-suite/ui";
import { PinPad } from "./PinPad";

/** State for choosing a new PIN: type it, then type it again to confirm. */
export function useNewPin() {
  const { t } = useTranslation("auth");
  const [pin, setPin] = React.useState("");
  const [confirmPin, setConfirmPin] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  /** Moves the flow on; returns the PIN only once it's valid and confirmed. */
  const advance = (): string | null => {
    setError(null);
    if (!/^\d{4,6}$/.test(pin)) {
      setError(t("setupPin.pinTooShort"));
      return null;
    }
    if (!confirming) {
      setConfirming(true);
      return null;
    }
    if (confirmPin !== pin) {
      setConfirmPin("");
      setError(t("setupPin.pinMismatch"));
      return null;
    }
    return pin;
  };

  const restart = () => {
    setPin("");
    setConfirmPin("");
    setConfirming(false);
    setError(null);
  };

  return {
    pin,
    setPin,
    confirmPin,
    setConfirmPin,
    confirming,
    error,
    advance,
    restart,
  };
}

/** The keypad for useNewPin: first "choose", then "enter again" with a way back. */
export function NewPinField({
  state,
  autoFocus,
  disabled,
}: {
  state: ReturnType<typeof useNewPin>;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation("auth");
  if (!state.confirming) {
    return (
      <PinPad
        key="pin"
        label={t("newPin.choose")}
        value={state.pin}
        onChange={state.setPin}
        error={state.error}
        autoFocus={autoFocus}
      />
    );
  }
  return (
    <div className="flex flex-col items-center gap-2">
      <PinPad
        key="confirm"
        label={t("newPin.confirm")}
        value={state.confirmPin}
        onChange={state.setConfirmPin}

        error={state.error}
        autoFocus
      />
      <Button type="button" variant="ghost" size="sm" onClick={state.restart} disabled={disabled}>
        {t("newPin.change")}
      </Button>
    </div>
  );
}
