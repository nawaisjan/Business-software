import * as React from "react";
import { Inbox, Package } from "lucide-react";
import {
  Button,
  Card,
  Checkbox,
  Switch,
  DeltaBadge,
  EmptyState,
  ErrorState,
  Input,
  Kbd,
  Select,
  Skeleton,
  Stat,
  StatStrip,
  SummaryStat,
  SummaryStats,
  Textarea,
} from "@business-suite/ui";
import type { ChequeWithParty, ItemWithStock } from "@business-suite/core";
import { ChequeStatus } from "../../components/ChequeActions";
import { ToggleGroup } from "../../components/ToggleGroup";
import { RecoveryCodePanel } from "../../components/RecoveryCode";
import { NewPinField, useNewPin } from "../../components/NewPinField";
import { ItemThumb } from "../../components/ItemThumb";
import { summarizePayment, type Tender, type usePaymentTenders } from "../../components/PaymentTenders";
import { ProductCard, ProductRow, StockBadge } from "../pos/ProductBrowser";
import { PosCart, type BillDiscount, type PosLine } from "../pos/PosCart";
import { PosPayment } from "../pos/PosPayment";

/**
 * Component gallery (plan §5.12): every shared building block in one place, in its states, so
 * a change to one is seen everywhere it matters, and the screenshot tests can catch an
 * unintended change. Developer builds only (never in a shop's app), so its copy is English-only.
 */
export function GalleryScreen() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 pb-16">
      <header>
        <h1 className="text-display text-neutral-900">Component gallery</h1>
        <p className="text-body text-neutral-500">Developer builds only. Fixed sample data; nothing here is saved.</p>
      </header>
      <Colours />
      <Type />
      <Buttons />
      <Fields />
      <States />
      <PinPieces />
      <PosPieces />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4" aria-label={title}>
      <h2 className="text-headline text-neutral-900">{title}</h2>
      {children}
    </section>
  );
}

/** Full class names, so Tailwind generates them. */
const SCALES: Record<string, string[]> = {
  accent: [
    "bg-accent-50",
    "bg-accent-100",
    "bg-accent-200",
    "bg-accent-300",
    "bg-accent-400",
    "bg-accent-500",
    "bg-accent-600",
    "bg-accent-700",
    "bg-accent-800",
    "bg-accent-900",
  ],
  neutral: [
    "bg-neutral-50",
    "bg-neutral-100",
    "bg-neutral-200",
    "bg-neutral-300",
    "bg-neutral-400",
    "bg-neutral-500",
    "bg-neutral-600",
    "bg-neutral-700",
    "bg-neutral-800",
    "bg-neutral-900",
  ],
  success: [
    "bg-success-50",
    "bg-success-100",
    "bg-success-200",
    "bg-success-300",
    "bg-success-400",
    "bg-success-500",
    "bg-success-600",
    "bg-success-700",
    "bg-success-800",
    "bg-success-900",
  ],
  danger: [
    "bg-danger-50",
    "bg-danger-100",
    "bg-danger-200",
    "bg-danger-300",
    "bg-danger-400",
    "bg-danger-500",
    "bg-danger-600",
    "bg-danger-700",
    "bg-danger-800",
    "bg-danger-900",
  ],
  warning: [
    "bg-warning-50",
    "bg-warning-100",
    "bg-warning-200",
    "bg-warning-300",
    "bg-warning-400",
    "bg-warning-500",
    "bg-warning-600",
    "bg-warning-700",
    "bg-warning-800",
    "bg-warning-900",
  ],
  info: [
    "bg-info-50",
    "bg-info-100",
    "bg-info-200",
    "bg-info-300",
    "bg-info-400",
    "bg-info-500",
    "bg-info-600",
    "bg-info-700",
    "bg-info-800",
    "bg-info-900",
  ],
};

function Colours() {
  return (
    <Section title="Colours">
      <div className="flex flex-col gap-2">
        {Object.entries(SCALES).map(([scale, steps]) => (
          <div key={scale} className="flex items-center gap-2">
            <span className="w-20 text-caption text-neutral-600">{scale}</span>
            {steps.map((swatch) => (
              <span key={swatch} title={swatch.slice(3)} className={`h-8 flex-1 rounded ${swatch}`} />
            ))}
          </div>
        ))}
      </div>
    </Section>
  );
}

function Type() {
  return (
    <Section title="Type scale">
      <div className="flex flex-col gap-2 text-neutral-900">
        <p className="text-display">Display · Rs 12,450</p>
        <p className="text-headline">Headline · Today's sales</p>
        <p className="text-body">Body · The bill, customer names, buttons and most text.</p>
        <p className="text-caption text-neutral-600">Caption · Labels, hints, secondary details.</p>
        <p className="text-micro text-neutral-500">Micro · Sidebar labels and key hints only.</p>
      </div>
    </Section>
  );
}

