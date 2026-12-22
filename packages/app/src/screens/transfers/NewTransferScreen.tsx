import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Card, DataTable, Input, Select, useToast } from "@business-suite/ui";
import { ItemPicker, type PickedItem } from "../../components/ItemPicker";
import { PageHeader } from "../../components/PageHeader";
import { invalidateBusinessData } from "../../lib/invalidate";
import { ipcErrorMessage } from "../../lib/errors";
import { LinePackSwitch, withDisplayQty, withPack, type PackedLine } from "../../lib/line-packs";
import { useSessionStore } from "../../lib/session-store";
import { QtyInput, RemoveLineButton } from "../returns/return-parts";
import { usePlaceLabel } from "./transfer-parts";
import { now } from "@business-suite/types";

interface Line extends PackedLine {
  itemId: string;
  name: string;
}

/** The most of one item a line takes (the same cap as a return line). */
const MAX_QTY = 99_999;

/** Stock of an item at the chosen place, so nobody sends what isn't there. */
function StockAt({ itemId, placeId }: { itemId: string; placeId: string }) {
  const { data } = useQuery({
    queryKey: ["items", "stock-by-warehouse", itemId],
    queryFn: () => window.api.getItemStockByWarehouse(itemId),
  });
  const stock = data?.find((w) => w.warehouseId === placeId)?.stock ?? 0;
  return (
    <span className={stock > 0 ? "tabular-nums text-neutral-700" : "tabular-nums text-danger-600"}>{data ? stock : "…"}</span>
  );
}

/**
 * New stock transfer (plans/research/branches.md, B3): from one place to another, any number of
 * items. Inside one branch it moves at once; to another branch it goes on its way until received.
 */
