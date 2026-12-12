import { eq } from "drizzle-orm";
import { businesses, warehouses, accounts, saleItems, purchaseItems } from "@business-suite/db/schema";
import { createTestDb } from "./create-test-db";
import { insertRow } from "../lib/db";
import { updateTaxSettings } from "../tax/tax-types";
import { createParty } from "../ledger/create-party";
import { createAccount } from "../accounts/create-account";
import { createItem } from "../inventory/create-item";
import { createPurchase } from "../invoice/create-purchase";
import { createSale } from "../invoice/create-sale";
import { recordSalePayment } from "../invoice/record-sale-payment";
import { replaceSale } from "../invoice/replace-sale";
import { voidSale } from "../invoice/void-sale";
import { createSaleReturn } from "../returns/create-sale-return";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { recordPartyPayment, editPartyPayment } from "../ledger/record-party-payment";
import { recordCheque, clearCheque, bounceCheque } from "../ledger/cheques";
import { createExpense, voidExpense } from "../expenses/expenses";
import { recordMoney, voidMoneyEntry } from "../accounts/money-entries";
import { transferMoney } from "../accounts/transfer-money";
import { openShift, closeShift } from "../shifts/shifts";
import { adjustItemStock } from "../inventory/adjust-item-stock";
import { undoStockMovement } from "../inventory/undo-stock-movement";
import { bulkUpdateItems } from "../inventory/bulk-update-items";
import { createTransfer } from "../inventory/stock-transfers";

