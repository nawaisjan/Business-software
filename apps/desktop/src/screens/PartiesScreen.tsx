import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { Users, Plus, Search } from "lucide-react";
import { Button, Input, Select, Modal, EmptyState, DataTable } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { createPartySchema, type CreatePartyInput } from "@business-suite/core/client";
import type { PartyWithBalance } from "@business-suite/core";

export function PartiesScreen() {
  const { t } = useTranslation(["parties", "common"]);
  const [search, setSearch] = React.useState("");
  const [modalOpen, setModalOpen] = React.useState(false);
  const queryClient = useQueryClient();

  const { data: parties = [], isLoading } = useQuery({
    queryKey: ["parties", search],
    queryFn: () => window.api.listParties(search || undefined),
  });

  const createMutation = useMutation({
    mutationFn: (input: CreatePartyInput) => window.api.createParty(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["parties"] });
      setModalOpen(false);
    },
  });

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<CreatePartyInput>({
    resolver: zodResolver(createPartySchema),
    defaultValues: { type: "customer", openingBalance: 0 },
  });

  function onOpenChange(open: boolean) {
    setModalOpen(open);
    if (!open) reset({ type: "customer", openingBalance: 0 });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-display text-neutral-900">{t("parties:title")}</h1>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("parties:addParty")}
        </Button>
      </div>

      <div className="max-w-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
          <Input
            placeholder={t("parties:searchPlaceholder")}
            className="ps-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {!isLoading && parties.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t("parties:emptyTitle")}
          description={t("parties:emptyDescription")}
          action={<Button onClick={() => setModalOpen(true)}>{t("parties:addParty")}</Button>}
        />
      ) : (
        <DataTable<PartyWithBalance>
          rows={parties}
          getRowId={(p) => p.id}
          columns={[
            { key: "name", header: t("parties:columns.name"), render: (p) => p.name },
            { key: "phone", header: t("parties:columns.phone"), render: (p) => p.phone ?? "—" },
            {
              key: "balance",
              header: t("parties:columns.balance"),
              align: "end",
              render: (p) => (
                <span className={p.balance >= 0 ? "text-success-600" : "text-danger-600"}>
                  {formatMoney(Math.abs(p.balance))}
                </span>
              ),
            },
          ]}
        />
      )}

      <Modal
        open={modalOpen}
        onOpenChange={onOpenChange}
        title={t("parties:addParty")}
        footer={
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleSubmit((values) => createMutation.mutate(values))}
              isLoading={createMutation.isPending}
            >
              {t("common:save")}
            </Button>
          </>
        }
      >
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((values) => createMutation.mutate(values))}>
          <Input label={t("parties:form.name")} required {...register("name")} error={errors.name?.message} />
          <Input label={t("parties:form.phone")} {...register("phone")} error={errors.phone?.message} />
          <Select
            label={t("parties:form.type")}
            required
            value={watch("type")}
            onValueChange={(value) => setValue("type", value as CreatePartyInput["type"])}
            options={[
              { value: "customer", label: t("parties:form.customer") },
              { value: "supplier", label: t("parties:form.supplier") },
            ]}
          />
          <Input
            label={t("parties:form.openingBalance")}
            type="number"
            step="0.01"
            {...register("openingBalance", { valueAsNumber: true })}
            error={errors.openingBalance?.message}
            hint={t("parties:form.openingBalanceHint")}
          />
        </form>
      </Modal>
    </div>
  );
}
