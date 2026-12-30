import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import type { BusinessImage, BusinessProfile } from "@business-suite/core";
import { LogoPicker, pickLogo, type LogoPickerProps } from "../components/LogoPicker";
import { dataUrlToBase64 } from "../lib/image";
import { useBusinessImage } from "../lib/use-print-business";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import {
  Bell,
  BookOpen,
  Building2,
  ChevronRight,
  Cloud,
  DatabaseBackup,
  History,
  Monitor,
  Package,
  ToggleRight,
  Landmark,
  Percent,
  Receipt,
  Save,
  Store,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  Input,
  Textarea,
  Select,
  Card,
  CardHeader,
  CardTitle,
  Skeleton,
  SkeletonCard,
  ConfirmDialog,
  cn,
  useToast,
} from "@business-suite/ui";
import {
  updateBusinessProfileSchema,
  type UpdateBusinessProfileInput,
  hasPermission,
  type Permission,
} from "@business-suite/core/client";
import { LANGUAGE_OPTIONS, PRINTER_OPTIONS } from "../lib/options";
import { ActivityLogCard } from "../components/ActivityLogCard";
import { ItemListsSection } from "../components/ItemListsSettings";
import { FeaturesSection } from "../components/FeaturesSettings";
import { ShopTypeCard } from "../components/ShopTypeSettings";
import { BranchesSection } from "../components/BranchesSettings";
import { StaffSection } from "../components/StaffSettings";
import { useCan } from "../lib/use-can";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useErrorToast } from "../lib/use-error-toast";
import { QueryView } from "../components/QueryStates";
import { numberField } from "../lib/form-number";
import { DeviceSettingsCard } from "../components/DeviceSettingsCard";
import { BillSettingsCard } from "../components/BillSettingsCard";
import { TaxSettingsCard } from "../components/TaxSettingsCard";
import { FbrSettingsCard } from "../components/FbrSettingsCard";
import { BooksSettingsCard } from "../components/BooksSettingsCard";
import { AlertSettingsCard } from "../components/AlertSettingsCard";
import { BackupCard } from "../components/BackupCard";
import { OnlineCard } from "../components/OnlineCard";
import { useSessionStore } from "../lib/session-store";
import { useHost } from "../lib/host";
import { usePageTitle, useReportBack } from "../lib/page-bar";
import { UnsavedChangesProvider, useReportUnsaved, useUnsavedTracker } from "../lib/unsaved-changes";

/** January to December in the app's language. */
function monthOptions(language: string) {
  const format = new Intl.DateTimeFormat(language, { month: "long" });
  return Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: format.format(new Date(2026, i, 1)) }));
}

/** The profile form's values from the saved business (empty strings for unset details). */
function profileFormValues(business: BusinessProfile): UpdateBusinessProfileInput {
  return {
    name: business.name,
    language: business.language,
    currency: business.currency,
    printerPreference: business.printerPreference,
    phone: business.phone ?? "",
    address: business.address ?? "",
    ntn: business.ntn ?? "",
    defaultCreditDays: business.defaultCreditDays,
    financialYearStartMonth: business.financialYearStartMonth,
    paymentDetails: business.paymentDetails ?? "",
  };
}

/**
 * One of the shop's pictures, saved as soon as it's picked or removed: the logo (invoices and
 * receipts) or the payment QR (statements).
 */
function ShopImageField({ kind, exists, texts }: { kind: BusinessImage; exists: boolean } & Pick<LogoPickerProps, "texts">) {
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const image = useBusinessImage(kind, exists);
  const mutation = useMutation({
    mutationFn: async (action: "pick" | "remove") => {
      if (action === "remove") return window.api.setBusinessImage(kind, null);
      const dataUrl = await pickLogo();
      return dataUrl ? window.api.setBusinessImage(kind, dataUrlToBase64(dataUrl)) : null;
    },
    onSuccess: (updated) => {
      if (!updated) return; // picker cancelled
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      void queryClient.invalidateQueries({ queryKey: ["business-image", kind] });
    },
    onError: (e) => showError(e),
  });
  return (
    <LogoPicker
      value={image}
      onPick={() => mutation.mutate("pick")}
      onRemove={() => mutation.mutate("remove")}
      isBusy={mutation.isPending}
      texts={texts}
    />
  );
}

