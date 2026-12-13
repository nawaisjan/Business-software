import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Select } from "@business-suite/ui";
import type { PartyType } from "@business-suite/types";
import { importPartyRowSchema } from "@business-suite/core/client";
import { ImportWizard, type ImportField } from "../components/ImportWizard";
import { invalidateBusinessData } from "../lib/invalidate";
import { PageHeader } from "../components/PageHeader";

/** Customers and suppliers from Excel or CSV, with opening balances (plans/research/import-export.md). */
export function PartiesImportScreen() {
  const { t } = useTranslation(["parties", "import"]);
  const queryClient = useQueryClient();
  const [defaultType, setDefaultType] = React.useState<PartyType>("customer");
  const fields: ImportField[] = [
    {
      key: "name",
      label: t("parties:import.fields.name"),
      required: true,
      synonyms: ["partyname", "customer", "customername", "supplier", "suppliername", "nam", "نام"],
      example: "Ali Traders",
    },
    {
      key: "phone",
      label: t("parties:import.fields.phone"),
      synonyms: ["mobile", "phonenumber", "mobilenumber", "contact", "contactnumber", "cell", "فون", "موبائل"],
      example: "0300 1234567",
    },
    { key: "type", label: t("parties:import.fields.type"), synonyms: ["partytype", "category"], example: "Customer" },
    { key: "address", label: t("parties:import.fields.address"), synonyms: ["city", "area", "پتہ"], example: "Anarkali, Lahore" },
    {
      key: "taxId",
      label: t("parties:import.fields.taxId"),
      synonyms: ["ntn", "cnic", "ntncnic", "taxnumber"],
      example: "1234567-8",
    },
    {
      key: "strn",
      label: t("parties:import.fields.strn"),
      synonyms: ["salestaxnumber", "stregno", "gst"],
      example: "3277876123456",
    },
    { key: "province", label: t("parties:import.fields.province"), synonyms: ["state", "صوبہ"], example: "Punjab" },
    {
      key: "openingBalance",
      label: t("parties:import.fields.openingBalance"),
      synonyms: ["balance", "amount", "due", "receivable", "outstanding", "بقایا"],
      example: 1500,
    },
    { key: "creditLimit", label: t("parties:import.fields.creditLimit"), synonyms: ["limit"], example: 10000 },
    { key: "creditDays", label: t("parties:import.fields.creditDays"), synonyms: ["terms", "paymentterms", "days"], example: 30 },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("parties:import.title")}
        back={{ to: "/customers", label: t("common:backTo", { page: t("nav:customers") }) }}
      />
      <p className="-mt-2 text-body text-neutral-600">{t("parties:import.subtitle")}</p>
      <ImportWizard
        fields={fields}
        schema={importPartyRowSchema}
        name="parties"
        duplicateHint={t("parties:import.duplicateHint")}
        options={
          <div className="max-w-xs">
            <Select
              label={t("parties:import.defaultType")}
              value={defaultType}
              onValueChange={(v) => setDefaultType(v as PartyType)}
              options={[
                { value: "customer", label: t("parties:form.customer") },
                { value: "supplier", label: t("parties:form.supplier") },
              ]}
            />
          </div>
        }
        onImport={(rows, duplicates) => window.api.importParties(rows, { duplicates, defaultType })}
        onImported={() => invalidateBusinessData(queryClient)}
      />
    </div>
  );
}
