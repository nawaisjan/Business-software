import type { AccessRule } from "@business-suite/core";
import type { ChannelName } from "./channels";

/**
 * What each API channel requires (checked by the desktop main process and the server alike). Typed as a Record over every channel, so adding a channel
 * without deciding its permission is a compile error.
 * - "public": allowed with nobody logged in (onboarding, login screen, first-owner setup —
 *   those handlers add their own stricter checks).
 * - "authenticated": any logged-in user.
 * - a Permission: the logged-in user's role must grant it (core/users/permissions.ts).
 */
export type ChannelAccess = AccessRule;

export const CHANNEL_PERMISSIONS: Record<ChannelName, ChannelAccess> = {
  onboardingGetStatus: "public",
  onboardingComplete: "public", // handler refuses once a business exists
  authLogout: "public",
  dashboardSummary: "dashboard.view",
  dashboardOverview: "costs.view",
  alertsList: "authenticated", // everyone has the bell; each type is then filtered by what the user may see

  partiesList: "parties.view",
  partiesCreate: "parties.manage",
  partiesUpdate: "parties.manage",
  partiesImport: "parties.manage",
  partiesCredit: "parties.view", // the khata screen's limit/overdue line and reminder
  partiesRecordPayment: "parties.payments",
  partiesEditPayment: "parties.correctPayments",
  partiesOpenBills: "parties.payments",
  partiesDeletePayment: "parties.correctPayments",
  // Who deleted what is a report.
  partiesDeletedPayments: "reports.view",
  partiesAreas: "parties.view",
  partiesMarkReminded: "parties.view", // anyone who can send the reminder can note that it went
  partiesDelete: "parties.manage",
  partiesRestore: "parties.manage",
  partiesSetDetails: "parties.manage",
  chequesList: "parties.view",
  chequesRecord: "parties.payments", // a cheque taken or given is a payment waiting to clear
  // Clearing, bouncing or cancelling moves (or stops) real money: not cashiers.
  chequesClear: "accounts.manage",
  chequesBounce: "accounts.manage",
  chequesClearMany: "accounts.manage",
  chequesBounceMany: "accounts.manage",
  chequesRedeposit: "accounts.manage",
  chequesCancel: "accounts.manage",
  chequesUndoClearing: "accounts.manage",

  itemsList: "items.view", // purchase prices stripped without costs.view
  itemsFindByCode: "items.view",
  itemsAssignCodes: "items.manage",
  itemsNextCode: "items.manage",
  itemsCreate: "items.manage",
  itemsUpdate: "items.manage",
  itemsImport: "items.manage",
  itemsBulkUpdate: "items.manage",
  itemsChangeRates: "items.manage",
  itemsDelete: "items.manage",
  itemsRestore: "items.manage",
  itemsSetCategory: "items.manage",
  itemsSetUnit: "items.manage",
  itemsGetLedger: "items.view",
  itemsStockMoves: "items.view",
  itemsPacks: "authenticated",
  itemsBatches: "items.view",
  itemsUpdateBatch: "items.manage",
  itemsBranches: "items.view",
  itemsSetBranch: "items.manage", // a Branch Manager: their own branch only
  itemsSetAllBranches: "items.manage", // all-branch users only
  itemsGetStockByWarehouse: "items.view",
  itemsGetProfitSummary: "costs.view",
  itemsSetImage: "items.manage",
  itemsGetImage: "authenticated",
  itemsSetFavourite: "items.manage",
  itemsTopSelling: "items.view",
  // Only opens a file the user chooses; needed before anyone is signed in (onboarding logo).
  imagesPick: "public",

  warehousesList: "authenticated",
  // Handlers: branch-wide changes need someone who works across all branches; a Branch Manager
  // may add and close godowns of their own branch only (plans/research/branches.md).
  warehousesCreate: "warehouses.manage",
  warehousesUpdate: "warehouses.manage",
  warehousesClose: "warehouses.manage",
  branchesList: "authenticated",
  branchesCreate: "warehouses.manage",
  branchesUpdate: "warehouses.manage",
  branchesClose: "warehouses.manage",
  devicesSetBranch: "warehouses.manage",
  transfersList: "items.view",
  transfersGet: "items.view",
  transfersCreate: "inventory.adjust", // branch staff: only from their branch (core)
  transfersReceive: "inventory.adjust", // branch staff: only into their branch (core)
  transfersClose: "inventory.adjust",
  inventoryAdjustStock: "inventory.adjust",
  inventoryUndoMovement: "inventory.adjust",
  itemListsList: "authenticated",
  itemListsSave: "items.manage",
  itemListsArchive: "items.manage",
  itemsSalts: "authenticated",
  itemsRenameSalt: "items.manage",

  salesCreate: "sales.create", // replacing a sale also needs sales.void; a discount or lower price needs sales.discount (handler)
  salesGetDetail: "parties.view",
  // A bill's history: whoever can open the bill.
  salesGetHistory: "parties.view",
  salesSearch: "reports.view", // command palette invoice lookup; opens the Sale report
  salesRecordPayment: "sales.collectPayment",
  salesVoid: "sales.void",
  // Held bills belong to the till: anyone who can sell may park, resume or discard them.
  salesOpenExchangeCredits: "sales.create",
  expensesList: "expenses.create",
  expensesCategories: "expenses.create",
  expensesCreate: "expenses.create",
  expensesVoid: "expenses.void",
  shiftsCurrent: "shifts.manage",
  shiftsOpen: "shifts.manage",
  shiftsReport: "shifts.manage",
  shiftsClose: "shifts.manage",
  shiftsList: "shifts.manage",
  heldBillsList: "sales.create",
  heldBillsHold: "sales.create",
  heldBillsTake: "sales.create",
  heldBillsDiscard: "sales.create",
  salesFindForReturn: "sales.return", // cashiers find the bill to return without needing reports
  salesGetReturnable: "sales.return",
  // A return without the bill additionally needs sales.returnWithoutReceipt (checked in core via the handler).
  salesCreateReturn: "sales.return",
  salesGetReturnDetail: "sales.return",
  purchasesCreate: "purchases.create",
  purchasesGetDetail: "purchases.view",
  purchasesGetHistory: "purchases.view",
  purchasesList: "purchases.view",
  // Deleting any bill is the owner's or an admin's (plans/research/bills.md "Deleted bills").
  purchasesVoid: "sales.void",
  purchasesCheckDelete: "sales.void",
  returnsVoid: "sales.void",
  returnsCheckDelete: "sales.void",
  stockAdjustmentVoid: "sales.void",
  stockAdjustmentGet: "inventory.adjust",
  stockAdjustmentCheckDelete: "sales.void",
  // Cashiers too: the handler keeps them to their own sales from today.
  salesList: "sales.create",
  salesNextNumber: "sales.create",
  // Returning to suppliers is part of buying (owner/admin; cashiers don't buy).
  purchasesFindForReturn: "purchases.create",
  purchasesGetReturnable: "purchases.create",
  purchasesCreateReturn: "purchases.create",
  purchasesGetReturnDetail: "purchases.create",

  accountsList: "authenticated", // needed to pick cash/bank when recording a payment
  accountsCreate: "accounts.manage",
  accountsUpdate: "accounts.manage",
  accountsClose: "accounts.manage",
  accountsRecordMoney: "accounts.manage",
  accountsVoidMoney: "accounts.manage",
  // Who deleted what is a report.
  accountsDeletedMoney: "reports.view",
  accountsLoans: "accounts.manage",
  accountsMoneyBook: "accounts.manage",
  startingBalancesGet: "accounting.manage",
  booksProfitLoss: "costs.view",
  booksBalanceSheet: "costs.view",
  booksCashFlow: "costs.view",
  booksLines: "costs.view",
  booksSalesTax: "costs.view",
  booksSalesTaxRegister: "costs.view",
  booksAllTransactions: "costs.view",
  booksMovements: "costs.view",
  booksPartyTotals: "costs.view",
  booksDiscounts: "costs.view",
  booksVoidsReturns: "reports.view",
  booksStockMovement: "costs.view",
  booksTrialBalance: "accounting.manage",
  booksCheck: "accounting.manage",
  booksChart: "accounting.manage",
  booksSaveAccount: "accounting.manage",
  booksArchiveAccount: "accounting.manage",
  booksRestoreAccount: "accounting.manage",
  booksGeneralLedger: "accounting.manage",
  booksJournal: "accounting.manage",
  booksManualCreate: "accounting.manage",
  booksManualVoid: "accounting.manage",
  settingsUpdateBooks: "accounting.manage",
  settingsUpdateAlerts: "settings.manage",
  settingsUpdateStock: "settings.manage",
  settingsUpdateShopType: "settings.manage",
  startingBalancesSave: "accounting.manage",
  accountsIncomeCategories: "accounts.manage",
  accountsTransfer: "accounts.manage",

  settingsUpdateProfile: "settings.manage",
  settingsUpdateBills: "settings.manage",
  settingsUpdateTax: "settings.manage",
  taxTypesList: "authenticated", // every bill needs the rates
  taxTypesSave: "settings.manage",
  taxTypesArchive: "settings.manage",
  taxTypesRestore: "settings.manage",
  // The PRAL keys sign bills in the owner's name: the owner alone.
  fbrStatus: "fbr.manage",
  fbrSaveKey: "fbr.manage",
  fbrRemoveKey: "fbr.manage",
  fbrSetMode: "fbr.manage",
  // FBR's lists (HS codes, units, sale types): needed by whoever sets up items and tax types.
  fbrLookup: "settings.manage",
  fbrRunTest: "fbr.manage",
  fbrReadiness: "settings.manage",
  // Putting a refused or unanswered bill back in line (after fixing it, or checking FBR's portal).
  fbrResend: "settings.manage",
  fbrMarkSent: "settings.manage",
  // Cancelling a bill FBR has deletes it here: whoever may delete a bill.
  fbrCancelCheck: "sales.void",
  fbrCancel: "sales.void",
  fbrBills: "reports.view",
  // Like the bill itself (its drawer shows them).
  fbrBillProblems: "parties.view",
  businessGetImage: "authenticated", // logo and payment QR, printed on invoices, receipts and statements
  businessSetImage: "settings.manage",
  settingsBackupNow: "settings.manage",
  settingsRestoreBackup: "data.restore",
  settingsBackupStatus: "settings.manage",
  settingsOpenBackupsFolder: "settings.manage",
  // Anyone at the till may restart into a downloaded update; it installs on close anyway.
  appUpdateStatus: "authenticated",
  appUpdateInstall: "authenticated",
  auditList: "audit.view",
  // Always the signed-in user's own drafts (user id from the main-process session).
  draftsLoad: "authenticated",
  draftsSave: "authenticated",

  reportsDayBook: "reports.view",
  reportsAccountStatement: "reports.view",
  reportsPartyStatement: "parties.view", // the khata screen's statement
  reportsAgeing: "reports.view",
  reportsStockSummary: "reports.view",
  reportsExpiry: "reports.view",
  reportsReorder: "reports.view",
  reportsProfit: "costs.view",
  reportsPartyItems: "reports.view", // the bought side needs purchases.view, checked in the handler
  reportsPartyItemBills: "reports.view", // same as reportsPartyItems; also an item page's Sales and Purchases tabs (no party)
  reportsSalesAnalytics: "reports.view",

  usersList: "public", // login screen lists staff names (no secrets: toSafeUser)
  usersCreate: "public", // handler: first owner only, otherwise users.manage
  usersUpdate: "users.manage",
  usersVerifyPin: "public",
  usersChangePin: "authenticated", // their own PIN, with the current one
  usersResetPin: "users.manage", // handler: never an owner's PIN
  usersNewRecoveryCode: "users.manage", // handler: the owner's own code only
  usersRecoverPin: "public", // login screen: the recovery code, under the PIN lock
  usersAskPinHelp: "public", // login screen: a message only our team can read (no secrets in the answer)
  usersRecoverWithHelp: "public", // login screen: the code our team gave back, under the PIN lock

  documentSavePdf: "authenticated",
  shellOpenExternal: "authenticated",
  devicesListPrinters: "authenticated",
  devicesGetSettings: "authenticated", // the till needs its printer/drawer/scanner settings
  devicesSaveSettings: "settings.manage",
  devicesPrint: "authenticated",
  devicesOpenDrawer: "sales.create",
  shopStanding: "settings.manage", // what the shop pays us: for the owner and admins
  syncStatus: "public", // the badge, and a new till's download progress before anyone can log in
  syncNow: "authenticated",
  syncGoOnline: "users.manage", // the handler also requires the owner
  syncStop: "users.manage", // the handler also requires the owner
  syncJoin: "public", // refused once this computer belongs to a shop
  syncCreatePairingCode: "users.manage",
  syncLinkStart: "public", // a new computer's QR code, before it belongs to a shop
  syncLinkCheck: "public",
  syncLinkApprove: "users.manage", // the owner's phone; the server also asks for the PIN
  // A phone as the till's scanner: the codes go to the register, which checks the user's own permissions.
  scannerStart: "authenticated",
  scannerReceive: "authenticated",
  scannerStop: "authenticated",
  scannerPush: "public", // the phone isn't signed in; the server checks the QR code's key
};