function Buttons() {
  const variants = ["primary", "secondary", "outline", "ghost", "destructive", "success"] as const;
  return (
    <Section title="Buttons">
      <div className="flex flex-wrap items-center gap-3">
        {variants.map((v) => (
          <Button key={v} variant={v}>
            {v[0]!.toUpperCase() + v.slice(1)}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm">Small</Button>
        <Button>Default</Button>
        <Button size="lg">Large</Button>
        <Button size="icon" variant="outline" aria-label="Open drawer">
          <Inbox className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button isLoading>Saving</Button>
        <Button disabled>Disabled</Button>
        <Button variant="outline" size="sm">
          Hold <Kbd>F6</Kbd>
        </Button>
      </div>
    </Section>
  );
}

function Fields() {
  return (
    <Section title="Fields">
      <div className="grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2">
        <Input label="Item name" placeholder="e.g. Chai Cup" />
        <Input label="Sale price" type="number" defaultValue={200} hint="In rupees." />
        <Input label="Phone" defaultValue="0300-12" error="Enter a full mobile number, e.g. 0300-1234567." />
        <Select
          label="Category"
          placeholder="Choose a category"
          options={[
            { value: "tea", label: "Tea" },
            { value: "snacks", label: "Snacks" },
          ]}
        />
        <Textarea
          label="How customers pay you"
          defaultValue={"Raast ID 0300-1234567\nMeezan Bank PK36MEZN0001234567890123"}
          hint="Printed on khata statements."
        />
        <div className="flex flex-col gap-3">
          <Checkbox label="Don't send payment reminders" hint="They stay off the reminders list." defaultChecked />
          <Checkbox label="Paid supplier now" />
          <GalleryToggle />
          <GallerySwitch />
        </div>
      </div>
    </Section>
  );
}

function States() {
  return (
    <Section title="States">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-4">
          <EmptyState
            compact
            icon={Package}
            title="No items yet"
            description="Add your first item to start selling."
            action={<Button size="sm">Add item</Button>}
          />
        </Card>
        <Card className="p-4">
          <ErrorState
            compact
            title="Couldn't load your items"
            description="Check the connection and try again."
            onRetry={() => undefined}
          />
        </Card>
        <Card className="flex flex-col gap-3 p-4" aria-hidden="true">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-24 w-full" />
        </Card>
      </div>
      <div className="flex flex-wrap gap-2">
        {CHEQUES.map((c) => (
          <ChequeStatus key={c.id} cheque={c} />
        ))}
      </div>
      <Card className="p-4">
        <SummaryStats>
          <SummaryStat label="Sales today" value="Rs 12,450" />
          <SummaryStat label="They owe you" value="Rs 3,200" tone="negative" />
          <SummaryStat label="Cash in hand" value="Rs 8,900" tone="positive" />
        </SummaryStats>
      </Card>
      <Card className="overflow-hidden p-0">
        <StatStrip className="sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Sales" value="Rs 12,450.00" size="lg" detail={<DeltaBadge change={12} upLabel="up" downLabel="down" />} />
          <Stat
            label="Profit"
            value="Loss Rs 1,200.00"
            tone="negative"
            detail={<DeltaBadge change={-8} upLabel="up" downLabel="down" />}
          />
          <Stat label="Expenses" value="Rs 3,000.00" detail={<DeltaBadge change={0} upLabel="up" downLabel="down" />} />
          <Stat label="Bills" value="42" detail="Nothing to compare yet" />
        </StatStrip>
      </Card>
    </Section>
  );
}

/** Setting a PIN (typed twice) and the owner's one-time recovery code. */
function PinPieces() {
  const newPin = useNewPin();
  return (
    <Section title="PINs and recovery">
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Card className="flex justify-center p-4">
          <NewPinField state={newPin} />
        </Card>
        <RecoveryCodePanel code="T9DJ-EEFN-24MF-GPDQ" ownerName="Aslam" />
      </div>
    </Section>
  );
}

function GallerySwitch() {
  const [on, setOn] = React.useState(true);
  return (
    <div className="flex items-center justify-between gap-4">
      <span id="gallery-switch" className="text-body text-neutral-700">
        Batch and expiry
      </span>
      <Switch checked={on} onChange={setOn} aria-labelledby="gallery-switch" />
    </div>
  );
}

function GalleryToggle() {
  const [value, setValue] = React.useState<"account" | "cheque">("account");
  return (
    <ToggleGroup
      label="Paid by"
      value={value}
      onChange={setValue}
      options={[
        { value: "account", label: "Cash or bank" },
        { value: "cheque", label: "Cheque" },
      ]}
    />
  );
}

/** One cheque per status; the waiting one is post-dated, so it reads "To clear", not "Due". */
const CHEQUES = (["pending", "cleared", "bounced", "cancelled"] as const).map(
  (status, i) =>
    ({
      id: `c${i}`,
      number: `00012${i}`,
      bank: "HBL",
      amount: 1_000_000,
      status,
      chequeDate: Date.UTC(2100, 0, 1),
      partyName: "Ali Traders",
    }) as unknown as ChequeWithParty,
);

/** Sample items: with and without pictures, in stock, low, out. */
const ITEMS: ItemWithStock[] = [
  sample({ id: "g1", name: "Chai Cup", salePrice: 20000, currentStock: 24 }),
  sample({ id: "g2", name: "Rusk Packet Large", salePrice: 18000, currentStock: 3, minStockAlert: 5, posFavourite: true }),
  sample({
    id: "g3",
    name: "Surf Excel 1kg Washing Powder Family Pack",
    salePrice: 65000,
    currentStock: 0,
    stockElsewhere: [{ branchName: "Karachi", qty: 12 }],
  }),
  sample({ id: "g4", name: "Panadol 500mg", sku: "8964000123457", salePrice: 3500, currentStock: 140 }),
];

function sample(item: Partial<ItemWithStock> & Pick<ItemWithStock, "id" | "name" | "salePrice" | "currentStock">): ItemWithStock {
  return {
    businessId: "gallery",
    sku: null,
    category: null,
    unit: null,
    categoryId: null,
    unitId: null,
    secondaryUnitId: null,
    unitConversionFactor: null,
    purchasePrice: null,
    wholesalePrice: null,
    minWholesaleQty: null,
    openingStock: 0,
    minStockAlert: null,
    hsnCode: null,
    posFavourite: false,
    createdAt: 0,
    version: 1,
    updatedAt: 0,
    updatedBy: null,
    hasImage: false,
    averageCost: null,
    stockValue: 0,
    variesByBranch: false,
    stockElsewhere: [],
    cantSell: 0,
    ...item,
  } as ItemWithStock;
}

const CART: PosLine[] = [
  { rowId: "l1", itemId: "g1", sku: null, name: "Chai Cup", qty: 3, unitPrice: 200, listPrice: 200 },
  { rowId: "l2", itemId: "g2", sku: null, name: "Rusk Packet Large", qty: 1, unitPrice: 160, listPrice: 180, cost: 17000 },
];
const CASH = { id: "cash", name: "Cash In Hand", type: "cash" };
const BANK = { id: "bank", name: "Meezan Bank", type: "bank" };

function PosPieces() {
  const [selected, setSelected] = React.useState<string | null>("l2");
  const [discount, setDiscount] = React.useState<BillDiscount | null>({ kind: "flat", value: 10 });
  const [tenders, setTenders] = React.useState<Tender[]>([{ accountId: CASH.id, amount: 1000 }]);
  const subtotal = CART.reduce((s, l) => s + l.qty * l.unitPrice * 100, 0);
  const discountAmount = discount
    ? discount.kind === "flat"
      ? discount.value * 100
      : Math.round((subtotal * discount.value) / 100)
    : 0;
  const total = subtotal - discountAmount;
  const payment = {
    accounts: [CASH, BANK],
    tenders,
    setTenders: (next: Tender[]) => setTenders(next.length ? next : [{ accountId: CASH.id }]),
    exchange: null,
    setExchange: () => undefined,
    summary: summarizePayment(tenders, (id) => id === CASH.id, total, 0, false),
  } as unknown as ReturnType<typeof usePaymentTenders>;

  // Two sections, so each fits the screenshot window.
  return (
    <>
      <Section title="Register (POS)">
        <div className="flex flex-wrap items-center gap-4">
          {ITEMS.map((item) => (
            <div key={item.id} className="flex items-center gap-2">
              <ItemThumb item={item} className="h-10 w-10 rounded-md text-caption" />
              <StockBadge item={item} />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
          {ITEMS.map((item, i) => (
            <ProductCard key={item.id} item={item} index={i} onAdd={() => undefined} canPin />
          ))}
        </div>
        <div className="flex flex-col divide-y divide-neutral-100 overflow-hidden rounded-lg border border-neutral-200 bg-white">
          {ITEMS.map((item, i) => (
            <ProductRow key={item.id} item={item} index={i} onAdd={() => undefined} canPin />
          ))}
        </div>
      </Section>
      <Section title="Register bill and payment">
        <div className="flex flex-wrap gap-6">
          <div className="h-[640px] w-[560px] overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-card">
            <PosCart
              lines={CART}
              selectedRowId={selected}
              onSelect={setSelected}
              flash={null}
              onQty={() => undefined}
              onPrice={() => undefined}
              onPack={() => undefined}
              onRemove={() => undefined}
              canDiscount
              discount={discount}
              onDiscount={setDiscount}
              charges={null}
              onCharges={() => undefined}
              totals={{ subtotal, discountAmount, taxAmount: 0, charges: 0, total }}
              onPay={() => undefined}
              header={<p className="text-body font-semibold text-neutral-900">Current sale</p>}
            />
          </div>
          <div className="h-[640px] w-[560px] overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-card">
            <PosPayment
              payment={payment}
              partyId={null}
              total={total}
              onBack={() => undefined}
              onComplete={() => undefined}
              isSaving={false}
              error={null}
              autoFocus={false}
            />
          </div>
        </div>
      </Section>
    </>
  );
}
