import * as React from "react";
import { useTranslation } from "react-i18next";
import { PasswordInput as BasePasswordInput, type PasswordInputProps } from "@business-suite/ui";

/** The design system's password box, in the shop's language. */
export const PasswordInput = React.forwardRef<HTMLInputElement, Omit<PasswordInputProps, "showLabel" | "hideLabel">>(
  (props, ref) => {
    const { t } = useTranslation("auth");
    return <BasePasswordInput ref={ref} {...props} showLabel={t("account.showPassword")} hideLabel={t("account.hidePassword")} />;
  },
);
PasswordInput.displayName = "PasswordInput";