/** A busy day of every kind of event a shop records (each writes ledger rows and, live, the books). */
export async function busyDay() {
  const db = await createTestDb();
  const date = Date.UTC(2026, 10, 1);
  const businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
  const warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
  const storeId = (await insertRow(db, warehouses, { businessId, name: "Store" })).id;
  const cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
  await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });

  const bank = await createAccount(db, { businessId }, { name: "Meezan Bank", type: "bank", openingBalance: 10000 });
  const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 500 });
  const both = await createParty(db, { businessId }, { name: "Bilal Traders", type: "both", openingBalance: 0 });
  const supplier = await createParty(db, { businessId }, { name: "Distributor", type: "supplier", openingBalance: -2000 });
  const soap = await createItem(
    db,
    { businessId, warehouseId },
    { name: "Soap", salePrice: 150, purchasePrice: 90, openingStock: 20 },
  );
  const oil = await createItem(db, { businessId, warehouseId }, { name: "Oil", salePrice: 600, openingStock: 0 });

  const ctx = { businessId, warehouseId };
  const purchase = await createPurchase(
    db,
    { ...ctx, amountPaid: 1000, payingAccountId: cashId },
    {
      partyId: supplier.id,
      date,
      items: [
        { itemId: soap.id, qty: 10, unitCost: 110 },
        { itemId: oil.id, qty: 5, unitCost: 450 },
      ],
    },
  );
  const [boughtSoap] = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchase.id));
  await createPurchaseReturn(
    db,
    { ...ctx, cashAccountId: cashId },
    { purchaseId: purchase.id, date, refundMethod: "khata", lines: [{ purchaseItemId: boughtSoap!.id, qty: 2 }] },
  );

  const khataSale = await createSale(
    db,
    { ...ctx, amountReceived: 200, receivingAccountId: cashId },
    {
      partyId: ali.id,
      date,
      channel: "invoice",
      discountFlat: 15,
      items: [
        { itemId: soap.id, qty: 3, unitPrice: 150 },
        { itemId: oil.id, qty: 1, unitPrice: 600 },
      ],
    },
  );
  // Collected later the same day (an hour after the bill), so it's a payment of its own.
  await recordSalePayment(db, { businessId }, { saleId: khataSale.id, amount: 100, accountId: bank.id, date: date + 3_600_000 });
  const [soldSoap] = await db.select().from(saleItems).where(eq(saleItems.saleId, khataSale.id));
  await createSaleReturn(
    db,
    { ...ctx, cashAccountId: cashId, allowWithoutReceipt: true },
    { saleId: khataSale.id, date, refundMethod: "khata", lines: [{ saleItemId: soldSoap!.id, qty: 1, restock: true }] },
  );

  const cashSale = await createSale(
    db,
    { ...ctx, amountReceived: 1000, receivingAccountId: cashId },
    { partyId: null, date, channel: "pos", items: [{ itemId: soap.id, qty: 2, unitPrice: 150 }] },
  );
  const [cashLine] = await db.select().from(saleItems).where(eq(saleItems.saleId, cashSale.id));
  const exchange = await createSaleReturn(
    db,
    { ...ctx, cashAccountId: cashId, allowWithoutReceipt: true },
    { saleId: cashSale.id, date, refundMethod: "exchange", lines: [{ saleItemId: cashLine!.id, qty: 1, restock: false }] },
  );
  await createSale(
    db,
    { ...ctx, amountReceived: 1000, receivingAccountId: cashId },
    { partyId: null, date, channel: "pos", exchangeReturnId: exchange.id, items: [{ itemId: oil.id, qty: 1, unitPrice: 600 }] },
  );
  await createSaleReturn(
    db,
    { ...ctx, cashAccountId: cashId, allowWithoutReceipt: true },
    { date, refundMethod: "cash", lines: [{ itemId: soap.id, qty: 1, unitRefund: 177, restock: true }] },
  );

  const toEdit = await createSale(db, ctx, {
    partyId: both.id,
    date,
    channel: "invoice",
    items: [{ itemId: soap.id, qty: 2, unitPrice: 150 }],
  });
  await replaceSale(db, ctx, toEdit.id, {
    partyId: both.id,
    date,
    channel: "invoice",
    items: [{ itemId: soap.id, qty: 1, unitPrice: 150 }],
  });
  const toVoid = await createSale(
    db,
    { ...ctx, amountReceived: 100, receivingAccountId: cashId },
    { partyId: ali.id, date, channel: "invoice", items: [{ itemId: oil.id, qty: 1, unitPrice: 600 }] },
  );
  await voidSale(db, { businessId }, toVoid.id);

  const paid = await recordPartyPayment(
    db,
    { businessId },
    { partyId: ali.id, accountId: cashId, direction: "in", amount: 300, discount: 10, date },
  );
  await editPartyPayment(
    db,
    { businessId },
    { entryId: paid.id, partyId: ali.id, accountId: cashId, direction: "in", amount: 250, discount: 5, date },
  );
  await recordPartyPayment(
    db,
    { businessId },
    { partyId: supplier.id, accountId: bank.id, direction: "out", amount: 1500, discount: 25, date },
  );
  const cheque = await recordCheque(
    db,
    { businessId },
    { partyId: ali.id, direction: "in", number: "77", bank: "HBL", amount: 100, chequeDate: date },
  );
  await clearCheque(db, { businessId }, { chequeId: cheque.id, accountId: bank.id, date });
  await bounceCheque(db, { businessId }, { chequeId: cheque.id, charge: 50, date });

  const fuel = await createExpense(db, { businessId }, { category: "Fuel", amount: 400, accountId: cashId, date });
  await createExpense(db, { businessId }, { category: "Rent", amount: 3000, accountId: bank.id, date });
  await voidExpense(db, { businessId }, fuel.id, { reason: "mistake" });
  await recordMoney(db, { businessId }, { accountId: cashId, kind: "owner_in", amount: 500, date });
  await recordMoney(db, { businessId }, { accountId: cashId, kind: "correction_out", amount: 75, date });
  const loan = await recordMoney(
    db,
    { businessId },
    { accountId: cashId, kind: "loan_taken", lender: "Bank Alfalah", amount: 1000, date },
  );
  await recordMoney(
    db,
    { businessId },
    { accountId: cashId, kind: "loan_repaid", loanId: loan.loanId!, amount: 300, interest: 50, date },
  );
  await recordMoney(db, { businessId }, { accountId: cashId, kind: "other_income", category: "Commission", amount: 120, date });
  const wrong = await recordMoney(db, { businessId }, { accountId: cashId, kind: "owner_out", amount: 60, date });
  await voidMoneyEntry(db, { businessId }, wrong.id, { reason: "mistake" });
  await transferMoney(db, { businessId }, { fromAccountId: cashId, toAccountId: bank.id, amount: 600, date });
  const shift = await openShift(db, { businessId, cashAccountId: cashId }, { openingCounted: 0 });
  await closeShift(db, { businessId }, { shiftId: shift.id, closingCounted: 1234 });

  const damaged = await adjustItemStock(
    db,
    { businessId },
    { itemId: soap.id, warehouseId, direction: "out", qty: 2, reason: "damaged", date },
  );
  await adjustItemStock(
    db,
    { businessId },
    { itemId: soap.id, warehouseId, direction: "out", qty: 1, reason: "owner_use", date },
  );
  await undoStockMovement(db, { businessId }, [damaged.id]);
  await bulkUpdateItems(db, ctx, [{ itemId: oil.id, stockAdjustment: 1 }]);
  await createTransfer(
    db,
    { businessId },
    { fromWarehouseId: warehouseId, toWarehouseId: storeId, date, lines: [{ itemId: soap.id, qty: 4 }] },
  );

  // Goods of unknown cost: their stock rows carry no value.
  const sample = await createItem(db, { businessId, warehouseId }, { name: "Sample", salePrice: 10, openingStock: 0 });
  await createSale(
    db,
    { ...ctx, amountReceived: 12, receivingAccountId: cashId },
    { partyId: null, date, channel: "pos", items: [{ itemId: sample.id, qty: 1, unitPrice: 10 }] },
  );
  // khataSale: the credit sale paid later, on another day.
  return { db, businessId, khataSale };
}
