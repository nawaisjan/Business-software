import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Select } from "@business-suite/ui";

/**
 * Which of this branch's places (its shop or a godown) a bill's stock moves in/out of. Hidden when
 * the branch has only its shop (plan §5.10); undefined value = the till's shop. A saved draft's
 * place from another branch (the till moved) falls back to the shop.
 */
export function WarehousePicker({ value, onChange }: { value: string | undefined; onChange: (id: string) => void }) {
  const { t } = useTranslation("common");
  const { data: warehouses } = useQuery({
    queryKey: ["warehouses", "branch"],
    queryFn: () => window.api.listWarehouses("branch"),
  });
  const stale = value != null && warehouses != null && !warehouses.some((w) => w.id === value);
  React.useEffect(() => {
    if (stale && warehouses?.[0]) onChange(warehouses[0].id);
  }, [stale, warehouses, onChange]);
  if (!warehouses || warehouses.length < 2) return null;
  return (
    <Select
      label={t("billPickers.warehouse")}
      value={stale || value == null ? warehouses[0]!.id : value}
      onValueChange={onChange}
      options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
    />
  );
}

/** Which cash/bank account a payment comes out of; undefined value = the cash account. */
export function AccountPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | undefined;
  onChange: (id: string) => void;
}) {
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
  });
  if (accounts.length < 2) return null;
  const cash = accounts.find((a) => a.type === "cash") ?? accounts[0]!;
  return (
    <Select
      label={label}
      value={value ?? cash.id}
      onValueChange={onChange}
      options={accounts.map((a) => ({ value: a.id, label: a.name }))}
    />
  );
}
