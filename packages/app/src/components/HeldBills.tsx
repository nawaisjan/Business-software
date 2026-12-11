import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { PauseCircle, ListRestart, Trash2 } from "lucide-react";
import { Button, ConfirmDialog, Drawer, EmptyState, Kbd, SkeletonList, useToast } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { HeldBillSummary, HeldScreen } from "@business-suite/core";
import { useDraftStore } from "../lib/draft-store";
import { useHotkey } from "../lib/use-hotkey";
import { useErrorToast } from "../lib/use-error-toast";
import { ipcErrorMessage } from "../lib/errors";
import { QueryView } from "./QueryStates";
import { formatTimeLabel } from "../lib/date-range";

/** What's on the screen's cart right now; null when it's empty. */
export interface CartSummary {
  itemCount: number;
  /** Paisa. */
  total: number;
  partyName: string | null;
}

/** The screen's draft values (its cart) — what a held bill stores. */
function snapshot(screen: HeldScreen): Record<string, unknown> {
  const prefix = `${screen}.`;
  return Object.fromEntries(Object.entries(useDraftStore.getState().values).filter(([k]) => k.startsWith(prefix)));
}

/** Puts a held bill's values back as the screen's cart. */
function restore(screen: HeldScreen, data: Record<string, unknown>) {
  const drafts = useDraftStore.getState();
  drafts.clear(screen);
  for (const [key, value] of Object.entries(data)) drafts.setValue(key, value);
}

/**
 * Hold (F6) the current cart to serve the next customer, and resume held bills (F7) —
 * the till's open tickets (plans/research/held-bills.md). Shared by POS and Sale.
 */
export function HeldBills({
  screen,
  cart,
  holdBlockedReason,
}: {
  screen: HeldScreen;
  cart: CartSummary | null;
  /** Why this cart can't be held right now (e.g. it's an edit of a posted sale). */
  holdBlockedReason?: string;
}) {
  const { t } = useTranslation("sales");
  const toast = useToast();
  const showError = useErrorToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [discarding, setDiscarding] = React.useState<HeldBillSummary | null>(null);
  const queryKey = ["held-bills", screen];
  const query = useQuery({
    queryKey,
    queryFn: () => window.api.listHeldBills(screen),
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey });

  /** Parks the current cart and clears the screen; returns the held bill. */
  const holdCurrent = async (summary: CartSummary) => {
    const held = await window.api.holdBill({
      screen,
      ...summary,
      data: snapshot(screen),
    });
    useDraftStore.getState().clear(screen);
    return held;
  };

  const hold = useMutation({
    mutationFn: holdCurrent,
    onSuccess: (held) => {
      refresh();
      toast.success(t("held.heldToast", { amount: formatMoney(held.total) }), {
        action: {
          label: t("common:undo"),
          onClick: () =>
            void window.api
              .takeHeldBill(held.id)
              .then(({ data }) => {
                restore(screen, data);
                refresh();
              })
              .catch((e: unknown) => showError(e, t("common:feedback.undoFailed"))),
        },
      });
    },
    onError: (e) => showError(e),
  });

  const resume = useMutation({
    mutationFn: async (bill: HeldBillSummary) => {
      // Never lose the open cart: it's held first, then swapped for the chosen bill.
      const swapped = cart ? await holdCurrent(cart) : null;
      const { data } = await window.api.takeHeldBill(bill.id);
      restore(screen, data);
      return swapped;
    },
    onSuccess: (swapped) => {
      refresh();
      setOpen(false);
      if (swapped) toast.info(t("held.swappedToast"));
    },
    onError: (e) => {
      refresh();
      showError(e, t("held.resumeFailed"));
    },
  });

  const discard = useMutation({
    mutationFn: (bill: HeldBillSummary) => window.api.discardHeldBill(bill.id),
    onSuccess: () => {
      refresh();
      setDiscarding(null);
    },
  });

  const holdNow = () => {
    if (cart && !holdBlockedReason && !hold.isPending) hold.mutate(cart);
    else if (cart && holdBlockedReason) toast.info(holdBlockedReason);
  };
  useHotkey("F6", holdNow);
  useHotkey("F7", () => setOpen((o) => !o));

  const count = query.data?.length ?? 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={holdNow}
          disabled={!cart || hold.isPending}
          title={holdBlockedReason ?? t("held.holdHint")}
          isLoading={hold.isPending}
        >
          {!hold.isPending && <PauseCircle className="h-4 w-4" aria-hidden="true" />}
          {t("held.hold")} <Kbd>F6</Kbd>
        </Button>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <ListRestart className="h-4 w-4" aria-hidden="true" />
          {t("held.list", { count })} <Kbd>F7</Kbd>
        </Button>
      </div>

      <Drawer open={open} onOpenChange={setOpen} title={t("held.title")}>
        <QueryView query={query} loading={<SkeletonList rows={3} />} compact>
          {(bills) =>
            bills.length === 0 ? (
              <EmptyState compact icon={PauseCircle} title={t("held.emptyTitle")} description={t("held.emptyDescription")} />
            ) : (
              <ul className="flex flex-col divide-y divide-neutral-100">
                {bills.map((bill) => (
                  <li key={bill.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-body font-medium text-neutral-900">
                        {bill.partyName ?? t("held.walkIn")}
                      </span>
                      <span className="text-caption text-neutral-500">
                        {t("held.meta", {
                          count: bill.itemCount,
                          time: formatTimeLabel(bill.createdAt),
                          name: bill.heldByName ?? "",
                        })}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-body tabular-nums text-neutral-900">{formatMoney(bill.total)}</span>
                      <Button
                        size="sm"
                        onClick={() => resume.mutate(bill)}
                        isLoading={resume.isPending && resume.variables?.id === bill.id}
                      >
                        {t("held.resume")}
                      </Button>
                      <button
                        type="button"
                        onClick={() => setDiscarding(bill)}
                        aria-label={t("held.discardFor", {
                          amount: formatMoney(bill.total),
                        })}
                        className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-danger-600"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </Drawer>

      <ConfirmDialog
        open={!!discarding}
        onOpenChange={(o) => {
          if (!o) {
            setDiscarding(null);
            discard.reset();
          }
        }}
        title={t("held.discardTitle", {
          amount: formatMoney(discarding?.total ?? 0),
          name: discarding?.partyName ?? t("held.walkIn"),
        })}
        description={t("held.discardBody")}
        confirmLabel={t("held.discard")}
        cancelLabel={t("common:cancelAction")}
        onConfirm={() => discarding && discard.mutate(discarding)}
        isLoading={discard.isPending}
        error={discard.error ? ipcErrorMessage(discard.error) : null}
      />
    </>
  );
}
