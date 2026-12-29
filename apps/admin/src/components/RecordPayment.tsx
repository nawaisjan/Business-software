import * as React from "react";
import { Input, Select } from "@business-suite/ui";
import { PAYMENT_METHODS, type PaymentMethod } from "@business-suite/api/admin";
import { toRupees } from "@business-suite/types";
import { useCall, useChange } from "../lib/api";
import { formatDay, METHOD_LABEL } from "../lib/format";
import { FormModal } from "./FormModal";

/** A payment we received from a shop. It says which days it pays for before anything is saved. */
export function RecordPayment({
  shop,
  onClose,
}: {
  shop: { id: string; name: string; lastDay: string | null; yearlyPrice: number };
  onClose: () => void;
}) {
  // One id per form: pressing twice, or again after the internet dropped, records it once.
  const [id] = React.useState(() => crypto.randomUUID());
  const [months, setMonths] = React.useState("12");
  const [typedAmount, setTypedAmount] = React.useState<string | null>(null);
  const [method, setMethod] = React.useState<PaymentMethod>("cash");
  const [note, setNote] = React.useState("");
  const monthCount = Number(months);
  const validMonths = Number.isInteger(monthCount) && monthCount >= 1 && monthCount <= 36;
  // The price is per year: a shorter or longer time is its share, in whole rupees.
  const amount =
    typedAmount ?? (shop.yearlyPrice && validMonths ? String(Math.round(toRupees((shop.yearlyPrice * monthCount) / 12))) : "");

  const covers = useCall("paymentPreview", { shopId: shop.id, months: monthCount }, { keep: true, enabled: validMonths });
  const add = useChange("paymentAdd", { done: "Payment saved", onSuccess: onClose });

  return (
    <FormModal
      title="Record payment"
      description={shop.name}
      saveLabel="Save payment"
      isSaving={add.isPending}
      error={add.error}
      onSubmit={() =>
        add.mutate({
          id,
          shopId: shop.id,
          seenLastDay: shop.lastDay,
          amount: amount.trim() ? Number(amount) : 0,
          method,
          months: monthCount,
          note: note.trim() || undefined,
        })
      }
      onClose={onClose}
    >
      <div className="grid grid-cols-2 gap-4">
        <Input
          label="Months"
          type="number"
          min={1}
          max={36}
          required
          data-autofocus
          value={months}
          onChange={(e) => setMonths(e.target.value)}
        />
        <Input
          label="Amount (Rs)"
          type="number"
          min={0}
          required
          inputMode="decimal"
          value={amount}
          onChange={(e) => setTypedAmount(e.target.value)}
        />
      </div>
      {covers.data && validMonths && (
        <p className="rounded-lg bg-neutral-50 px-4 py-2.5 text-body text-neutral-700">
          Pays for <strong className="font-semibold">{formatDay(covers.data.from)}</strong> to{" "}
          <strong className="font-semibold">{formatDay(covers.data.to)}</strong>.
        </p>
      )}
      <Select
        label="Paid by"
        value={method}
        onValueChange={(value) => setMethod(value as PaymentMethod)}
        options={PAYMENT_METHODS.map((value) => ({ value, label: METHOD_LABEL[value] }))}
      />
      <Input
        label="Note"
        maxLength={300}
        placeholder="e.g. JazzCash number 1234"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
    </FormModal>
  );
}