/** Settings → Business profile: name, contact, tax numbers, logo, payment details. */
function ProfileSection() {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const onboardingQuery = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const business = onboardingQuery.data?.business;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<UpdateBusinessProfileInput>({
    resolver: zodResolver(updateBusinessProfileSchema),
    values: business ? profileFormValues(business) : undefined,
  });

  const saveMutation = useMutation({
    mutationFn: (input: UpdateBusinessProfileInput) => window.api.updateBusinessProfile(input),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      reset(profileFormValues(updated));
      toast.success(t("settings:toast.settingsSaved"));
    },
    onError: (e) => showError(e),
  });
  useReportUnsaved(isDirty);
  const canSetStart = useCan("accounting.manage");

  return (
    <QueryView
      query={onboardingQuery}
      loading={
        <Card className="flex flex-col gap-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-10 w-full" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
          <Skeleton className="h-10 w-full" />
        </Card>
      }
    >
      {() =>
        business && (
          <Card className="flex flex-col gap-4">
            <CardHeader>
              <CardTitle>{t("settings:businessProfile.title")}</CardTitle>
            </CardHeader>
            <form className="flex flex-col gap-4" onSubmit={handleSubmit((values) => saveMutation.mutate(values))}>
              <Input
                label={t("settings:businessProfile.businessName")}
                required
                {...register("name")}
                error={errors.name?.message}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Select
                  label={t("settings:businessProfile.language")}
                  required
                  value={watch("language")}
                  onValueChange={(value) =>
                    setValue("language", value as UpdateBusinessProfileInput["language"], { shouldDirty: true })
                  }
                  options={LANGUAGE_OPTIONS}
                />
                <Input
                  label={t("settings:businessProfile.currency")}
                  required
                  {...register("currency")}
                  error={errors.currency?.message}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label={t("onboarding:details.phone")}
                  type="tel"
                  maxLength={30}
                  {...register("phone")}
                  error={errors.phone?.message}
                />
                <Input
                  label={t("onboarding:details.ntn")}
                  maxLength={20}
                  hint={t("onboarding:details.ntnHint")}
                  {...register("ntn")}
                  error={errors.ntn?.message}
                />
              </div>
              <Input
                label={t("onboarding:details.address")}
                maxLength={200}
                {...register("address")}
                error={errors.address?.message}
              />
              <ShopImageField kind="logo" exists={business.hasLogo} />
              <Select
                label={t("settings:businessProfile.printerDefault")}
                required
                value={watch("printerPreference")}
                onValueChange={(value) =>
                  setValue("printerPreference", value as UpdateBusinessProfileInput["printerPreference"], {
                    shouldDirty: true,
                  })
                }
                options={PRINTER_OPTIONS}
              />
              <Input
                label={t("settings:businessProfile.defaultCreditDays")}
                required
                type="number"
                min={0}
                max={365}
                step={1}
                hint={t("settings:businessProfile.defaultCreditDaysHint")}
                {...register("defaultCreditDays", numberField)}
                error={errors.defaultCreditDays?.message}
                className="w-40"
              />
              <Select
                label={t("settings:businessProfile.financialYearStart")}
                hint={t("settings:businessProfile.financialYearStartHint")}
                value={String(watch("financialYearStartMonth"))}
                onValueChange={(value) => setValue("financialYearStartMonth", Number(value), { shouldDirty: true })}
                options={monthOptions(i18n.language)}
              />
              {canSetStart && (
                <p className="text-body text-neutral-600">
                  {t("settings:businessProfile.startingBalancesHint")}{" "}
                  <Link to="/starting-balances" className="font-medium text-accent-600 hover:text-accent-700 hover:underline">
                    {t("settings:businessProfile.startingBalancesLink")}
                  </Link>
                </p>
              )}
              <Textarea
                label={t("settings:businessProfile.paymentDetails")}
                rows={3}
                maxLength={255}
                placeholder={t("settings:businessProfile.paymentDetailsPlaceholder")}
                hint={t("settings:businessProfile.paymentDetailsHint")}
                {...register("paymentDetails")}
                error={errors.paymentDetails?.message}
              />
              <ShopImageField
                kind="paymentQr"
                exists={business.hasPaymentQr}
                texts={{
                  label: t("settings:businessProfile.paymentQr"),
                  alt: t("settings:businessProfile.paymentQrAlt"),
                  add: t("settings:businessProfile.addPaymentQr"),
                  change: t("settings:businessProfile.changePaymentQr"),
                  remove: t("settings:businessProfile.removePaymentQr"),
                  hint: t("settings:businessProfile.paymentQrHint"),
                }}
              />
              <div className="flex justify-end">
                <Button type="submit" disabled={!isDirty} isLoading={saveMutation.isPending}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {t("settings:businessProfile.saveChanges")}
                </Button>
              </div>
            </form>
          </Card>
        )
      }
    </QueryView>
  );
}

