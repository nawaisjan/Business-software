import type {
  Party,
  Cheque,
  Item,
  Sale,
  Purchase,
  Account,
  LedgerEvent,
  Warehouse,
  StockLedgerEntry,
  StockTransfer,
  Branch,
  Device,
  ItemBranch,
} from "@business-suite/db";
import type {
  AppContext,
  BranchSummary,
  StockPlace,
  CreateBranchInput,
  UpdateBranchInput,
  CloseBranchInput,
  UpdateWarehouseInput,
  CloseWarehouseInput,
  SetDeviceBranchInput,
  SetItemBranchInput,
  SetItemAllBranchesInput,
  ItemBranches,
  UpdateUserInput,
  BusinessProfile,
  CompleteOnboardingResult,
  DashboardSummary,
  HomeOverview,
  HomeOverviewQuery,
  Alerts,
  AlertSettingsInput,
  PartyWithBalance,
  ItemWithStock,
  ItemsListOptions,
  AccountWithBalance,
  CreatePartyInput,
  UpdatePartyInput,
  AgeingRow,
  ReceivablesAgeing,
  RecordPartyPaymentInput,
  EditPartyPaymentInput,
  OpenBill,
  ListChequesInput,
  ChequeWithParty,
  RecordChequeInput,
  ClearChequeInput,
  ClearChequesInput,
  BounceChequesInput,
  ChequeBatchResult,
  BounceChequeInput,
  BusinessImage,
  CreateItemInput,
  UpdateItemInput,
  CreateSaleInput,
  DeleteReasonInput,
  SaleDetail,
  BillHistoryEvent,
  SaleSearchResult,
  ReturnableSale,
  CreateSaleReturnInput,
  SaleReturnDetail,
  HeldScreen,
  ExpenseList,
  CreateExpenseInput,
  OpenShiftInput,
  CloseShiftInput,
  ShiftReportView,
  OpenExchangeCredit,
  HoldBillInput,
  HeldBillSummary,
  PurchaseSearchResult,
  ReturnablePurchase,
  CreatePurchaseReturnInput,
  PurchaseReturnDetail,
  RecordSalePaymentInput,
  SaleListFilters,
  PurchaseListFilters,
  PurchaseListResult,
  CreatePurchaseInput,
  PurchaseDetail,
  DeleteEffects,
  StockAdjustmentView,
  ReturnKind,
  CreateAccountInput,
  UpdateAccountInput,
  CloseAccountInput,
  RecordMoneyInput,
  LoanWithBalance,
  DeletedMoneyEntry,
  DeletedPartyPayment,
  MoneyBook,
  ListMoneyBookInput,
  StartingBalances,
  Period,
  AsOf,
  ProfitAndLoss,
  BalanceSheet,
  CashFlowStatement,
  BooksLinesQuery,
  SalesTaxReport,
  TransactionRow,
  MovementGroup,
  MovementRow,
  PartySide,
  PartyTotalsRow,
  DiscountsReport,
  VoidOrReturnRow,
  StockMovementRow,
  TrialBalanceRow,
  ChartAccount,
  GeneralLedgerLine,
  JournalEntryView,
  UpdateBooksSettingsInput,
  SaveLedgerAccountInput,
  ManualJournalInput,
  VoidManualJournalInput,
  TaxRegister,
  TaxRegisterLine,
  BooksLine,
  SaveStartingBalancesInput,
  TransferMoneyInput,
  MoneyTransfer,
  CompleteOnboardingInput,
  UpdateBusinessProfileInput,
  UpdateBillSettingsInput,
  UpdateStockSettingsInput,
  UpdateShopTypeInput,
  UpdateShopTypeResult,
  UpdateTaxSettingsInput,
  SaveTaxTypeInput,
  SaleReportResult,
  DayBookRow,
  AccountStatement,
  PartyStatementResult,
  StockSummaryResult,
  ExpiryReport,
  ExpiryWindow,
  SafeUser,
  AuditLogRow,
  AuditLogCursor,
  DraftValues,
  CreateUserInput,
  VerifyUserPinInput,
  ChangePinInput,
  ResetPinInput,
  RecoverPinInput,
  DuplicateMode,
  DeviceSettings,
  DeviceSettingsInput,
  ImportResult,
  BulkItemUpdate,
  ChangeRatesInput,
  ChangeRatesResult,
  DeleteItemsResult,
  DeletePartiesResult,
  SetPartiesDetailsInput,
  SetItemsCategoryInput,
  SetItemUnitInput,
  ItemUnitResult,
  CreateWarehouseInput,
  ListTransfersInput,
  TransferListRow,
  TransferView,
  CreateTransferInput,
  ReceiveTransferInput,
  CloseTransferInput,
  AdjustItemStockInput,
  ItemLedgerRow,
  ListStockMovesInput,
  StockMoveRow,
  ItemPack,
  ItemStockByWarehouseRow,
  ItemProfitSummary,
  ReorderRow,
  ProfitReport,
  PartyItemsQuery,
  PartyItemRow,
  PartyItemBillsQuery,
  PartyItemBillRow,
  SalesAnalytics,
  ItemListKind,
  SaveItemListEntryInput,
  ArchiveItemListEntryInput,
  RenameSaltInput,
  SaltInUse,
  FbrSetup,
  FbrSaveKeyInput,
  FbrSetModeInput,
  FbrLookupInput,
  FbrOption,
  FbrTestScenario,
  FbrTestResult,
  FbrReadiness,
  FbrBills,
  FbrBillProblem,
  ItemBatchStock,
  ItemBatches,
  UpdateBatchInput,
} from "@business-suite/core";
import type {
  Category,
  Unit,
  Brand,
  TaxType,
  SaleReturn,
  PurchaseReturn,
  Expense,
  Shift,
  MoneyEntry,
  LedgerAccount,
  ManualJournal,
} from "@business-suite/db";
import type { FbrEnv, FbrStatus, PartyType } from "@business-suite/types";
import { API_CHANNELS, type ChannelName } from "./channels";
import type { LinkApproveInput, ScannerPushInput, ScannerPushResult, ScannerReceive, ScannerSession, ShopStanding } from "./http";
import type {
  BackupResult,
  BackupStatus,
  UpdateStatus,
  GoOnlineInput,
  JoinShopInput,
  LinkCode,
  LinkStatus,
  JoinShopResult,
  PairingCode,
  PairingCodeInput,
  PrinterInfo,
  RestoreResult,
  SilentPrintOptions,
  SyncStatus,
  PinHelpRequest,
} from "./device-types";

