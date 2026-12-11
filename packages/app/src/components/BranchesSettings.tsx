import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import {
  Building2,
  MapPin,
  Monitor,
  Pencil,
  Plus,
  Store,
  Warehouse as WarehouseIcon,
  XCircle,
  RotateCcw,
  ArrowRightLeft,
} from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  Input,
  Modal,
  SkeletonList,
  cn,
  useToast,
} from "@business-suite/ui";
import {
  createBranchSchema,
  createWarehouseSchema,
  type CreateBranchInput,
  type CreateWarehouseInput,
  type NewBranchItems,
} from "@business-suite/core/client";
import type { BranchSummary, BranchPlace } from "@business-suite/core";
import { QueryView } from "./QueryStates";
import { categoryPath, useItemList } from "../lib/item-lists";
import { MoreMenu } from "./PageHeader";
import { useCan } from "../lib/use-can";
import { useSessionStore } from "../lib/session-store";
import { useErrorToast } from "../lib/use-error-toast";
import { ipcErrorMessage } from "../lib/errors";
import { AddTillModal } from "./AddTillModal";
import { useSyncStatus } from "./ConnectionStatus";

/** A branch change touches the session, lists and reports: refresh everything. */
const useRefreshAll = () => {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries();
};

const RANGE_MODES = ["all", "categories", "none"] as const;

/**
 * "Which items will this branch sell?" when adding one (plans/research/branches.md, B2): every
 * item (default), the items of chosen categories, or none for now. Stock arriving there later
 * (a purchase, stock added) puts an item on sale there too, and each item's page can change it.
 */