export function NewTransferScreen() {
  const { t } = useTranslation(["transfers", "common"]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const place = usePlaceLabel();
  const userBranch = useSessionStore((s) => s.user?.branchId ?? null);
  const { data: places = [] } = useQuery({ queryKey: ["warehouses"], queryFn: () => window.api.listWarehouses() });
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const [fromId, setFromId] = React.useState("");
  const [toId, setToId] = React.useState("");
  const [note, setNote] = React.useState("");
  const [lines, setLines] = React.useState<Line[]>([]);
  const [error, setError] = React.useState<string | null>(null);

  // "Send back" on a received transfer: the same items, from where they arrived to where they came from.
  const [params] = useSearchParams();
  const backId = params.get("back");
  const { data: back } = useQuery({
    queryKey: ["items", "transfers", backId],
    queryFn: () => window.api.getTransfer(backId!),
    enabled: !!backId,
  });
  React.useEffect(() => {
    if (!back) return;
    setFromId(back.toWarehouseId);
    setToId(back.fromWarehouseId);
    setNote(t("transfers:sendBack.note", { number: back.number }));
    setLines(
      back.lines
        .filter((l) => l.received > 0)
        .map((l) => ({ itemId: l.itemId, name: l.name, qty: l.received, displayQty: l.received, packs: [], packingId: null })),
    );
  }, [back, t]);

  // Branch staff send only their own branch's stock.
  const sources = places.filter((p) => !userBranch || p.branchId === userBranch);
  const from = fromId || (sources.find((p) => p.id === status?.warehouseId) ?? sources[0])?.id || "";
  const fromPlace = places.find((p) => p.id === from);
  const betweenBranches = !!toId && places.find((p) => p.id === toId)?.branchId !== fromPlace?.branchId;
  const option = (p: (typeof places)[number]) => ({ value: p.id, label: place(p.name, p.branchName) });

  const save = useMutation({
    mutationFn: () =>
      window.api.createTransfer({
        fromWarehouseId: from,
        toWarehouseId: toId,
        date: now(),
        note: note || undefined,
        lines: lines.map(({ itemId, qty, packingId }) => ({ itemId, qty, packingId: packingId ?? undefined })),
      }),
    onSuccess: (transfer) => {
      invalidateBusinessData(queryClient);
      toast.success(
        t(transfer.status === "in_transit" ? "transfers:sentToast" : "transfers:movedToast", { number: transfer.number }),
      );
      navigate(`/items/transfers?id=${transfer.id}`);
    },
    onError: (e) => setError(ipcErrorMessage(e)),
  });

  function add(item: PickedItem) {
    setError(null);
    setLines((ls) =>
      ls.some((l) => l.itemId === item.id)
        ? ls
        : [...ls, { itemId: item.id, name: item.name, qty: 1, displayQty: 1, packs: item.packs, packingId: null }],
    );
  }
  const update = (itemId: string, change: (l: Line) => Line) =>
    setLines((ls) => ls.map((l) => (l.itemId === itemId ? change(l) : l)));

  function submit() {
    if (!toId) return setError(t("transfers:form.toRequired"));
    if (!lines.length || lines.some((l) => l.qty <= 0)) return setError(t("transfers:form.linesRequired"));
    save.mutate();
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader title={t("transfers:new")} back={{ to: "/items/transfers", label: t("transfers:title") }} />
      <Card className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("transfers:from")}
            required
            value={from}
            onValueChange={(id) => {
              setFromId(id);
              if (id === toId) setToId("");
            }}
            options={sources.map(option)}
          />
          <Select
            label={t("transfers:to")}
            required
            value={toId}
            placeholder={t("transfers:form.toPlaceholder")}
            onValueChange={(id) => {
              setToId(id);
              setError(null);
            }}
            options={places.filter((p) => p.id !== from).map(option)}
          />
        </div>
        {toId && (
          <p className="text-caption text-neutral-500">
            {t(betweenBranches ? "transfers:form.betweenBranchesHint" : "transfers:form.sameBranchHint")}
          </p>
        )}
        <Input label={t("transfers:form.note")} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </Card>

      <Card className="flex flex-col gap-4">
        <ItemPicker goodsOnly placeholder={t("transfers:form.addItem")} onSelect={add} />
        {lines.length === 0 ? (
          <p className="text-caption text-neutral-500">{t("transfers:form.noLines")}</p>
        ) : (
          <DataTable<Line>
            className="shadow-none ring-0"
            rows={lines}
            getRowId={(l) => l.itemId}
            columns={[
              { key: "item", header: t("transfers:lines.item"), render: (l) => l.name },
              {
                key: "stock",
                header: t("transfers:form.inStock", { place: fromPlace?.name ?? "" }),
                align: "end",
                render: (l) => <StockAt itemId={l.itemId} placeId={from} />,
              },
              {
                key: "qty",
                header: t("transfers:form.qty"),
                align: "end",
                render: (l) => (
                  <div className="flex items-center justify-end gap-2">
                    <LinePackSwitch line={l} itemName={l.name} onChange={(id) => update(l.itemId, (x) => withPack(x, id))} />
                    <QtyInput
                      value={l.displayQty}
                      max={MAX_QTY}
                      onChange={(qty) => update(l.itemId, (x) => withDisplayQty(x, qty))}
                      label={t("transfers:form.qtyFor", { name: l.name })}
                    />
                  </div>
                ),
              },
              {
                key: "remove",
                header: "",
                align: "end",
                render: (l) => (
                  <RemoveLineButton
                    onClick={() => setLines((ls) => ls.filter((x) => x.itemId !== l.itemId))}
                    label={t("transfers:form.removeLine", { name: l.name })}
                  />
                ),
              },
            ]}
          />
        )}
        {error && (
          <p role="alert" className="text-caption text-danger-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => navigate("/items/transfers")} disabled={save.isPending}>
            {t("common:cancel")}
          </Button>
          <Button onClick={submit} isLoading={save.isPending}>
            {t(betweenBranches ? "transfers:form.send" : "transfers:form.move")}
          </Button>
        </div>
      </Card>
    </div>
  );
}
