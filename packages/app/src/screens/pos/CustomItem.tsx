import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Modal } from "@business-suite/ui";

/**
 * A custom line (Shopify's custom sale): a name and a price for something that isn't in the
 * item list. No stock moves; reports show it under "Other item". Staff who may change prices only.
 */
export function CustomItem({
  open,
  defaultName = "",
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  /** What was typed in the search box, when there was no match. */
  defaultName?: string;
  onOpenChange: (open: boolean) => void;
  /** Price in rupees. */
  onAdd: (name: string, price: number) => void;
}) {
  const { t } = useTranslation(["pos", "common"]);
  const [name, setName] = React.useState("");
  const [price, setPrice] = React.useState("");
  const [tried, setTried] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    setName(defaultName);
    setPrice("");
    setTried(false);
  }, [open, defaultName]);

  const amount = Number(price);
  const nameError = tried && !name.trim() ? t("pos:custom.nameMissing") : undefined;
  const priceError = tried && !(amount > 0) ? t("pos:custom.priceMissing") : undefined;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!name.trim() || !(amount > 0)) return;
    onAdd(name.trim(), amount);
    onOpenChange(false);
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t("pos:custom.title")}
      description={t("pos:custom.hint")}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common:cancel")}
          </Button>
          <Button type="submit" form="pos-custom-item">
            {t("pos:custom.add")}
          </Button>
        </>
      }
    >
      <form id="pos-custom-item" className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Input
          {...(defaultName ? {} : { "data-autofocus": true })}
          label={t("pos:custom.name")}
          placeholder={t("pos:custom.namePlaceholder")}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={nameError}
        />
        <Input
          {...(defaultName ? { "data-autofocus": true } : {})}
          label={t("pos:custom.price")}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          placeholder="0"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          onWheel={(e) => e.currentTarget.blur()}
          error={priceError}
        />
      </form>
    </Modal>
  );
}