function NewBranchItemsField({
  value,
  onChange,
  error,
}: {
  value: NewBranchItems;
  onChange: (value: NewBranchItems) => void;
  error?: string;
}) {
  const { t } = useTranslation("settings");
  const { data: categories = [] } = useItemList("categories");
  const open = categories
    .filter((c) => c.archivedAt == null)
    .map((c) => ({ id: c.id, label: categoryPath(c, categories) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const chosen = value.mode === "categories" ? value.categoryIds : [];
  const toggle = (id: string, on: boolean) =>
    onChange({ mode: "categories", categoryIds: on ? [...chosen, id] : chosen.filter((c) => c !== id) });
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-body font-medium text-neutral-900">{t("branches.form.items")}</legend>
      <div role="radiogroup" aria-label={t("branches.form.items")} className="flex flex-col gap-2">
        {RANGE_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={value.mode === mode}
            disabled={mode === "categories" && open.length === 0}
            onClick={() => onChange(mode === "categories" ? { mode, categoryIds: chosen } : { mode })}
            className={cn(
              "flex flex-col rounded-lg border px-3 py-2 text-start disabled:opacity-50",
              value.mode === mode ? "border-accent-600 bg-accent-50" : "border-neutral-200 hover:bg-neutral-50",
            )}
          >
            <span className="text-body font-medium text-neutral-900">{t(`branches.form.itemsMode.${mode}`)}</span>
            <span className="text-caption text-neutral-500">{t(`branches.form.itemsHint.${mode}`)}</span>
          </button>
        ))}
      </div>
      {value.mode === "categories" && (
        <div className="max-h-48 overflow-y-auto rounded-lg border border-neutral-200 p-3">
          <div className="flex flex-col gap-2">
            {open.map((c) => (
              <Checkbox
                key={c.id}
                label={c.label}
                checked={chosen.includes(c.id)}
                onChange={(e) => toggle(c.id, e.target.checked)}
              />
            ))}
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-caption text-danger-600">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/**
 * Add a branch, or edit one's name, address and phone (printed on its bills). Adding the second
 * branch also asks for a clear name for the first one ("Main Branch" → "Lahore – Anarkali").
 */
function BranchModal({
  open,
  branch,
  main,
  onClose,
}: {
  open: boolean;
  branch: BranchSummary | null;
  main: BranchSummary | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["settings", "common"]);
  const toast = useToast();
  const showError = useErrorToast();
  const refreshAll = useRefreshAll();
  const askMainName = !branch && main != null;
  const { register, handleSubmit, reset, formState } = useForm<CreateBranchInput>({ resolver: zodResolver(createBranchSchema) });
  const [range, setRange] = React.useState<NewBranchItems>({ mode: "all" });
  const [rangeError, setRangeError] = React.useState<string>();
  // Filled once each time it opens (a background refresh of the branches mustn't wipe what's typed).
  React.useEffect(() => {
    if (!open) return;
    setRange({ mode: "all" });
    setRangeError(undefined);
    reset(
      branch
        ? { name: branch.name, address: branch.address ?? "", phone: branch.phone ?? "" }
        : { name: "", address: "", phone: "", mainName: main?.name },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, branch?.id]);

  const mutation = useMutation({
    mutationFn: ({ mainName, ...v }: CreateBranchInput) =>
      branch ? window.api.updateBranch({ ...v, id: branch.id }) : window.api.createBranch({ ...v, mainName, items: range }),
    onSuccess: (saved) => {
      refreshAll();
      toast.success(t(branch ? "settings:branches.toast.saved" : "settings:branches.toast.added", { name: saved.name }));
      onClose();
    },
    onError: (e) => showError(e),
  });
  const submit = handleSubmit((v) => {
    if (range.mode === "categories" && !range.categoryIds.length) return setRangeError(t("settings:branches.form.itemsNone"));
    mutation.mutate(v);
  });

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={branch ? t("settings:branches.form.editTitle", { name: branch.name }) : t("settings:branches.form.addTitle")}
      description={branch ? undefined : t("settings:branches.form.addHint")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={submit} isLoading={mutation.isPending}>
            {branch ? t("common:save") : t("settings:branches.form.add")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Input
          label={t("settings:branches.form.name")}
          placeholder={t("settings:branches.form.namePlaceholder")}
          required
          maxLength={60}
          {...register("name")}
          error={formState.errors.name?.message}
        />
        <Input
          label={t("settings:branches.form.address")}
          maxLength={200}
          {...register("address")}
          error={formState.errors.address?.message}
        />
        <Input
          label={t("settings:branches.form.phone")}
          maxLength={30}
          {...register("phone")}
          error={formState.errors.phone?.message}
        />
        {askMainName && (
          <Input
            label={t("settings:branches.form.mainName")}
            hint={t("settings:branches.form.mainNameHint")}
            maxLength={60}
            {...register("mainName")}
            error={formState.errors.mainName?.message}
          />
        )}
        {!branch && (
          <NewBranchItemsField
            value={range}
            onChange={(next) => {
              setRange(next);
              setRangeError(undefined);
            }}
            error={rangeError}
          />
        )}
      </form>
    </Modal>
  );
}

/** Add a godown to a branch, or rename one (the shop can be renamed too). */
function PlaceModal({
  open,
  branch,
  place,
  onClose,
}: {
  open: boolean;
  branch: BranchSummary;
  place: BranchPlace | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["settings", "common"]);
  const toast = useToast();
  const showError = useErrorToast();
  const refreshAll = useRefreshAll();
  const { register, handleSubmit, reset, formState } = useForm<CreateWarehouseInput>({
    resolver: zodResolver(createWarehouseSchema),
  });
  React.useEffect(() => {
    if (open) reset({ branchId: branch.id, name: place?.name ?? "", address: place?.address ?? "" });
  }, [open, branch, place, reset]);
  const mutation = useMutation({
    mutationFn: (v: CreateWarehouseInput) =>
      place ? window.api.updateWarehouse({ id: place.id, name: v.name, address: v.address }) : window.api.createWarehouse(v),
    onSuccess: (saved) => {
      refreshAll();
      toast.success(t(place ? "settings:branches.toast.placeSaved" : "settings:branches.toast.placeAdded", { name: saved.name }));
      onClose();
    },
    onError: (e) => showError(e),
  });
  const submit = handleSubmit((v) => mutation.mutate(v));
  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={
        place
          ? t("settings:branches.place.editTitle", { name: place.name })
          : t("settings:branches.place.addTitle", { branch: branch.name })
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={submit} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Input
          label={t("settings:branches.place.name")}
          placeholder={t("settings:branches.place.namePlaceholder")}
          required
          maxLength={60}
          {...register("name")}
          error={formState.errors.name?.message}
        />
        <Input
          label={t("settings:branches.form.address")}
          maxLength={200}
          {...register("address")}
          error={formState.errors.address?.message}
        />
      </form>
    </Modal>
  );
}

/** One confirm dialog for every branch action that needs it; shows the refusal in plain words. */
function ActionDialog({
  action,
  onClose,
}: {
  action: {
    title: string;
    description: string;
    confirmLabel: string;
    tone?: "danger";
    run: () => Promise<unknown>;
    done: string;
  } | null;
  onClose: () => void;
}) {
  const { t } = useTranslation("common");
  const toast = useToast();
  const refreshAll = useRefreshAll();
  const mutation = useMutation({
    mutationFn: () => action!.run(),
    onSuccess: () => {
      refreshAll();
      toast.success(action!.done);
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open={action != null}
      onOpenChange={(o) => {
        if (!o) {
          mutation.reset();
          onClose();
        }
      }}
      title={action?.title ?? ""}
      description={action?.description}
      confirmLabel={action?.confirmLabel ?? ""}
      cancelLabel={t("cancel")}
      tone={action?.tone}
      onConfirm={() => mutation.mutate()}
      error={mutation.error ? ipcErrorMessage(mutation.error) : null}
      isLoading={mutation.isPending}
    />
  );
}

type Action = React.ComponentProps<typeof ActionDialog>["action"];

function BranchCard({
  branch,
  open,
  thisDevice,
  canManageAll,
  onEdit,
  onAddPlace,
  onEditPlace,
  onAction,
}: {
  branch: BranchSummary;
  open: BranchSummary[];
  thisDevice: string | null;
  canManageAll: boolean;
  onEdit: () => void;
  onAddPlace: () => void;
  onEditPlace: (place: BranchPlace) => void;
  onAction: (action: Action) => void;
}) {
  const { t } = useTranslation("settings");
  const me = useSessionStore((s) => s.user);
  const canManagePlaces = useCan("warehouses.manage") && (canManageAll || me?.branchId === branch.id);
  // New tills join a shop that is online (a till that went online, or the browser), with a code (B5).
  const syncMode = useSyncStatus().data?.mode;
  const online = syncMode === "online" || syncMode === "browser";
  const [addingTill, setAddingTill] = React.useState(false);
  const places = branch.places.filter((p) => p.archivedAt == null);
  const closedPlaces = branch.places.filter((p) => p.archivedAt != null);
  const others = open.filter((b) => b.id !== branch.id);

  return (
    <Card className="flex flex-col gap-4" aria-label={branch.name}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 rounded-lg bg-accent-50 p-2 text-accent-600">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-heading font-semibold text-neutral-900">{branch.name}</h3>
              {branch.isMain && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-micro font-medium text-neutral-600">
                  {t("branches.main")}
                </span>
              )}
            </div>
            <p className="text-caption text-neutral-500">
              {[branch.address, branch.phone].filter(Boolean).join(" · ") || t("branches.noAddress")}
            </p>
          </div>
        </div>
        {canManageAll && (
          <MoreMenu
            quiet
            label={t("branches.actionsFor", { name: branch.name })}
            items={[
              { label: t("branches.edit"), icon: Pencil, onSelect: onEdit },
              open.length > 1 && {
                label: t("branches.close"),
                icon: XCircle,
                onSelect: () =>
                  onAction({
                    title: t("branches.closeDialog.title", { name: branch.name }),
                    description: t("branches.closeDialog.description"),
                    confirmLabel: t("branches.close"),
                    tone: "danger",
                    run: () => window.api.closeBranch({ id: branch.id, closed: true }),
                    done: t("branches.toast.closed", { name: branch.name }),
                  }),
              },
            ]}
          />
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <section className="flex flex-col gap-2" aria-label={t("branches.places")}>
          <h4 className="text-micro font-semibold uppercase tracking-wide text-neutral-500">{t("branches.places")}</h4>
          <ul className="flex flex-col gap-1">
            {places.map((place) => (
              <li
                key={place.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {place.kind === "shop" ? (
                    <Store className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                  ) : (
                    <WarehouseIcon className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-body text-neutral-900">{place.name}</div>
                    <div className="text-caption text-neutral-500">
                      {place.kind === "shop" ? t("branches.shopHint") : t("branches.godown")}
                    </div>
                  </div>
                </div>
                {canManagePlaces && (
                  <MoreMenu
                    quiet
                    label={t("branches.actionsFor", { name: place.name })}
                    items={[
                      { label: t("branches.rename"), icon: Pencil, onSelect: () => onEditPlace(place) },
                      place.kind === "godown" && {
                        label: t("branches.place.close"),
                        icon: XCircle,
                        onSelect: () =>
                          onAction({
                            title: t("branches.place.closeTitle", { name: place.name }),
                            description: t("branches.place.closeDescription"),
                            confirmLabel: t("branches.place.close"),
                            tone: "danger",
                            run: () => window.api.closeWarehouse({ id: place.id, closed: true }),
                            done: t("branches.toast.placeClosed", { name: place.name }),
                          }),
                      },
                    ]}
                  />
                )}
              </li>
            ))}
          </ul>
          {canManagePlaces && (
            <Button variant="ghost" size="sm" className="self-start" onClick={onAddPlace}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("branches.place.add")}
            </Button>
          )}
          {closedPlaces.length > 0 && canManagePlaces && (
            <ul className="flex flex-col gap-1" aria-label={t("branches.place.closedList")}>
              {closedPlaces.map((place) => (
                <li key={place.id} className="flex items-center justify-between gap-2 px-3 text-caption text-neutral-500">
                  <span className="truncate">{t("branches.place.closedName", { name: place.name })}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      onAction({
                        title: t("branches.place.reopenTitle", { name: place.name }),
                        description: t("branches.place.reopenDescription"),
                        confirmLabel: t("branches.reopen"),
                        run: () => window.api.closeWarehouse({ id: place.id, closed: false }),
                        done: t("branches.toast.placeReopened", { name: place.name }),
                      })
                    }
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    {t("branches.reopen")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-2" aria-label={t("branches.tills")}>
          <h4 className="text-micro font-semibold uppercase tracking-wide text-neutral-500">{t("branches.tills")}</h4>
          {branch.tills.length === 0 ? (
            <p className="text-caption text-neutral-500">{t("branches.noTills")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {branch.tills.map((till) => (
                <li
                  key={till.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Monitor className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="truncate text-body text-neutral-900">
                        {till.name} <span className="text-neutral-500">({till.code})</span>
                      </div>
                      {till.id === thisDevice && (
                        <div className="text-caption font-medium text-accent-700">{t("branches.thisDevice")}</div>
                      )}
                    </div>
                  </div>
                  {canManageAll && others.length > 0 && (
                    <MoreMenu
                      quiet
                      label={t("branches.actionsFor", { name: till.name })}
                      items={others.map((to) => ({
                        label: t("branches.moveTill", { branch: to.name }),
                        icon: ArrowRightLeft,
                        onSelect: () =>
                          onAction({
                            title: t("branches.moveDialog.title", { till: till.name, branch: to.name }),
                            description: t("branches.moveDialog.description", { branch: to.name }),
                            confirmLabel: t("branches.moveDialog.confirm"),
                            run: () => window.api.setDeviceBranch({ deviceId: till.id, branchId: to.id }),
                            done: t("branches.toast.moved", { till: till.name, branch: to.name }),
                          }),
                      }))}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {online && canManageAll && branch.archivedAt == null && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setAddingTill(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("branches.addTill.button")}
            </Button>
          )}
          <AddTillModal branch={addingTill ? branch : null} onClose={() => setAddingTill(false)} />
        </section>

        <section className="flex flex-col gap-2" aria-label={t("branches.staff")}>
          <h4 className="text-micro font-semibold uppercase tracking-wide text-neutral-500">{t("branches.staff")}</h4>
          {branch.staff.length === 0 ? (
            <p className="text-caption text-neutral-500">{t("branches.noStaff")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {branch.staff.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-2 px-1 text-body text-neutral-900">
                  <span className="truncate">{u.name}</span>
                  <span className="shrink-0 text-caption text-neutral-500">{t(`staff.roleLabels.${u.role}`)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-caption text-neutral-500">{t("branches.staffHint")}</p>
        </section>
      </div>
    </Card>
  );
}

/**
 * Settings → Branches (plans/research/branches.md): each branch with its shop and godowns, tills and
 * staff. Items, customers, suppliers and prices are shared by every branch.
 */
export function BranchesSection() {
  const { t } = useTranslation("settings");
  const me = useSessionStore((s) => s.user);
  const canManageAll = useCan("warehouses.manage") && !me?.branchId;
  const branchesQuery = useQuery({ queryKey: ["branches"], queryFn: () => window.api.listBranches() });
  const statusQuery = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const [editing, setEditing] = React.useState<BranchSummary | "new" | null>(null);
  const [placeFor, setPlaceFor] = React.useState<{ branch: BranchSummary; place: BranchPlace | null } | null>(null);
  const [action, setAction] = React.useState<Action>(null);

  return (
    <>
      <QueryView query={branchesQuery} loading={<SkeletonList rows={3} />}>
        {(branches) => {
          const open = branches.filter((b) => b.archivedAt == null);
          const closed = branches.filter((b) => b.archivedAt != null);
          return (
            <div className="flex flex-col gap-4">
              <Card className="flex flex-col gap-2">
                <CardHeader>
                  <CardTitle>{t("branches.title")}</CardTitle>
                  {canManageAll && (
                    <Button size="sm" onClick={() => setEditing("new")}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      {t("branches.add")}
                    </Button>
                  )}
                </CardHeader>
                <p className="flex items-start gap-2 text-body text-neutral-600">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                  {open.length > 1 ? t("branches.intro") : t("branches.introOne")}
                </p>
              </Card>
              {open.map((branch) => (
                <BranchCard
                  key={branch.id}
                  branch={branch}
                  open={open}
                  thisDevice={statusQuery.data?.deviceId ?? null}
                  canManageAll={canManageAll}
                  onEdit={() => setEditing(branch)}
                  onAddPlace={() => setPlaceFor({ branch, place: null })}
                  onEditPlace={(place) => setPlaceFor({ branch, place })}
                  onAction={setAction}
                />
              ))}
              {closed.length > 0 && (
                <details className="rounded-xl border border-neutral-200 bg-white px-4 py-3">
                  <summary className="cursor-pointer text-body font-medium text-neutral-700">
                    {t("branches.closedList", { count: closed.length })}
                  </summary>
                  <ul className="mt-2 flex flex-col divide-y divide-neutral-100">
                    {closed.map((branch) => (
                      <li key={branch.id} className="flex items-center justify-between gap-2 py-2">
                        <span className="text-body text-neutral-700">{branch.name}</span>
                        {canManageAll && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setAction({
                                title: t("branches.reopenDialog.title", { name: branch.name }),
                                description: t("branches.reopenDialog.description"),
                                confirmLabel: t("branches.reopen"),
                                run: () => window.api.closeBranch({ id: branch.id, closed: false }),
                                done: t("branches.toast.reopened", { name: branch.name }),
                              })
                            }
                          >
                            <RotateCcw className="h-4 w-4" aria-hidden="true" />
                            {t("branches.reopen")}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          );
        }}
      </QueryView>
      <BranchModal
        open={editing != null}
        branch={editing === "new" ? null : editing}
        main={
          editing === "new" && branchesQuery.data?.filter((b) => b.archivedAt == null).length === 1
            ? branchesQuery.data[0]!
            : null
        }
        onClose={() => setEditing(null)}
      />
      {placeFor && <PlaceModal open branch={placeFor.branch} place={placeFor.place} onClose={() => setPlaceFor(null)} />}
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </>
  );
}