/** Sends one call to the backend: IPC on the desktop, HTTPS on the web. */
export type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;

/**
 * The typed API every screen uses (`window.api`). Each method is a named call with its exact
 * argument and result types, so a mismatch between a screen and the backend is a compile
 * error. The transport is injected: the desktop preload passes ipcRenderer.invoke, the web app
 * an HTTPS client.
 */
export function createApi(invoke: Invoke) {
  // Results are typed by each method's signature below.
  const call = (name: ChannelName, ...args: unknown[]): Promise<any> => invoke(API_CHANNELS[name], ...args);
  return {
    getOnboardingStatus: (): Promise<AppContext | null> => call("onboardingGetStatus"),
    /** Ends the main process's session: every later call is refused until someone logs in. */
    logout: (): Promise<void> => call("authLogout"),
    completeOnboarding: (input: CompleteOnboardingInput): Promise<CompleteOnboardingResult> => call("onboardingComplete", input),
    getDashboardSummary: (): Promise<DashboardSummary> => call("dashboardSummary"),
    /** The owner's Home: sales, profit, balances and what needs attention (plans/research/home-dashboard.md). */
    getHomeOverview: (query: HomeOverviewQuery): Promise<HomeOverview> => call("dashboardOverview", query),
    getAlerts: (): Promise<Alerts> => call("alertsList"),
    listParties: (search?: string, options?: { deleted?: boolean }): Promise<PartyWithBalance[]> =>
      call("partiesList", search, options),
    createParty: (input: CreatePartyInput): Promise<Party> => call("partiesCreate", input),
    importParties: (rows: unknown[], options: { duplicates: DuplicateMode; defaultType: PartyType }): Promise<ImportResult> =>
      call("partiesImport", rows, options),
    updateParty: (input: UpdatePartyInput): Promise<Party> => call("partiesUpdate", input),
    /** What the party owes by age, overdue, and their limit; null when they owe nothing. */
    getPartyCredit: (partyId: string): Promise<AgeingRow | null> => call("partiesCredit", partyId),
    recordPartyPayment: (input: RecordPartyPaymentInput): Promise<LedgerEvent> => call("partiesRecordPayment", input),
    editPartyPayment: (input: EditPartyPaymentInput): Promise<LedgerEvent> => call("partiesEditPayment", input),
    getOpenBills: (partyId: string, entryId?: string): Promise<OpenBill[]> => call("partiesOpenBills", { partyId, entryId }),
    listPartyAreas: (): Promise<string[]> => call("partiesAreas"),
    markPartyReminded: (partyId: string): Promise<Party> => call("partiesMarkReminded", partyId),
    deleteParties: (partyIds: string[]): Promise<DeletePartiesResult> => call("partiesDelete", partyIds),
    restoreParties: (partyIds: string[]): Promise<number> => call("partiesRestore", partyIds),
    setPartiesDetails: (input: SetPartiesDetailsInput): Promise<number> => call("partiesSetDetails", input),
    listCheques: (input?: ListChequesInput): Promise<ChequeWithParty[]> => call("chequesList", input),
    recordCheque: (input: RecordChequeInput): Promise<Cheque> => call("chequesRecord", input),
    clearCheque: (input: ClearChequeInput): Promise<Cheque> => call("chequesClear", input),
    bounceCheque: (input: BounceChequeInput): Promise<Cheque> => call("chequesBounce", input),
    clearCheques: (input: ClearChequesInput): Promise<ChequeBatchResult> => call("chequesClearMany", input),
    bounceCheques: (input: BounceChequesInput): Promise<ChequeBatchResult> => call("chequesBounceMany", input),
    redepositCheque: (chequeId: string): Promise<Cheque> => call("chequesRedeposit", chequeId),
    cancelCheque: (chequeId: string, why: DeleteReasonInput): Promise<Cheque> => call("chequesCancel", chequeId, why),
    /** A cheque cleared by mistake: the money and khata go back, and it waits again. */
    undoChequeClearing: (chequeId: string, why: DeleteReasonInput): Promise<Cheque> => call("chequesUndoClearing", chequeId, why),
    deletePartyPayment: (entryId: string, why: DeleteReasonInput): Promise<{ reversed: true }> =>
      call("partiesDeletePayment", entryId, why),
    /** A party's deleted You gave / You got, with who deleted each and why (reports.view). */
    listDeletedPartyPayments: (partyId: string): Promise<DeletedPartyPayment[]> => call("partiesDeletedPayments", partyId),
    /** sellHere: this till's branch view (only its items, at its price, its stock) for POS and Sale. */
    listItems: (search?: string, options?: ItemsListOptions): Promise<ItemWithStock[]> => call("itemsList", search, options),
    createItem: (input: CreateItemInput): Promise<Item> => call("itemsCreate", input),
    updateItem: (itemId: string, input: UpdateItemInput): Promise<Item> => call("itemsUpdate", itemId, input),
    /** A scanned or typed code: the item at this branch's price, the pack when it was a pack's barcode, and whether this branch sells it. */
    findItemByCode: (code: string): Promise<{ item: Item; pack: ItemPack | null; soldHere: boolean } | null> =>
      call("itemsFindByCode", code),
    assignItemCodes: (itemIds: string[]): Promise<{ id: string; sku: string }[]> => call("itemsAssignCodes", itemIds),
    nextItemCode: (): Promise<string> => call("itemsNextCode"),
    importItems: (rows: unknown[], duplicates: DuplicateMode): Promise<ImportResult> => call("itemsImport", rows, duplicates),
    bulkUpdateItems: (updates: BulkItemUpdate[]): Promise<number> => call("itemsBulkUpdate", updates),
    /** Today's rates: many sale prices at once, at this till's branch price (rupees in). */
    changeRates: (input: ChangeRatesInput): Promise<ChangeRatesResult> => call("itemsChangeRates", input),
    deleteItems: (itemIds: string[]): Promise<DeleteItemsResult> => call("itemsDelete", itemIds),
    restoreItems: (itemIds: string[]): Promise<number> => call("itemsRestore", itemIds),
    setItemsCategory: (input: SetItemsCategoryInput): Promise<number> => call("itemsSetCategory", input),
    setItemUnit: (input: SetItemUnitInput): Promise<ItemUnitResult> => call("itemsSetUnit", input),
    getItemLedger: (itemId: string): Promise<ItemLedgerRow[]> => call("itemsGetLedger", itemId),
    /** Every item's active packs (Carton = 12), for bill lines and scanning. */
    listItemPacks: (): Promise<ItemPack[]> => call("itemsPacks"),
    /** An item's batches with their stock, and its stock without a batch (plans/research/batches-and-expiry.md). */
    listItemBatches: (input: { itemId: string; branchId?: string | null }): Promise<ItemBatches> => call("itemsBatches", input),
    updateBatch: (input: UpdateBatchInput): Promise<ItemBatchStock> => call("itemsUpdateBatch", input),
    /** Which branches sell the item, and at what price (plans/research/branches.md, B2). */
    getItemBranches: (itemId: string): Promise<ItemBranches | null> => call("itemsBranches", itemId),
    setItemBranch: (input: SetItemBranchInput): Promise<ItemBranch> => call("itemsSetBranch", input),
    setItemAllBranches: (input: SetItemAllBranchesInput): Promise<Item> => call("itemsSetAllBranches", input),
    listStockMoves: (input: ListStockMovesInput): Promise<{ rows: StockMoveRow[]; more: boolean }> =>
      call("itemsStockMoves", input),
    getItemStockByWarehouse: (itemId: string): Promise<ItemStockByWarehouseRow[]> => call("itemsGetStockByWarehouse", itemId),
    getItemProfitSummary: (itemId: string, dateStart: number, dateEnd: number): Promise<ItemProfitSummary> =>
      call("itemsGetProfitSummary", itemId, dateStart, dateEnd),
    /** Open shops and godowns; "branch" = only this till's branch (for bills and stock counts). */
    listWarehouses: (scope?: "branch"): Promise<StockPlace[]> => call("warehousesList", scope),
    createWarehouse: (input: CreateWarehouseInput): Promise<Warehouse> => call("warehousesCreate", input),
    updateWarehouse: (input: UpdateWarehouseInput): Promise<Warehouse> => call("warehousesUpdate", input),
    closeWarehouse: (input: CloseWarehouseInput): Promise<Warehouse> => call("warehousesClose", input),
    listBranches: (): Promise<BranchSummary[]> => call("branchesList"),
    createBranch: (input: CreateBranchInput): Promise<Branch> => call("branchesCreate", input),
    updateBranch: (input: UpdateBranchInput): Promise<Branch> => call("branchesUpdate", input),
    closeBranch: (input: CloseBranchInput): Promise<Branch> => call("branchesClose", input),
    /** Moves a till to another branch (refused mid-shift). */
    setDeviceBranch: (input: SetDeviceBranchInput): Promise<Device> => call("devicesSetBranch", input),
    listTransfers: (input: ListTransfersInput): Promise<{ rows: TransferListRow[]; more: boolean }> =>
      call("transfersList", input),
    getTransfer: (id: string): Promise<TransferView> => call("transfersGet", id),
    createTransfer: (input: CreateTransferInput): Promise<StockTransfer> => call("transfersCreate", input),
    receiveTransfer: (input: ReceiveTransferInput): Promise<TransferView> => call("transfersReceive", input),
    /** Sends back or writes off what is still on the way (inside one branch: takes it all back). */
    closeTransfer: (input: CloseTransferInput): Promise<TransferView> => call("transfersClose", input),
    adjustItemStock: (input: AdjustItemStockInput): Promise<StockLedgerEntry> => call("inventoryAdjustStock", input),
    /** Undo a stock in/out or transfer: pass every ledger row id of that movement. */
    undoStockMovement: (entryIds: string[]): Promise<StockLedgerEntry[]> => call("inventoryUndoMovement", entryIds),
    /** Delete a stock in/out later (owner/admin): what would change, then the delete. */
    getStockAdjustment: (rowId: string): Promise<StockAdjustmentView> => call("stockAdjustmentGet", rowId),
    checkStockAdjustmentDelete: (rowId: string): Promise<DeleteEffects> => call("stockAdjustmentCheckDelete", rowId),
    voidStockAdjustment: (rowId: string, why: DeleteReasonInput): Promise<StockLedgerEntry> =>
      call("stockAdjustmentVoid", rowId, why),
    /** Categories, brands and units, archived ones included (pickers hide them). */
    listCategories: (): Promise<Category[]> => call("itemListsList", "categories" satisfies ItemListKind),
    listBrands: (): Promise<Brand[]> => call("itemListsList", "brands" satisfies ItemListKind),
    listUnits: (): Promise<Unit[]> => call("itemListsList", "units" satisfies ItemListKind),
    saveItemListEntry: (input: SaveItemListEntryInput): Promise<Brand> => call("itemListsSave", input),
    archiveItemListEntry: (input: ArchiveItemListEntryInput): Promise<Brand> => call("itemListsArchive", input),
    listSalts: (): Promise<SaltInUse[]> => call("itemsSalts"),
    renameSalt: (input: RenameSaltInput): Promise<{ items: number; name: string }> => call("itemsRenameSalt", input),
    pickImage: (): Promise<{ dataUrl: string } | { cancelled: true }> => call("imagesPick"),
    setItemImage: (itemId: string, imageBase64: string | null): Promise<void> => call("itemsSetImage", itemId, imageBase64),
    getItemImage: (itemId: string): Promise<string | null> => call("itemsGetImage", itemId),
    setItemFavourite: (itemId: string, favourite: boolean): Promise<{ id: string; posFavourite: boolean }> =>
      call("itemsSetFavourite", itemId, favourite),
    /** Best-selling item ids since a date (Unix ms), best first. */
    listTopSellingItemIds: (since: number, limit: number): Promise<string[]> => call("itemsTopSelling", since, limit),
    createSale: (input: CreateSaleInput & { replacesSaleId?: string }): Promise<Sale> => call("salesCreate", input),
    getSaleDetail: (saleId: string): Promise<SaleDetail | null> => call("salesGetDetail", saleId),
    getSaleHistory: (saleId: string): Promise<BillHistoryEvent[] | null> => call("salesGetHistory", saleId),
    searchSales: (query: string): Promise<SaleSearchResult[]> => call("salesSearch", query),
    findPurchasesForReturn: (query: string): Promise<PurchaseSearchResult[]> => call("purchasesFindForReturn", query),
    getReturnablePurchase: (purchaseId: string): Promise<ReturnablePurchase | null> => call("purchasesGetReturnable", purchaseId),
    createPurchaseReturn: (input: CreatePurchaseReturnInput): Promise<PurchaseReturn> => call("purchasesCreateReturn", input),
    getPurchaseReturnDetail: (returnId: string): Promise<PurchaseReturnDetail | null> =>
      call("purchasesGetReturnDetail", returnId),
    listOpenExchangeCredits: (): Promise<OpenExchangeCredit[]> => call("salesOpenExchangeCredits"),
    /** branchId: one branch's (ignored for staff tied to a branch: they get theirs). */
    /** deleted: only the deleted expenses, with who deleted each and why (reports.view). */
    listExpenses: (
      dateStart: number,
      dateEnd: number,
      branchId?: string,
      options?: { deleted?: boolean },
    ): Promise<ExpenseList> => call("expensesList", dateStart, dateEnd, branchId, options),
    listExpenseCategories: (): Promise<string[]> => call("expensesCategories"),
    createExpense: (input: CreateExpenseInput): Promise<Expense> => call("expensesCreate", input),
    voidExpense: (expenseId: string, why: DeleteReasonInput): Promise<Expense> => call("expensesVoid", expenseId, why),
    /** The open shift on this till (null if none) and what the books say the drawer holds. */
    getCurrentShift: (): Promise<{ shift: Shift | null; drawerBalance: number }> => call("shiftsCurrent"),
    openShift: (input: OpenShiftInput): Promise<Shift> => call("shiftsOpen", input),
    getShiftReport: (shiftId: string): Promise<ShiftReportView> => call("shiftsReport", shiftId),
    closeShift: (input: CloseShiftInput): Promise<ShiftReportView> => call("shiftsClose", input),
    listShifts: (branchId?: string): Promise<Shift[]> => call("shiftsList", branchId),
    listHeldBills: (screen: HeldScreen): Promise<HeldBillSummary[]> => call("heldBillsList", screen),
    holdBill: (input: HoldBillInput): Promise<HeldBillSummary> => call("heldBillsHold", input),
    takeHeldBill: (heldBillId: string): Promise<{ screen: HeldScreen; data: Record<string, unknown> }> =>
      call("heldBillsTake", heldBillId),
    discardHeldBill: (heldBillId: string): Promise<HeldBillSummary> => call("heldBillsDiscard", heldBillId),
    findSalesForReturn: (query: string): Promise<SaleSearchResult[]> => call("salesFindForReturn", query),
    getReturnableSale: (saleId: string): Promise<ReturnableSale | null> => call("salesGetReturnable", saleId),
    createSaleReturn: (input: CreateSaleReturnInput): Promise<SaleReturn> => call("salesCreateReturn", input),
    getSaleReturnDetail: (returnId: string): Promise<SaleReturnDetail | null> => call("salesGetReturnDetail", returnId),
    recordSalePayment: (input: RecordSalePaymentInput): Promise<Sale> => call("salesRecordPayment", input),
    voidSale: (saleId: string, why: DeleteReasonInput): Promise<Sale> => call("salesVoid", saleId, why),
    createPurchase: (input: CreatePurchaseInput & { amountPaid?: number }): Promise<Purchase> => call("purchasesCreate", input),
    getPurchaseDetail: (purchaseId: string): Promise<PurchaseDetail | null> => call("purchasesGetDetail", purchaseId),
    getPurchaseHistory: (purchaseId: string): Promise<BillHistoryEvent[] | null> => call("purchasesGetHistory", purchaseId),
    /** The Purchases page: bills in the range, newest first, with paid and on-credit totals. */
    listPurchases: (dateStart: number, dateEnd: number, filters?: PurchaseListFilters): Promise<PurchaseListResult> =>
      call("purchasesList", dateStart, dateEnd, filters),
    /** Before the delete box: whether this purchase can be deleted and which stock would go below zero. */
    checkPurchaseDelete: (purchaseId: string): Promise<DeleteEffects> => call("purchasesCheckDelete", purchaseId),
    voidPurchase: (purchaseId: string, why: DeleteReasonInput): Promise<Purchase> => call("purchasesVoid", purchaseId, why),
    /** Delete a sale return or a return to the supplier (owner/admin): what would change, then the delete. */
    checkReturnDelete: (kind: ReturnKind, returnId: string): Promise<DeleteEffects> => call("returnsCheckDelete", kind, returnId),
    voidReturn: (kind: ReturnKind, returnId: string, why: DeleteReasonInput): Promise<SaleReturn | PurchaseReturn> =>
      call("returnsVoid", kind, returnId, why),
    /** The Sales page. A cashier (no reports.view) gets only their own sales from today, whatever the range. */
    /** The number this till's next sale will get (shown on New Sale before saving). */
    nextInvoiceNumber: (): Promise<string> => call("salesNextNumber"),
    listSales: (dateStart: number, dateEnd: number, filters?: SaleListFilters): Promise<SaleReportResult> =>
      call("salesList", dateStart, dateEnd, filters),
    /** Open accounts (for pickers); `includeClosed` adds closed ones (Cash & Bank page). */
    /** forPayments: only accounts this till may take money into or pay from (its branch's cash, shared banks). */
    listAccounts: (options?: {
      includeClosed?: boolean;
      forPayments?: boolean;
      branchId?: string;
    }): Promise<AccountWithBalance[]> => call("accountsList", options),
    createAccount: (input: CreateAccountInput): Promise<Account> => call("accountsCreate", input),
    /** Rename, change the number, or switch Bank ⇄ Wallet. */
    updateAccount: (input: UpdateAccountInput): Promise<Account> => call("accountsUpdate", input),
    /** Close (balance must be zero; not cash) or reopen. */
    closeAccount: (input: CloseAccountInput): Promise<Account> => call("accountsClose", input),
    /** Money in or out by hand: owner's money, a loan, other income or a correction (with its entry in the books). */
    recordMoney: (input: RecordMoneyInput): Promise<MoneyEntry> => call("accountsRecordMoney", input),
    voidMoneyEntry: (entryId: string, why: DeleteReasonInput): Promise<MoneyEntry> => call("accountsVoidMoney", entryId, why),
    /** Cash & Bank → Deleted entries: who deleted each and why (reports.view). */
    listDeletedMoneyEntries: (dateStart: number, dateEnd: number, branchId?: string): Promise<DeletedMoneyEntry[]> =>
      call("accountsDeletedMoney", dateStart, dateEnd, branchId),
    /** The shop's loans with what's still owed on each. */
    listLoans: (): Promise<LoanWithBalance[]> => call("accountsLoans"),
    /** The latest money entries on Cash & Bank, newest first. */
    /** Cash & Bank → Money book: every money move in the period, newest first, a page at a time. */
    listMoneyBook: (input: ListMoneyBookInput): Promise<MoneyBook> => call("accountsMoneyBook", input),
    /** The Starting balances page: cash, banks, khata and loans "as of" a day. */
    /** Money you made (P&L), one column per period. */
    getProfitAndLoss: (periods: Period[], branchId?: string): Promise<ProfitAndLoss> =>
      call("booksProfitLoss", periods, branchId),
    /** What you own and owe, one column per day. */
    getBalanceSheet: (columns: AsOf[]): Promise<BalanceSheet> => call("booksBalanceSheet", columns),
    /** Where cash came from and went, one column per period. */
    getCashFlowStatement: (periods: Period[]): Promise<CashFlowStatement> => call("booksCashFlow", periods),
    /** What's behind a figure in those reports. */
    getBooksLines: (query: BooksLinesQuery): Promise<{ lines: BooksLine[]; more: boolean }> => call("booksLines", query),
    getSalesTaxReport: (period: Period): Promise<SalesTaxReport> => call("booksSalesTax", period),
    getSalesTaxRegister: (query: { register: TaxRegister } & Period): Promise<{ lines: TaxRegisterLine[]; more: boolean }> =>
      call("booksSalesTaxRegister", query),
    getAllTransactions: (period: Period): Promise<{ rows: TransactionRow[]; more: boolean }> =>
      call("booksAllTransactions", period),
    getAccountMovements: (group: MovementGroup, period: Period): Promise<MovementRow[]> => call("booksMovements", group, period),
    getPartyTotals: (side: PartySide, periods: Period[]): Promise<PartyTotalsRow[]> => call("booksPartyTotals", side, periods),
    getDiscounts: (periods: Period[]): Promise<DiscountsReport> => call("booksDiscounts", periods),
    getVoidsAndReturns: (period: Period): Promise<VoidOrReturnRow[]> => call("booksVoidsReturns", period),
    getStockMovement: (period: Period): Promise<StockMovementRow[]> => call("booksStockMovement", period),
    // Accountant tools (Settings → Books switches them on).
    getTrialBalance: (asOf: number): Promise<TrialBalanceRow[]> => call("booksTrialBalance", asOf),
    /** Differences between the books and the khata, Cash & Bank and stock ledgers, in plain words (none: they agree). */
    checkBooks: (): Promise<string[]> => call("booksCheck"),
    getChartOfAccounts: (): Promise<ChartAccount[]> => call("booksChart"),
    saveLedgerAccount: (input: SaveLedgerAccountInput): Promise<LedgerAccount> => call("booksSaveAccount", input),
    archiveLedgerAccount: (id: string): Promise<LedgerAccount> => call("booksArchiveAccount", id),
    restoreLedgerAccount: (id: string): Promise<LedgerAccount> => call("booksRestoreAccount", id),
    getGeneralLedger: (
      query: { ledgerAccountId: string } & Period,
    ): Promise<{ opening: number; closing: number; lines: GeneralLedgerLine[]; more: boolean }> =>
      call("booksGeneralLedger", query),
    getJournal: (query: Period | { afterClosing: true }): Promise<{ entries: JournalEntryView[]; more: boolean }> =>
      call("booksJournal", query),
    createManualJournal: (input: ManualJournalInput): Promise<ManualJournal> => call("booksManualCreate", input),
    voidManualJournal: (input: VoidManualJournalInput): Promise<ManualJournal> => call("booksManualVoid", input),
    updateBooksSettings: (input: UpdateBooksSettingsInput): Promise<BusinessProfile> => call("settingsUpdateBooks", input),
    updateAlertSettings: (input: AlertSettingsInput): Promise<BusinessProfile> => call("settingsUpdateAlerts", input),
    /** Settings → Items: stop a sale that would take stock below zero. */
    updateStockSettings: (input: UpdateStockSettingsInput): Promise<BusinessProfile> => call("settingsUpdateStock", input),
    updateShopType: (input: UpdateShopTypeInput): Promise<UpdateShopTypeResult> => call("settingsUpdateShopType", input),
    getStartingBalances: (): Promise<StartingBalances> => call("startingBalancesGet"),
    saveStartingBalances: (input: SaveStartingBalancesInput): Promise<{ changed: number }> => call("startingBalancesSave", input),
    listIncomeCategories: (): Promise<string[]> => call("accountsIncomeCategories"),
    /** Move money between two of the shop's accounts (cash ⇄ bank). */
    transferMoney: (input: TransferMoneyInput): Promise<MoneyTransfer> => call("accountsTransfer", input),
    /** The shop's logo or payment QR as base64, or null. */
    getBusinessImage: (kind: BusinessImage): Promise<string | null> => call("businessGetImage", kind),
    setBusinessImage: (kind: BusinessImage, base64: string | null): Promise<BusinessProfile> =>
      call("businessSetImage", kind, base64),
    updateBusinessProfile: (input: UpdateBusinessProfileInput): Promise<BusinessProfile> => call("settingsUpdateProfile", input),
    /** Bill header, footer, language and switches (every till). */
    updateBillSettings: (input: UpdateBillSettingsInput): Promise<BusinessProfile> => call("settingsUpdateBills", input),
    updateTaxSettings: (input: UpdateTaxSettingsInput): Promise<BusinessProfile> => call("settingsUpdateTax", input),
    /** The tax types in use, or with `{ archived: true }` the archived ones. */
    listTaxTypes: (options?: { archived?: boolean }): Promise<TaxType[]> => call("taxTypesList", options),
    saveTaxType: (input: SaveTaxTypeInput): Promise<TaxType> => call("taxTypesSave", input),
    archiveTaxType: (id: string): Promise<TaxType> => call("taxTypesArchive", id),
    restoreTaxType: (id: string): Promise<TaxType> => call("taxTypesRestore", id),
    /** FBR Digital Invoicing (online shops; the keys stay on the server). */
    getFbrSetup: (): Promise<FbrSetup> => call("fbrStatus"),
    saveFbrKey: (input: FbrSaveKeyInput): Promise<FbrSetup> => call("fbrSaveKey", input),
    removeFbrKey: (env: FbrEnv): Promise<FbrSetup> => call("fbrRemoveKey", env),
    setFbrMode: (input: FbrSetModeInput): Promise<FbrSetup> => call("fbrSetMode", input),
    /** One of FBR's lists (HS codes, units, sale types, rates…), as id + text. */
    fbrLookup: (input: FbrLookupInput): Promise<FbrOption[]> => call("fbrLookup", input),
    /** Sends one of FBR's sandbox test cases and says how it went. */
    runFbrTest: (scenario: FbrTestScenario): Promise<FbrTestResult> => call("fbrRunTest", scenario),
    /** What FBR would refuse: items without an HS code, customers without an NTN, tax types without SRO details. */
    getFbrReadiness: (): Promise<FbrReadiness> => call("fbrReadiness"),
    resendFbrBill: (saleId: string): Promise<FbrStatus | null> => call("fbrResend", saleId),
    markFbrBillSent: (input: { saleId: string; fbrInvoiceNo: string }): Promise<void> => call("fbrMarkSent", input),
    /** Rejects with why this bill can't be cancelled, before the owner cancels it on FBR's website. */
    checkFbrCancel: (saleId: string): Promise<void> => call("fbrCancelCheck", saleId),
    /** The owner cancelled it on FBR's website: deletes it here (`why` is needed unless it already is). */
    cancelFbrBill: (saleId: string, why?: DeleteReasonInput): Promise<Sale> => call("fbrCancel", saleId, why),
    /** Reports → FBR bills: bills FBR doesn't have yet, with counts. */
    listFbrBills: (): Promise<FbrBills> => call("fbrBills"),
    /** What stops a bill going to FBR with today's details (each with what to fix). */
    getFbrBillProblems: (saleId: string): Promise<FbrBillProblem[]> => call("fbrBillProblems", saleId),
    backupNow: (): Promise<BackupResult> => call("settingsBackupNow"),
    restoreBackup: (): Promise<RestoreResult> => call("settingsRestoreBackup"),
    getBackupStatus: (): Promise<BackupStatus> => call("settingsBackupStatus"),
    openBackupsFolder: (): Promise<void> => call("settingsOpenBackupsFolder"),
    getUpdateStatus: (): Promise<UpdateStatus> => call("appUpdateStatus"),
    installUpdate: (): Promise<void> => call("appUpdateInstall"),
    getSyncStatus: (): Promise<SyncStatus> => call("syncStatus"),
    syncNow: (): Promise<SyncStatus> => call("syncNow"),
    /** Puts the shop online; once stopped (or removed), puts this computer online again with the owner's login. */
    goOnline: (input: GoOnlineInput): Promise<SyncStatus> => call("syncGoOnline", input),
    /** "Stop being online": this computer keeps everything and works on its own. */
    stopOnline: (): Promise<SyncStatus> => call("syncStop"),
    joinShop: (input: JoinShopInput): Promise<JoinShopResult> => call("syncJoin", input),
    createPairingCode: (input: PairingCodeInput): Promise<PairingCode> => call("syncCreatePairingCode", input),
    /** "Scan with your phone": this computer's QR code, then whether the owner's phone approved it (it then joins). */
    startLink: (): Promise<LinkCode> => call("syncLinkStart"),
    checkLink: (): Promise<LinkStatus> => call("syncLinkCheck"),
    /** On the owner's phone: let the computer that showed the QR code join, at a branch. */
    approveLink: (input: LinkApproveInput): Promise<void> => call("syncLinkApprove", input),
    /** A phone as this till's wireless scanner (online shops): the QR code's session, then its codes as they come. */
    startPhoneScanner: (): Promise<ScannerSession> => call("scannerStart"),
    /** Waits up to ~25 s for codes. */
    receivePhoneScans: (id: string): Promise<ScannerReceive> => call("scannerReceive", id),
    stopPhoneScanner: (id: string): Promise<void> => call("scannerStop", id),
    /** On the phone: a code it read, or (none) that it is open. */
    sendPhoneScan: (input: ScannerPushInput): Promise<ScannerPushResult> => call("scannerPush", input),
    /** Newest first, 100 per page; pass the last row's createdAt to load older entries. */
    /** The signed-in user's unsaved Sale/POS/Purchase drafts (survive restarts). */
    loadDrafts: (): Promise<DraftValues> => call("draftsLoad"),
    saveDrafts: (values: DraftValues): Promise<void> => call("draftsSave", values),
    listAuditLog: (before?: AuditLogCursor): Promise<AuditLogRow[]> => call("auditList", before),
    getDayBook: (dateStart: number, dateEnd: number): Promise<DayBookRow[]> => call("reportsDayBook", dateStart, dateEnd),
    /** One cash/bank/wallet account over a period: opening, each entry with its source and the balance after it, closing. */
    getAccountStatement: (accountId: string, dateStart: number, dateEnd: number): Promise<AccountStatement> =>
      call("reportsAccountStatement", accountId, dateStart, dateEnd),
    getPartyStatement: (partyId: string, dateStart: number, dateEnd: number): Promise<PartyStatementResult> =>
      call("reportsPartyStatement", partyId, dateStart, dateEnd),
    getReceivablesAgeing: (): Promise<ReceivablesAgeing> => call("reportsAgeing"),
    getStockSummary: (branchId?: string): Promise<StockSummaryResult> => call("reportsStockSummary", branchId),
    getExpiryReport: (input: { window?: ExpiryWindow; branchId?: string }): Promise<ExpiryReport> => call("reportsExpiry", input),
    getReorderList: (): Promise<ReorderRow[]> => call("reportsReorder"),
    getProfitReport: (dateStart: number, dateEnd: number, branchId?: string): Promise<ProfitReport> =>
      call("reportsProfit", dateStart, dateEnd, branchId),
    getPartyItems: (query: PartyItemsQuery): Promise<PartyItemRow[]> => call("reportsPartyItems", query),
    getPartyItemBills: (query: PartyItemBillsQuery): Promise<PartyItemBillRow[]> => call("reportsPartyItemBills", query),
    /** Hours and weekdays come back in this computer's local time. */
    getSalesAnalytics: (dateStart: number, dateEnd: number): Promise<SalesAnalytics> =>
      call("reportsSalesAnalytics", dateStart, dateEnd, -new Date().getTimezoneOffset()),
    listUsers: (): Promise<SafeUser[]> => call("usersList"),
    createUser: (input: CreateUserInput): Promise<SafeUser> => call("usersCreate", input),
    updateUser: (input: UpdateUserInput): Promise<SafeUser> => call("usersUpdate", input),
    verifyUserPin: (input: VerifyUserPinInput): Promise<SafeUser | null> => call("usersVerifyPin", input),
    /** The logged-in user's own PIN (needs the current one). */
    changePin: (input: ChangePinInput): Promise<SafeUser> => call("usersChangePin", input),
    /** The owner gives a staff member who forgot their PIN a new one. */
    resetPin: (input: ResetPinInput): Promise<SafeUser> => call("usersResetPin", input),
    /** A new recovery code for the logged-in owner (shown once; the old one stops working). */
    newRecoveryCode: (): Promise<string> => call("usersNewRecoveryCode"),
    /** Forgotten owner PIN: null for a wrong code; otherwise the new recovery code to save. Doesn't log in. */
    recoverPin: (input: RecoverPinInput): Promise<{ recoveryCode: string } | null> => call("usersRecoverPin", input),
    /** Desktop, no recovery code either: a message for our team; asking again shows the same one while its code works. */
    askPinHelp: (userId: string): Promise<PinHelpRequest> => call("usersAskPinHelp", userId),
    /** The code our team gave back for it: same answers as recoverPin. */
    recoverPinWithHelp: (input: RecoverPinInput): Promise<{ recoveryCode: string } | null> => call("usersRecoverWithHelp", input),
    /** Where the shop stands with us (trial, paid, how to pay); null on a computer that works on its own. */
    getShopStanding: (): Promise<ShopStanding | null> => call("shopStanding"),
    /** Saves the full-page document on screen (invoice, statement) as a PDF; null if cancelled. */
    savePdf: (defaultFileName: string): Promise<string | null> => call("documentSavePdf", defaultFileName),
    openExternal: (url: string): Promise<void> => call("shellOpenExternal", url),
    listPrinters: (): Promise<PrinterInfo[]> => call("devicesListPrinters"),
    getDeviceSettings: (): Promise<DeviceSettings> => call("devicesGetSettings"),
    saveDeviceSettings: (input: DeviceSettingsInput): Promise<DeviceSettings> => call("devicesSaveSettings", input),
    /** Prints this window's printable content on a printer, without the dialog. */
    printSilently: (options: SilentPrintOptions): Promise<void> => call("devicesPrint", options),
    openCashDrawer: (reason: "sale" | "manual"): Promise<void> => call("devicesOpenDrawer", reason),
  };
}

export type AppApi = ReturnType<typeof createApi>;
