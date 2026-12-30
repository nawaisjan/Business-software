import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Pencil, Plus } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Modal,
  Select,
  SkeletonList,
  cn,
  useToast,
} from "@business-suite/ui";
import {
  ITEM_LIST_KINDS,
  suggestUnitDecimals,
  type ItemListKind,
  type UpdateStockSettingsInput,
} from "@business-suite/core/client";
import type { Category } from "@business-suite/db";
import { QueryView } from "./QueryStates";
import { useItemList } from "../lib/item-lists";
import { FbrListField } from "./FbrFields";
import { useFbrOn } from "../lib/fbr";
import { useErrorToast } from "../lib/use-error-toast";
import { SaltListCard } from "./SaltListSettings";

/** Any list's row; only categories have a parent. */
type Entry = Pick<Category, "id" | "name" | "archivedAt"> & {
  parentId?: string | null;
  fbrUom?: string | null;
  decimals?: number;
};
const TOP_LEVEL = " top";

/** Settings → Items (plans/research/items-and-stock.md): categories, brands and units, and the formula list while it is on. */
export function ItemListsSection() {
  return (
    <>
      <StockSettingsCard />
      {ITEM_LIST_KINDS.map((kind) => (
        <ItemListCard key={kind} kind={kind} />
      ))}
      <SaltListCard />
    </>
  );
}

/** How selling treats stock, saved as soon as it changes (every till follows it). Batch and expiry is on Settings → Features. */
function StockSettingsCard() {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const save = useMutation({
    mutationFn: (input: UpdateStockSettingsInput) => window.api.updateStockSettings(input),
    onSuccess: (business) => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      toast.success(t(business.stopSaleBelowZero ? "settings:items.stock.on" : "settings:items.stock.off"));
    },
    onError: (e) => showError(e),
  });
  const business = status?.business;
  return (
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <CardTitle>{t("settings:items.stock.title")}</CardTitle>
      </CardHeader>
      <Checkbox
        label={t("settings:items.stock.stopSaleBelowZero")}
        hint={t("settings:items.stock.stopSaleBelowZeroHint")}
        checked={business?.stopSaleBelowZero ?? false}
        disabled={!business || save.isPending}
        onChange={(e) => save.mutate({ stopSaleBelowZero: e.target.checked })}
      />
      <p className="text-caption text-neutral-500">
        {t("settings:items.stock.batchesMoved")}{" "}
        <Link to="/settings/features" className="font-medium text-accent-700 hover:underline">
          {t("settings:nav.features")}
        </Link>
      </p>
    </Card>
  );
}