type SectionId =
  | "profile"
  | "staff"
  | "branches"
  | "items"
  | "features"
  | "bills"
  | "tax"
  | "fbr"
  | "books"
  | "notifications"
  | "computer"
  | "online"
  | "backup"
  | "activity";
interface Section {
  id: SectionId;
  group: "shop" | "money" | "app" | "records";
  permission?: Permission;
  desktopOnly?: boolean;
  /** Phones: beside its name in the list. */
  icon: LucideIcon;
}
/** The side list, in order of use (plans/research/settings.md); each section has its own address. */
const SECTIONS: Section[] = [
  { id: "profile", group: "shop", icon: Store },
  { id: "staff", group: "shop", icon: Users },
  { id: "branches", group: "shop", icon: Building2 },
  { id: "items", group: "shop", icon: Package, permission: "items.manage" },
  { id: "features", group: "shop", icon: ToggleRight, permission: "settings.manage" },
  { id: "bills", group: "money", icon: Receipt },
  { id: "tax", group: "money", icon: Percent },
  { id: "fbr", group: "money", icon: Landmark, permission: "fbr.manage" },
  { id: "books", group: "money", icon: BookOpen, permission: "accounting.manage" },
  { id: "notifications", group: "app", icon: Bell },
  { id: "computer", group: "app", icon: Monitor, desktopOnly: true },
  { id: "online", group: "app", icon: Cloud, desktopOnly: true },
  { id: "backup", group: "app", icon: DatabaseBackup, desktopOnly: true },
  { id: "activity", group: "records", icon: History, permission: "audit.view" },
];

/**
 * Settings: a side list of sections (Shopify/Stripe style); one section on screen at a time.
 * On phones the list comes first and a section opens on its own with a way back.
 */