/** One list: add, rename, archive / restore. Categories show the ones inside them indented. */
function ItemListCard({ kind }: { kind: ItemListKind }) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const query = useItemList(kind);
  const [editing, setEditing] = React.useState<Entry | "new" | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);

  const archive = useMutation({
    mutationFn: (input: { id: string; archived: boolean }) => window.api.archiveItemListEntry({ kind, ...input }),
    onSuccess: (entry, input) => {
      void queryClient.invalidateQueries({ queryKey: [kind] });
      toast.success(t(input.archived ? "settings:items.archivedToast" : "settings:items.restoredToast", { name: entry.name }));
    },
    onError: (e) => showError(e),
  });

  return (
    <Card className="flex flex-col gap-4">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>{t(`settings:items.titles.${kind}`)}</CardTitle>
          <p className="text-caption text-neutral-500">{t(`settings:items.hints.${kind}`)}</p>
        </div>
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => setEditing("new")}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t(`settings:items.add.${kind}`)}
        </Button>
      </CardHeader>
      <QueryView query={query} compact loading={<SkeletonList rows={3} />}>
        {(rows: Entry[]) => {
          const archivedCount = rows.filter((r) => r.archivedAt != null).length;
          const shown = rows.filter((r) => showArchived || r.archivedAt == null);
          // Top-level entries A→Z, each followed by the ones inside it.
          const ordered = shown
            .filter((r) => !r.parentId || !shown.some((p) => p.id === r.parentId))
            .flatMap((r) => [r, ...shown.filter((c) => c.parentId === r.id)]);
          return (
            <>
              {ordered.length === 0 ? (
                <p className="py-2 text-body text-neutral-500">{t(`settings:items.empty.${kind}`)}</p>
              ) : (
                <div className="flex flex-col divide-y divide-neutral-100">
                  {ordered.map((row) => {
                    const archived = row.archivedAt != null;
                    return (
                      <div key={row.id} className={cn("flex items-center justify-between gap-3 py-2", row.parentId && "ps-6")}>
                        <span className={cn("text-body", archived ? "text-neutral-400" : "text-neutral-900")}>
                          {row.parentId && <span className="text-neutral-300">└ </span>}
                          {row.name}
                          {!!row.decimals && (
                            <span className="ms-2 rounded-full bg-accent-50 px-2 py-0.5 text-caption text-accent-700">
                              {t("settings:items.sellsInParts")}
                            </span>
                          )}
                          {archived && (
                            <span className="ms-2 rounded-full bg-neutral-100 px-2 py-0.5 text-caption text-neutral-500">
                              {t("settings:items.archived")}
                            </span>
                          )}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {!archived && (
                            <Button variant="ghost" size="sm" onClick={() => setEditing(row)}>
                              <Pencil className="h-4 w-4" aria-hidden="true" />
                              {t("common:edit")}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={archive.isPending}
                            onClick={() => archive.mutate({ id: row.id, archived: !archived })}
                          >
                            {t(archived ? "settings:items.restore" : "settings:items.archive")}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {archivedCount > 0 && (
                <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowArchived((v) => !v)}>
                  {showArchived ? t("settings:items.hideArchived") : t("settings:items.showArchived", { count: archivedCount })}
                </Button>
              )}
            </>
          );
        }}
      </QueryView>
      <EntryModal kind={kind} entry={editing} all={query.data ?? []} onClose={() => setEditing(null)} />
    </Card>
  );
}

/** Add or rename an entry; a category can also go inside a top-level one. */
function EntryModal({
  kind,
  entry,
  all,
  onClose,
}: {
  kind: ItemListKind;
  entry: Entry | "new" | null;
  all: Entry[];
  onClose: () => void;
}) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const existing = entry && entry !== "new" ? entry : null;
  const [name, setName] = React.useState("");
  const [parentId, setParentId] = React.useState(TOP_LEVEL);
  const [fbrUom, setFbrUom] = React.useState("");
  // Units: decimals a quantity may have; null = still following the name ("Kg" → 3) until picked.
  const [decimals, setDecimals] = React.useState<number | null>(null);
  const shownDecimals = decimals ?? suggestUnitDecimals(name);
  const fbrOn = useFbrOn();

  React.useEffect(() => {
    if (entry) {
      setName(existing?.name ?? "");
      setParentId(existing?.parentId ?? TOP_LEVEL);
      setFbrUom(existing?.fbrUom ?? "");
      setDecimals(existing?.decimals ?? null);
    }
  }, [entry, existing]);

  const save = useMutation({
    mutationFn: () =>
      window.api.saveItemListEntry({
        kind,
        id: existing?.id,
        name,
        ...(kind === "categories" ? { parentId: parentId === TOP_LEVEL ? null : parentId } : {}),
        ...(kind === "units" && fbrOn ? { fbrUom } : {}),
        ...(kind === "units" ? { decimals: shownDecimals } : {}),
      }),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: [kind] });
      toast.success(t("settings:items.saved", { name: saved.name }));
      onClose();
    },
    onError: (e) => showError(e),
  });

  // One level only: a category that holds others stays at the top.
  const hasChildren = !!existing && all.some((r) => r.parentId === existing.id && r.archivedAt == null);
  const parents = all.filter((r) => !r.parentId && r.archivedAt == null && r.id !== existing?.id);
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (name.trim()) save.mutate();
  };

  return (
    <Modal
      open={!!entry}
      onOpenChange={(o) => !o && onClose()}
      title={t(existing ? `settings:items.edit.${kind}` : `settings:items.add.${kind}`)}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancelAction")}
          </Button>
          <Button isLoading={save.isPending} disabled={!name.trim()} onClick={() => submit()}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Input
          label={t("settings:items.name")}
          required
          autoFocus
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {kind === "categories" && (
          <Select
            label={t("settings:items.parent")}
            hint={hasChildren ? t("settings:items.hasChildrenHint") : t("settings:items.parentHint")}
            disabled={hasChildren}
            value={parentId}
            onValueChange={setParentId}
            options={[
              { value: TOP_LEVEL, label: t("settings:items.parentNone") },
              ...parents.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        )}
        {kind === "units" && (
          <Select
            label={t("settings:items.decimals")}
            hint={t("settings:items.decimalsHint")}
            value={String(shownDecimals)}
            onValueChange={(v) => setDecimals(Number(v))}
            options={[0, 1, 2, 3].map((d) => ({ value: String(d), label: t(`settings:items.decimalsOptions.${d}`) }))}
          />
        )}
        {kind === "units" && fbrOn && (
          <FbrListField
            list="units"
            label={t("settings:items.fbrUnit")}
            hint={t("settings:items.fbrUnitHint")}
            value={fbrUom}
            onChange={setFbrUom}
          />
        )}
      </form>
    </Modal>
  );
}