export function SettingsScreen() {
  const { t } = useTranslation("settings");
  const { section: param } = useParams();
  const navigate = useNavigate();
  const role = useSessionStore((s) => s.user?.role);
  const { kind } = useHost();
  const { report, hasUnsaved } = useUnsavedTracker();
  const [leaveTo, setLeaveTo] = React.useState<string | null>(null);
  // Phones: a section is a page of its own, its name and the way back in the top bar.
  usePageTitle(param ? t(`nav.${param}`) : t("title"));
  useReportBack(
    param
      ? {
          label: t("title"),
          onClick: () => (hasUnsaved() ? setLeaveTo("/settings") : navigate("/settings")),
        }
      : undefined,
  );
  const onboardingQuery = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const business = onboardingQuery.data?.business;

  const sections = SECTIONS.filter(
    (s) => (!s.permission || hasPermission(role, s.permission)) && (!s.desktopOnly || kind === "desktop"),
  );
  if (param === "warehouses") return <Navigate to="/settings/branches" replace />;
  const active = sections.find((s) => s.id === (param ?? "profile"));
  if (!active) return <Navigate to="/settings" replace />;
  const groups = [...new Set(sections.map((s) => s.group))];

  const withBusiness = (render: (b: BusinessProfile) => React.ReactNode) => (
    <QueryView query={onboardingQuery} loading={<SkeletonCard />}>
      {() => business && render(business)}
    </QueryView>
  );
  const content: Record<SectionId, () => React.ReactNode> = {
    profile: () => (
      <>
        <ProfileSection />
        <ShopTypeCard />
      </>
    ),
    staff: () => <StaffSection />,
    branches: () => <BranchesSection />,
    items: () => <ItemListsSection />,
    features: () => <FeaturesSection />,
    bills: () => withBusiness((b) => <BillSettingsCard business={b} />),
    tax: () => withBusiness((b) => <TaxSettingsCard business={b} />),
    fbr: () => withBusiness((b) => <FbrSettingsCard business={b} />),
    books: () => withBusiness((b) => <BooksSettingsCard business={b} />),
    notifications: () => withBusiness((b) => <AlertSettingsCard business={b} />),
    computer: () => <DeviceSettingsCard />,
    online: () => <OnlineCard />,
    backup: () => <BackupCard />,
    activity: () => <ActivityLogCard />,
  };

  const go = (e: React.MouseEvent, to: string) => {
    if (!hasUnsaved()) return;
    e.preventDefault();
    setLeaveTo(to);
  };

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-headline text-neutral-900 max-md:hidden">{t("title")}</h1>
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav
          aria-label={t("title")}
          className={cn("flex shrink-0 flex-col gap-4 md:sticky md:top-0 md:w-60", param && "max-md:hidden")}
        >
          {groups.map((group) => (
            <div key={group} className="flex flex-col gap-0.5 max-md:gap-0">
              <p className="px-3 pb-1 text-micro font-semibold uppercase tracking-wide text-neutral-500 max-md:px-1 max-md:pb-2">
                {t(`nav.groups.${group}`)}
              </p>
              {/* Phones: each group a card of rows, as on More. */}
              <div className="contents max-md:flex max-md:flex-col max-md:divide-y max-md:divide-neutral-100 max-md:overflow-hidden max-md:rounded-2xl max-md:border max-md:border-neutral-200 max-md:bg-white">
                {sections
                  .filter((s) => s.group === group)
                  .map((s) => {
                    const to = `/settings/${s.id}`;
                    return (
                      <Link
                        key={s.id}
                        to={to}
                        onClick={(e) => go(e, to)}
                        aria-current={s.id === active.id ? "page" : undefined}
                        className={cn(
                          "flex flex-col rounded-lg px-3 py-2 text-body text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900 max-md:min-h-14 max-md:flex-row max-md:items-center max-md:gap-3 max-md:rounded-none max-md:px-4 max-md:text-neutral-900",
                          s.id === active.id &&
                            "bg-white font-medium text-neutral-900 shadow-sm ring-1 ring-neutral-200 hover:bg-white max-md:font-normal max-md:shadow-none max-md:ring-0",
                        )}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-50 text-accent-700 md:hidden">
                          <s.icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          {t(`nav.${s.id}`)}
                          {s.id === "computer" && (
                            <span className="text-caption font-normal text-neutral-500">{t("nav.computerHint")}</span>
                          )}
                        </span>
                        <ChevronRight className="h-5 w-5 shrink-0 text-neutral-400 md:hidden rtl:rotate-180" aria-hidden="true" />
                      </Link>
                    );
                  })}
              </div>
            </div>
          ))}
        </nav>
        <section className={cn("flex min-w-0 flex-1 flex-col gap-4", !param && "max-md:hidden")}>
          <UnsavedChangesProvider value={report}>
            <React.Fragment key={active.id}>{content[active.id]()}</React.Fragment>
          </UnsavedChangesProvider>
        </section>
      </div>
      <ConfirmDialog
        open={leaveTo != null}
        onOpenChange={(open) => !open && setLeaveTo(null)}
        title={t("nav.unsaved.title")}
        description={t("nav.unsaved.description")}
        confirmLabel={t("nav.unsaved.leave")}
        cancelLabel={t("nav.unsaved.stay")}
        tone="danger"
        onConfirm={() => {
          const to = leaveTo;
          setLeaveTo(null);
          if (to) navigate(to);
        }}
      />
    </div>
  );
}
