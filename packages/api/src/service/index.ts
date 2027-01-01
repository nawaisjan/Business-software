import { runAsWriter } from "@business-suite/db";
import type {
  AuditLogCursor,
  CreateSaleReturnInput,
  CreatePurchaseReturnInput,
  HeldScreen,
  HoldBillInput,
  CreateExpenseInput,
  OpenShiftInput,
  CloseShiftInput,
  RenameSaltInput,
  ShiftReport,
  DuplicateMode,
  ImportResult,
} from "@business-suite/core";
import { FBR_ENVS, formatMoney, MONEY_IN_KINDS, now, type FbrEnv, type PartyType } from "@business-suite/types";
import {
  getBusinessContext,
  findBranch,
  listBranches,
  createBranch,
  updateBranch,
  closeBranch,
  updateWarehouse,
  closeWarehouse,
  setDeviceBranch,
  updateUser,
  assertAllBranches,
  type CreateBranchInput,
  type UpdateBranchInput,
  type CloseBranchInput,
  type UpdateWarehouseInput,
  type CloseWarehouseInput,
  type SetDeviceBranchInput,
  type SetItemBranchInput,
  type SetItemAllBranchesInput,
  branchSelling,
  getItemBranches,
  setItemBranch,
  setItemAllBranches,
  type UpdateUserInput,
  getDashboardSummary,
  listPartiesWithBalance,
  createParty,
  recordPartyPayment,
  editPartyPayment,
  deletePartyPayment,
  listDeletedPartyPayments,
  getOpenBills,
  listItemsWithStock,
  type ItemsListOptions,
  findItemByCode,
  assignItemCodes,
  nextItemCode,
  createItem,
  updateItem,
  importItems,
  importParties,
  MAX_IMPORT_ROWS,
  bulkUpdateItems,
  deleteItems,
  deleteParties,
  restoreParties,
  setPartiesDetails,
  restoreItems,
  setItemsCategory,
  setItemUnit,
  createWarehouse,
  listWarehouses,
  listTransfers,
  getTransfer,
  createTransfer,
  receiveTransfer,
  closeTransfer,
  type TransferView,
  adjustItemStock,
  getItemLedger,
  listItemBatches,
  updateBatch,
  type UpdateBatchInput,
  listItemList,
  saveItemListEntry,
  archiveItemListEntry,
  listSalts,
  renameSalt,
  ITEM_LIST_KINDS,
  type ItemListKind,
  type SaveItemListEntryInput,
  type ArchiveItemListEntryInput,
  listStockMoves,
  listItemPacks,
  type ListStockMovesInput,
  getItemStockByWarehouse,
  getItemProfitSummary,
  setItemImage,
  getItemImage,
  setItemFavourite,
  listTopSellingItemIds,
  saleSetsPrices,
  createSale,
  getSaleDetail,
  getBillHistory,
  searchSales,
  getReturnableSale,
  createSaleReturn,
  getSaleReturnDetail,
  holdBill,
  createExpense,
  voidExpense,
  listExpenses,
  listExpenseCategories,
  getCurrentShift,
  openShift,
  getShiftReport,
  closeShift,
  listShifts,
  withoutExpectedCash,
  accountBalanceInTx,
  listOpenExchangeCredits,
  listHeldBills,
  takeHeldBill,
  discardHeldBill,
  searchPurchases,
  getReturnablePurchase,
  createPurchaseReturn,
  getPurchaseReturnDetail,
  recordSalePayment,
  voidSale,
  voidPurchase,
  checkPurchaseDelete,
  voidReturn,
  checkReturnDelete,
  voidStockAdjustment,
  checkStockAdjustmentDelete,
  getStockAdjustment,
  undoChequeClearing,
  type ReturnKind,
  replaceSale,
  createPurchase,
  getPurchaseDetail,
  listAccountsWithBalance,
  createAccount,
  updateAccount,
  closeAccount,
  recordMoney,
  voidMoneyEntry,
  listDeletedMoneyEntries,
  listLoans,
  listIncomeCategories,
  listMoneyBook,
  peekDocumentNumber,
  type ListMoneyBookInput,
  getStartingBalances,
  getProfitAndLoss,
  getBalanceSheet,
  getCashFlowStatement,
  getBooksLines,
  getSalesTaxReport,
  getSalesTaxRegister,
  getAllTransactions,
  getAccountMovements,
  getPartyTotals,
  getDiscounts,
  getVoidsAndReturns,
  getStockMovement,
  saveStartingBalances,
  transferMoney,
  updateBusinessProfile,
  updateBillSettings,
  updateStockSettings,
  updateShopType,
  updateTaxSettings,
  listTaxTypes,
  saveTaxType,
  archiveTaxType,
  restoreTaxType,
  setBusinessImage,
  getBusinessImage,
  BUSINESS_IMAGES,
  type BusinessImage,
  listPartyAreas,
  markPartyReminded,
  recordCheque,
  clearCheque,
  bounceCheque,
  clearCheques,
  bounceCheques,
  redepositCheque,
  cancelCheque,
  listCheques,
  type ListChequesInput,
  type RecordChequeInput,
  type ClearChequeInput,
  type ClearChequesInput,
  type BounceChequesInput,
  type BounceChequeInput,
  getSaleReport,
  getDayBook,
  getAccountStatement,
  getPartyStatement,
  updateParty,
  getReceivablesAgeing,
  getReorderList,
  getProfitReport,
  getPartyItems,
  getPartyItemBills,
  type PartyItemsQuery,
  type PartyItemBillsQuery,
  getSalesAnalytics,
  getStockSummary,
  getExpiryReport,
  type ExpiryWindow,
  listUsers,
  createUser,
  verifyUserPin,
  changeUserPin,
  resetUserPin,
  newRecoveryCode,
  recoverOwnerPin,
  recoverOwnerPinWithHelp,
  askPinHelp,
  hashPin,
  pinHelpIsOpen,
  PIN_HELP_VALID_MS,
  type PendingPinHelp,
  PinLockedError,
  recordAudit,
  listAuditLog,
  getItemSnapshot,
  undoStockMovement,
  getUserDrafts,
  saveUserDrafts,
  PermissionDeniedError,
  type RecordAuditInput,
  type AuditActor,
  assertPermission,
  hasPermission,
  type Permission,
  withoutCosts,
  authorize,
  type SafeUser,
  type AppContext,
  type Db,
  type CreatePartyInput,
  type UpdatePartyInput,
  type RecordPartyPaymentInput,
  type EditPartyPaymentInput,
  type CreateItemInput,
  type UpdateItemInput,
  type CreateSaleInput,
  type DeleteReasonInput,
  type RecordSalePaymentInput,
  type SaleListFilters,
  type PurchaseListFilters,
  listPurchases,
  type CreatePurchaseInput,
  type CreateAccountInput,
  type UpdateAccountInput,
  type CloseAccountInput,
  type RecordMoneyInput,
  type SaveStartingBalancesInput,
  type Period,
  type AsOf,
  type BooksLinesQuery,
  type TaxRegister,
  type MovementGroup,
  type PartySide,
  type TransferMoneyInput,
  type UpdateBusinessProfileInput,
  type UpdateBillSettingsInput,
  type UpdateStockSettingsInput,
  type UpdateShopTypeInput,
  type UpdateTaxSettingsInput,
  type UpdateBooksSettingsInput,
  type AlertKind,
  type AlertSettingsInput,
  getAlerts,
  parseAlertsOff,
  updateAlertSettings,
  type HomeOverviewQuery,
  getHomeOverview,
  type SaveLedgerAccountInput,
  type ManualJournalInput,
  type VoidManualJournalInput,
  getTrialBalance,
  checkBooks,
  listChartOfAccounts,
  saveLedgerAccount,
  archiveLedgerAccount,
  restoreLedgerAccount,
  getGeneralLedger,
  getJournal,
  createManualJournal,
  voidManualJournal,
  updateBooksSettings,
  checkPeriods,
  type SaveTaxTypeInput,
  type CreateUserInput,
  type VerifyUserPinInput,
  type ChangePinInput,
  type ResetPinInput,
  type RecoverPinInput,
  type BulkItemUpdate,
  changeRates,
  type ChangeRatesInput,
  type SetItemsCategoryInput,
  type SetItemUnitInput,
  type SetPartiesDetailsInput,
  type CreateWarehouseInput,
  type ListTransfersInput,
  type CreateTransferInput,
  type ReceiveTransferInput,
  type CloseTransferInput,
  type AdjustItemStockInput,
  type FbrServices,
  type FbrLookupInput,
  type FbrSaveKeyInput,
  type FbrSetModeInput,
  getFbrSetup,
  saveFbrKey,
  removeFbrKey,
  setFbrMode,
  resendFbrBill,
  markFbrBillSent,
  checkFbrCancel,
  cancelFbrBill,
  listFbrBills,
  getFbrBillProblems,
  runFbrTest,
  getFbrReadiness,
} from "@business-suite/core";
import { CHANNEL_PERMISSIONS } from "../permissions";
import type { ChannelName } from "../channels";
import type { PinHelpRequest } from "../device-types";

/**
 * The API, implemented once (plans/research/server-auth.md): every channel → core, with the
 * permission check, the audit trail and cost hiding. The desktop calls it over IPC, the server
 * over HTTP; each supplies only the session and its platform calls (printing, backups, files).
 */

/** Who is calling, from which device and business. Transports own it; calls may change it (PIN login, logout, settings). */
export interface Session {
  /** The business; null on a desktop before its first-run setup. */
  context: AppContext | null;
  /** The signed-in user (set only by a real PIN or password check). */
  user: SafeUser | null;
  /** The device the call comes from; null on a desktop before setup. `browser`: a web browser, not a till. */
  device: { id: string; code: string; browser?: boolean } | null;
}

/** Calls that depend on where the app runs (this computer's files, printers, backups, first-run setup). */
export const PLATFORM_CHANNELS = [
  "onboardingComplete",
  "imagesPick",
  "documentSavePdf",
  "shellOpenExternal",
  "settingsBackupNow",
  "settingsRestoreBackup",
  "settingsBackupStatus",
  "settingsOpenBackupsFolder",
  "appUpdateStatus",
  "appUpdateInstall",
  "devicesListPrinters",
  "devicesGetSettings",
  "devicesSaveSettings",
  "devicesPrint",
  "devicesOpenDrawer",
  "shopStanding",
  "syncStatus",
  "syncNow",
  "syncGoOnline",
  "syncStop",
  "syncJoin",
  "syncCreatePairingCode",
  "syncLinkStart",
  "syncLinkCheck",
  "syncLinkApprove",
  "scannerStart",
  "scannerReceive",
  "scannerStop",
  "scannerPush",
] as const satisfies readonly ChannelName[];
export type PlatformChannel = (typeof PLATFORM_CHANNELS)[number];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler<Extra> = (session: Session, extra: Extra, ...args: any[]) => unknown;
/** A transport's implementation of the platform calls; `extra` is whatever it passes along (the desktop: the IPC event). */
export type PlatformHandlers<Extra> = Record<PlatformChannel, Handler<Extra>>;

export type AuditEntry = Omit<RecordAuditInput, "businessId" | "actor" | "deviceCode">;

export interface Service<Extra> {
  /** Runs a channel for `session`: checks access, stamps the writer, calls the handler. */
  call(channel: ChannelName, session: Session, extra: Extra, args: unknown[]): Promise<unknown>;
  /** Appends to the activity log for `session` (the actor defaults to its user). */
  audit(session: Session, entry: AuditEntry, actor?: AuditActor | null): Promise<void>;
}

/** Which of the shop's pictures a call means; anything unknown is refused, never read as a column. */
function imageKind(kind: unknown): BusinessImage {
  if (!BUSINESS_IMAGES.includes(kind as BusinessImage)) throw new Error("Unknown picture.");
  return kind as BusinessImage;
}

/** Who is deleting, and at which branch (plans/research/bills.md "Deleted bills"). */
const deleteCtx = (s: Session) => ({ ...branchCtx(s), userId: s.user?.id });

function returnKind(kind: unknown): ReturnKind {
  if (kind !== "sale" && kind !== "purchase") throw new Error("That return can't be found.");
  return kind;
}

function requireContext(session: Session): AppContext {
  if (!session.context) throw new Error("This business isn't set up yet.");
  return session.context;
}

/** The shop and the till's branch, for writers that must keep cash in the branch's own drawer. */
const branchCtx = (s: Session) => {
  const ctx = requireContext(s);
  return { businessId: ctx.business.id, branchId: ctx.branchId };
};

/**
 * The branch a list, report or Home shows (plans/research/branches.md, B4): staff tied to one branch
 * always see theirs, whatever was asked; everyone else sees the branch they picked, or all.
 */
const viewBranch = (s: Session, picked?: string | null) => s.user?.branchId ?? (picked || undefined);

/** Who moves stock: branch staff only move their own branch's stock (checked in core). */
const transferCtx = (s: Session) => ({
  businessId: requireContext(s).business.id,
  userId: s.user?.id,
  userName: s.user?.name,
  userBranchId: s.user?.branchId ?? null,
});

/** Rows sent for import: an array within the size limit (the screen checks this too). */
function importRows(rows: unknown): unknown[] {
  if (!Array.isArray(rows)) throw new Error("Nothing to import.");
  if (rows.length > MAX_IMPORT_ROWS)
    throw new Error(`A file can have at most ${MAX_IMPORT_ROWS} rows. Split it into smaller files.`);
  return rows;
}

const importSummary = (r: ImportResult) => ({
  created: r.created,
  updated: r.updated,
  skipped: r.skipped,
  failedRows: r.errors.length,
});
const canSeeCosts = (s: Session) => hasPermission(s.user?.role, "costs.view");
/** Items a customer bought, and the bills behind one item: the bought side needs purchases.view. */
const partyItemsInput = (s: Session, query: PartyItemsQuery) => {
  if (query.side === "bought" && !hasPermission(s.user?.role, "purchases.view"))
    throw new PermissionDeniedError("purchases.view");
  return {
    businessId: requireContext(s).business.id,
    partyId: query.partyId ? String(query.partyId) : undefined,
    side: query.side === "bought" ? ("bought" as const) : ("sold" as const),
    dateStart: Number(query.dateStart),
    dateEnd: Number(query.dateEnd),
    branchId: viewBranch(s, query.branchId),
  };
};
/** Shifts: blind count — the expected cash of an open shift is only for people with report access. */
const shiftView = (s: Session, report: ShiftReport) =>
  hasPermission(s.user?.role, "reports.view") ? report : withoutExpectedCash(report);
/** Drafts are always the signed-in user's own (the user comes from the session, never the caller). */
const draftsKey = (s: Session) => ({ businessId: requireContext(s).business.id, userId: s.user!.id });

export interface ServiceOptions {
  /** The server's FBR link (encrypted PRAL keys, calls to FBR); a desktop has none (FBR is set up in the online shop). */
  fbr?: FbrServices;
  /** "Forgot PIN" with our help, on a shop's own computer; the web proves the owner with their password instead. */
  pinHelp?: PinHelpDesk;
  /**
   * The shop's tills whose app is too old for batches (names). The server knows them; a till asks the
   * server while the shop is online. None when nobody can tell (a shop that was never online).
   */
  oldTillsForBatches?: (businessId: string) => Promise<string[]>;
}

/** What this computer keeps while an owner waits for our code (a local file, never synced). */
export type AskedPinHelp = PendingPinHelp & { message: string };
export interface PinHelpDesk {
  /** Our public key: only our Admin panel reads the messages (core users/pin-help.ts). */
  publicKey: string;
  /** Our WhatsApp number (set in the Admin panel), or "" when this computer never heard it. */
  whatsApp(): Promise<string>;
  read(): AskedPinHelp | null;
  write(asked: AskedPinHelp | null): void;
}

function fbrEnv(env: unknown): FbrEnv {
  if (!FBR_ENVS.includes(env as FbrEnv)) throw new Error("Unknown FBR key.");
  return env as FbrEnv;
}

export function createService<Extra>(db: Db, platform: PlatformHandlers<Extra>, options: ServiceOptions = {}): Service<Extra> {
  const fbr = () => {
    if (!options.fbr) throw new Error("Set up FBR in your online shop.");
    return options.fbr;
  };
  const pinHelp = () => {
    if (!options.pinHelp) throw new Error("This works on the shop's computer, not in the browser.");
    return options.pinHelp;
  };
  /**
   * Appends an activity-log entry (plans/research/audit-and-backups.md). Written right after the
   * action succeeds; a failed audit write is logged but never undoes or blocks the action itself.
   */
  async function audit(s: Session, entry: AuditEntry, actor: AuditActor | null = s.user) {
    try {
      await recordAudit(db, {
        ...entry,
        businessId: s.context?.business.id ?? null,
        actor: actor ? { id: actor.id, name: actor.name } : null,
        deviceCode: s.device?.code,
      });
    } catch (err) {
      console.error("Activity log write failed:", err);
    }
  }

  /** A forgotten owner PIN, however they prove it's them: the same answer (null: wrong code) and the same trail. */
  async function recoverPin(
    s: Session,
    { userId }: RecoverPinInput,
    codeName: string,
    recover: (businessId: string) => ReturnType<typeof recoverOwnerPin>,
  ): Promise<{ recoveryCode: string } | null> {
    const businessId = requireContext(s).business.id;
    const staffName = (await listUsers(db, businessId)).find((u) => u.id === userId)?.name ?? "Unknown user";
    try {
      const recovered = await recover(businessId);
      if (!recovered) {
        await audit(
          s,
          { action: "auth.recoveryFailed", summary: `Wrong ${codeName} for ${staffName}`, details: { userId } },
          null,
        );
        return null;
      }
      await audit(
        s,
        {
          action: "auth.pinRecovered",
          entityType: "user",
          entityId: recovered.user.id,
          summary: `${recovered.user.name} set a new PIN with the ${codeName}`,
        },
        recovered.user,
      );
      return { recoveryCode: recovered.recoveryCode };
    } catch (err) {
      if (err instanceof PinLockedError) {
        await audit(
          s,
          {
            action: "auth.locked",
            summary: `PIN login locked for ${staffName}`,
            details: { userId, retryAfterMs: err.retryAfterMs },
          },
          null,
        );
      }
      throw err;
    }
  }

  /** One activity-log row per transfer action: "Sent TR-A-000001: Main Branch · Shop → Karachi · Shop (2 items)". */
  function auditTransfer(s: Session, action: string, t: TransferView, what: string, extra: object = {}) {
    const place = (name: string, branch: string | null) => (branch ? `${branch} · ${name}` : name);
    return audit(s, {
      action,
      entityType: "stock_transfer",
      entityId: t.id,
      summary: `${what} ${t.number}: ${place(t.fromName, t.fromBranchName)} → ${place(t.toName, t.toBranchName)} (${
        t.lines.length === 1 ? "1 item" : `${t.lines.length} items`
      })`,
      details: { status: t.status, lines: t.lines.map(({ itemId, name, sent }) => ({ itemId, name, sent })), ...extra },
    });
  }

  /** Re-reads the session's business and branch (after branches or this till's branch change). */
  async function refreshContext(s: Session) {
    if (s.context) s.context = (await getBusinessContext(db, s.context.business.id, s.device?.id)) ?? s.context;
  }

  /** A Branch Manager may change only their own branch's shop and godowns. */
  async function assertOwnPlace(s: Session, businessId: string, placeId: string) {
    const place = (await listWarehouses(db, { businessId, branchId: s.user!.branchId! })).find((p) => p.id === placeId);
    if (!place) assertAllBranches(s.user);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handlers: Record<Exclude<ChannelName, PlatformChannel>, (session: Session, ...args: any[]) => unknown> = {
    onboardingGetStatus: async (s) => s.context,

    authLogout: async (s) => {
      if (s.user) await audit(s, { action: "auth.logout", summary: `${s.user.name} logged out` });
      s.user = null;
    },

    dashboardOverview: async (s, query: HomeOverviewQuery) =>
      getHomeOverview(db, requireContext(s).business.id, { ...query, branchId: viewBranch(s, query?.branchId) }),

    // Each type only for those who may open what it points to, and only if the owner left it on.
    alertsList: async (s) => {
      const { business } = requireContext(s);
      const off = parseAlertsOff(business.alertsOff);
      const allowed: [AlertKind, Permission][] = [
        ["low_stock", "items.view"],
        ["overdue", "reports.view"],
        // Money, so not for the godown (a stock keeper has parties.view for suppliers).
        ["cheques", "dashboard.view"],
        ["transfers", "inventory.adjust"],
        // Whoever may delete bills is told when staff do (plans/research/bills.md "Deleted bills").
        ["deleted_bills", "sales.void"],
        // Whoever may send a bill again (Reports → FBR bills).
        ["fbr", "settings.manage"],
        // Whoever may open the expiry report.
        ["expiry", "reports.view"],
      ];
      const kinds = allowed.filter(([k, p]) => !off.includes(k) && hasPermission(s.user?.role, p)).map(([k]) => k);
      return getAlerts(db, business.id, kinds, now(), requireContext(s).branchId, s.user?.id ?? null);
    },

    dashboardSummary: async (s) => {
      const activeCtx = requireContext(s);
      const today = new Date(now());
      const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
      const todayEnd = todayStart + 24 * 60 * 60 * 1000;
      // Today's sales are the till's branch (the cashier's Home); people who see every branch view the one they picked.
      return getDashboardSummary(db, { businessId: activeCtx.business.id, todayStart, todayEnd, branchId: activeCtx.branchId });
    },

    partiesList: async (s, search?: string, options?: { deleted?: boolean }) => {
      return listPartiesWithBalance(db, {
        businessId: requireContext(s).business.id,
        search,
        deleted: options?.deleted === true,
      });
    },

    partiesDelete: async (s, partyIds: string[]) => {
      const result = await deleteParties(db, { businessId: requireContext(s).business.id }, partyIds);
      if (result.deleted.length > 0)
        await audit(s, {
          action: "parties.delete",
          summary: `Deleted ${result.deleted.length} customer${result.deleted.length === 1 ? "" : "s"}/supplier${result.deleted.length === 1 ? "" : "s"}`,
          details: { deleted: result.deleted, keptWithBalance: result.withBalance },
        });
      return result;
    },

    partiesRestore: async (s, partyIds: string[]) => {
      const restored = await restoreParties(db, { businessId: requireContext(s).business.id }, partyIds);
      if (restored > 0)
        await audit(s, {
          action: "parties.restore",
          summary: `Restored ${restored} deleted customer${restored === 1 ? "" : "s"}/supplier${restored === 1 ? "" : "s"}`,
          details: { partyIds },
        });
      return restored;
    },

    partiesSetDetails: async (s, input: SetPartiesDetailsInput) => {
      const changed = await setPartiesDetails(db, { businessId: requireContext(s).business.id }, input);
      if (changed > 0)
        await audit(s, {
          action: "parties.setDetails",
          summary: `Changed ${changed} customer${changed === 1 ? "" : "s"}/supplier${changed === 1 ? "" : "s"}`,
          details: input,
        });
      return changed;
    },

    partiesCreate: async (s, input: CreatePartyInput) => {
      return createParty(db, { businessId: requireContext(s).business.id }, input);
    },

    partiesImport: async (s, rows: unknown[], options: { duplicates: DuplicateMode; defaultType: PartyType }) => {
      const result = await importParties(db, requireContext(s).business.id, importRows(rows), {
        duplicates: options?.duplicates === "update" ? "update" : "skip",
        defaultType: options?.defaultType === "supplier" ? "supplier" : "customer",
      });
      await audit(s, {
        action: "parties.import",
        summary: `Imported parties from a file: ${result.created} new, ${result.updated} updated, ${result.skipped} skipped`,
        details: importSummary(result),
      });
      return result;
    },

    partiesUpdate: async (s, input: UpdatePartyInput) => {
      const { before, after } = await updateParty(db, requireContext(s).business.id, input);
      const fields = [
        "name",
        "type",
        "phone",
        "address",
        "taxId",
        "strn",
        "province",
        "advanceTax",
        "area",
        "creditLimit",
        "creditDays",
        "remindersOff",
      ] as const;
      const changes = Object.fromEntries(
        fields.filter((f) => before[f] !== after[f]).map((f) => [f, { from: before[f], to: after[f] }]),
      );
      if (Object.keys(changes).length) {
        await audit(s, {
          action: "party.update",
          entityType: "party",
          entityId: after.id,
          summary: `Edited ${after.name}: ${Object.keys(changes).join(", ")}`,
          details: changes,
        });
      }
      return after;
    },

    /** One party's ageing row (null when they owe nothing). */
    partiesCredit: async (s, partyId: string) =>
      (await getReceivablesAgeing(db, requireContext(s).business.id, { partyId: String(partyId) })).rows[0] ?? null,

    /** The bills a payment can be linked to ("Choose bills"), oldest first. */
    partiesOpenBills: async (s, query: { partyId: string; entryId?: string }) =>
      getOpenBills(db, requireContext(s).business.id, {
        partyId: String(query?.partyId ?? ""),
        entryId: query?.entryId ? String(query.entryId) : undefined,
      }),

    partiesRecordPayment: async (s, input: RecordPartyPaymentInput) => {
      // A settlement discount writes off part of a balance: the same permission as a bill discount.
      if (input?.discount) assertPermission(s.user, "sales.discount");
      const entry = await recordPartyPayment(db, branchCtx(s), input);
      if (input.discount) {
        await audit(s, {
          action: "payment.discount",
          entityType: "ledger_entry",
          entityId: entry.id,
          summary: `Khata payment of Rs ${input.amount} settled with a Rs ${input.discount} discount`,
          details: { partyId: input.partyId, amount: input.amount, discount: input.discount, direction: input.direction },
        });
      }
      return entry;
    },

    partiesEditPayment: async (s, input: EditPartyPaymentInput) => {
      if (input?.discount) assertPermission(s.user, "sales.discount");
      const corrected = await editPartyPayment(db, branchCtx(s), input);
      await audit(s, {
        action: "payment.edit",
        entityType: "ledger_entry",
        entityId: input.entryId,
        summary: `Edited khata payment (now Rs ${input.amount})`,
        // The original entry is never changed (append-only), so it stays the "before" record.
        details: {
          originalEntryId: input.entryId,
          newEntryId: corrected.id,
          amount: input.amount,
          discount: input.discount ?? 0,
          direction: input.direction,
          accountId: input.accountId,
          note: input.notes ?? null,
          links: input.links ?? [],
        },
      });
      return corrected;
    },

    partiesDeletePayment: async (s, entryId: string, why: DeleteReasonInput) => {
      const result = await deletePartyPayment(db, deleteCtx(s), entryId, why ?? ({} as DeleteReasonInput));
      await audit(s, {
        action: "payment.delete",
        entityType: "ledger_entry",
        entityId: entryId,
        summary: "Deleted a khata payment (reversed)",
        details: { entryId, reason: why?.reason, note: why?.note },
      });
      return result;
    },

    partiesDeletedPayments: async (s, partyId: string) =>
      listDeletedPartyPayments(db, { businessId: requireContext(s).business.id, partyId: String(partyId) }),

    partiesAreas: async (s) => listPartyAreas(db, requireContext(s).business.id),

    partiesMarkReminded: async (s, partyId: string) => markPartyReminded(db, requireContext(s).business.id, String(partyId)),

    chequesList: async (s, input?: ListChequesInput) => listCheques(db, requireContext(s).business.id, input ?? {}),

    chequesRecord: async (s, input: RecordChequeInput) => {
      const cheque = await recordCheque(db, { businessId: requireContext(s).business.id }, input);
      await audit(s, {
        action: "cheque.record",
        entityType: "cheque",
        entityId: cheque.id,
        summary: `Cheque ${cheque.number} (${cheque.bank}) ${cheque.direction === "in" ? "received" : "given"}: ${formatMoney(cheque.amount)}`,
        details: {
          partyId: cheque.partyId,
          number: cheque.number,
          bank: cheque.bank,
          amount: cheque.amount,
          chequeDate: cheque.chequeDate,
        },
      });
      return cheque;
    },

    chequesClear: async (s, input: ClearChequeInput) => {
      const cheque = await clearCheque(db, { businessId: requireContext(s).business.id }, input);
      await audit(s, {
        action: "cheque.clear",
        entityType: "cheque",
        entityId: cheque.id,
        summary: `Cheque ${cheque.number} cleared: ${formatMoney(cheque.amount)}`,
        details: { accountId: input.accountId, date: input.date },
      });
      return cheque;
    },

    chequesBounce: async (s, input: BounceChequeInput) => {
      const cheque = await bounceCheque(db, { businessId: requireContext(s).business.id }, input);
      await audit(s, {
        action: "cheque.bounce",
        entityType: "cheque",
        entityId: cheque.id,
        summary: `Cheque ${cheque.number} bounced${input.reason ? ` (${input.reason})` : ""}${input.charge ? `, Rs ${input.charge} charge added` : ""}`,
        details: { reason: input.reason ?? null, charge: input.charge ?? 0, date: input.date },
      });
      return cheque;
    },

    chequesClearMany: async (s, input: ClearChequesInput) => {
      const result = await clearCheques(db, { businessId: requireContext(s).business.id }, input);
      if (result.done.length > 0)
        await audit(s, {
          action: "cheque.clear",
          summary: `${result.done.length} cheques cleared: ${formatMoney(result.done.reduce((sum, c) => sum + c.amount, 0))}`,
          details: {
            numbers: result.done.map((c) => c.number),
            accountId: input.accountId,
            date: input.date,
            skipped: result.skipped,
          },
        });
      return result;
    },

    chequesBounceMany: async (s, input: BounceChequesInput) => {
      const result = await bounceCheques(db, { businessId: requireContext(s).business.id }, input);
      if (result.done.length > 0)
        await audit(s, {
          action: "cheque.bounce",
          summary: `${result.done.length} cheques bounced${input.reason ? ` (${input.reason})` : ""}`,
          details: {
            numbers: result.done.map((c) => c.number),
            reason: input.reason ?? null,
            date: input.date,
            skipped: result.skipped,
          },
        });
      return result;
    },

    chequesRedeposit: async (s, chequeId: string) => {
      const cheque = await redepositCheque(db, { businessId: requireContext(s).business.id }, chequeId);
      await audit(s, {
        action: "cheque.redeposit",
        entityType: "cheque",
        entityId: cheque.id,
        summary: `Cheque ${cheque.number} deposited again`,
      });
      return cheque;
    },

    chequesCancel: async (s, chequeId: string, why: DeleteReasonInput) => {
      const cheque = await cancelCheque(db, deleteCtx(s), chequeId, why ?? ({} as DeleteReasonInput));
      await audit(s, {
        action: "cheque.cancel",
        entityType: "cheque",
        entityId: cheque.id,
        summary: `Cheque ${cheque.number} cancelled`,
        details: { amount: cheque.amount, partyId: cheque.partyId, reason: why?.reason, note: why?.note },
      });
      return cheque;
    },

    chequesUndoClearing: async (s, chequeId: string, why: DeleteReasonInput) => {
      const cheque = await undoChequeClearing(db, deleteCtx(s), chequeId, why ?? ({} as DeleteReasonInput));
      await audit(s, {
        action: "cheque.undo_clearing",
        entityType: "cheque",
        entityId: cheque.id,
        summary: `Cheque ${cheque.number} clearing undone (${formatMoney(cheque.amount)})`,
        details: { amount: cheque.amount, partyId: cheque.partyId, reason: why?.reason, note: why?.note },
      });
      return cheque;
    },

    itemsList: async (s, search?: string, options?: ItemsListOptions) => {
      const ctx = requireContext(s);
      const rows = await listItemsWithStock(db, {
        businessId: ctx.business.id,
        search,
        branchId: options?.sellHere ? ctx.branchId : options?.branchView ? viewBranch(s, options.branchId) : undefined,
        deleted: options?.deleted,
      });
      return canSeeCosts(s) ? rows : rows.map(withoutCosts);
    },

    // A scan at the till: the item at this branch's price, and whether this branch sells it.
    itemsFindByCode: async (s, code: string) => {
      const ctx = requireContext(s);
      const found = await findItemByCode(db, ctx.business.id, String(code));
      if (!found) return null;
      const here = (await branchSelling(db, ctx.business.id, ctx.branchId, [found.item.id])).get(found.item.id)!;
      const item = { ...found.item, salePrice: here.salePrice };
      return { ...found, item: canSeeCosts(s) ? item : withoutCosts(item), soldHere: here.sold };
    },

    itemsBranches: async (s, itemId: string) => getItemBranches(db, requireContext(s).business.id, String(itemId)),

    // A Branch Manager sets only their own branch's range and price.
    itemsSetBranch: async (s, input: SetItemBranchInput) => {
      if (s.user?.branchId !== input.branchId) assertAllBranches(s.user);
      const businessId = requireContext(s).business.id;
      const before = await getItemBranches(db, businessId, input.itemId);
      const row = await setItemBranch(db, businessId, input);
      const branch = before?.branches.find((b) => b.branchId === input.branchId);
      await audit(s, {
        action: "item.branch",
        entityType: "item",
        entityId: input.itemId,
        summary: `${before?.name ?? "Item"} at ${branch?.name ?? "a branch"}: ${
          row.sold ? (row.salePrice != null ? `sold at ${formatMoney(row.salePrice)}` : "sold at the item's price") : "not sold"
        }`,
        details: {
          branchId: input.branchId,
          before: branch && { sold: branch.sold, price: branch.ownPrice },
          after: { sold: row.sold, price: row.salePrice },
        },
      });
      return row;
    },

    itemsSetAllBranches: async (s, input: SetItemAllBranchesInput) => {
      assertAllBranches(s.user);
      const item = await setItemAllBranches(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "item.allBranches",
        entityType: "item",
        entityId: item.id,
        summary: `${input.allBranches ? "New branches sell" : "New branches don't sell"} ${item.name}`,
      });
      return item;
    },

    itemsAssignCodes: async (s, itemIds: string[]) => assignItemCodes(db, { businessId: requireContext(s).business.id }, itemIds),

    itemsNextCode: async (s) => nextItemCode(db, requireContext(s).business.id),

    itemsCreate: async (s, input: CreateItemInput) => {
      const activeCtx = requireContext(s);
      const item = await createItem(db, { businessId: activeCtx.business.id, warehouseId: activeCtx.warehouseId }, input);
      await audit(s, {
        action: "item.create",
        entityType: "item",
        entityId: item.id,
        summary: `Added item ${item.name}`,
        details: {
          salePrice: input.salePrice,
          purchasePrice: input.purchasePrice ?? null,
          openingStock: input.openingStock ?? 0,
        },
      });
      return item;
    },

    itemsUpdate: async (s, itemId: string, input: UpdateItemInput) => {
      const businessId = requireContext(s).business.id;
      const before = await getItemSnapshot(db, businessId, itemId);
      const updated = await updateItem(db, { businessId }, itemId, input);
      const after = await getItemSnapshot(db, businessId, itemId);
      await audit(s, {
        action: "item.update",
        entityType: "item",
        entityId: itemId,
        summary: `Edited item ${after?.name ?? before?.name ?? ""}`.trim(),
        details: { before, after },
      });
      return updated;
    },

    itemsImport: async (s, rows: unknown[], duplicates: DuplicateMode) => {
      const activeCtx = requireContext(s);
      const result = await importItems(
        db,
        { businessId: activeCtx.business.id, warehouseId: activeCtx.warehouseId },
        importRows(rows),
        duplicates === "update" ? "update" : "skip",
      );
      await audit(s, {
        action: "items.import",
        summary: `Imported items from a file: ${result.created} new, ${result.updated} updated, ${result.skipped} skipped`,
        details: importSummary(result),
      });
      return result;
    },

    itemsBulkUpdate: async (s, updates: BulkItemUpdate[]) => {
      const activeCtx = requireContext(s);
      const before = await Promise.all(
        updates.map(async (u) => ({ itemId: u.itemId, ...(await getItemSnapshot(db, activeCtx.business.id, u.itemId)) })),
      );
      const changed = await bulkUpdateItems(
        db,
        { businessId: activeCtx.business.id, warehouseId: activeCtx.warehouseId },
        updates,
      );
      await audit(s, {
        action: "items.bulkUpdate",
        summary: `Bulk-edited ${changed} items`,
        details: { before, changes: updates },
      });
      return changed;
    },

    itemsChangeRates: async (s, input: ChangeRatesInput) => {
      const result = await changeRates(db, branchCtx(s), input);
      if (result.changed.length) {
        const n = result.changed.length;
        await audit(s, {
          action: "items.rates",
          summary: `${input.undo ? "Put back" : "Changed"} the price of ${n} ${n === 1 ? "item" : "items"} (Today's rates)`,
          details: { changed: result.changed, skipped: result.skipped },
        });
      }
      return result;
    },

    itemsDelete: async (s, itemIds: string[]) => {
      const result = await deleteItems(db, { businessId: requireContext(s).business.id }, itemIds);
      if (result.deleted.length > 0)
        await audit(s, {
          action: "items.delete",
          summary: `Deleted ${result.deleted.length} item${result.deleted.length === 1 ? "" : "s"}`,
          details: { deleted: result.deleted, keptWithStock: result.withStock },
        });
      return result;
    },

    itemsRestore: async (s, itemIds: string[]) => {
      const restored = await restoreItems(db, { businessId: requireContext(s).business.id }, itemIds);
      if (restored > 0)
        await audit(s, {
          action: "items.restore",
          summary: `Restored ${restored} deleted item${restored === 1 ? "" : "s"}`,
          details: { itemIds },
        });
      return restored;
    },

    itemsSetCategory: async (s, input: SetItemsCategoryInput) => {
      const ctx = requireContext(s);
      const before = await Promise.all(
        input.itemIds.map(async (itemId) => ({ itemId, ...(await getItemSnapshot(db, ctx.business.id, itemId)) })),
      );
      const changed = await setItemsCategory(db, { businessId: ctx.business.id }, input);
      await audit(s, {
        action: "items.setCategory",
        summary: `Set the category of ${changed} items`,
        details: { before, categoryId: input.categoryId },
      });
      return changed;
    },

    itemsSetUnit: async (s, input: SetItemUnitInput) => {
      const result = await setItemUnit(db, { businessId: requireContext(s).business.id }, input);
      if (result.changed) {
        await audit(s, {
          action: "item.update",
          entityType: "item",
          entityId: input.itemId,
          summary: `Set the unit of ${result.itemName} to ${result.unitName}`,
          details: { unitId: result.unitId, unitName: result.unitName, beforeUnitId: input.currentUnitId },
        });
      }
      return result;
    },

    itemsGetLedger: async (s, itemId: string) => {
      return getItemLedger(db, { businessId: requireContext(s).business.id, itemId });
    },

    itemsPacks: async (s) => listItemPacks(db, requireContext(s).business.id),

    itemsBatches: async (s, input: { itemId: string; branchId?: string | null }) =>
      listItemBatches(db, {
        businessId: requireContext(s).business.id,
        itemId: input.itemId,
        branchId: viewBranch(s, input.branchId),
      }),

    itemsUpdateBatch: async (s, input: UpdateBatchInput) => {
      const businessId = requireContext(s).business.id;
      const { before, after } = await updateBatch(db, businessId, input);
      const fields = (b: typeof before) => ({
        batchNo: b.batchNo,
        expiresOn: b.expiresOn,
        manufacturedOn: b.manufacturedOn,
        stopped: !!b.stoppedAt,
      });
      await audit(s, {
        action: "items.updateBatch",
        entityType: "item",
        entityId: after.itemId,
        summary:
          !!before.stoppedAt !== !!after.stoppedAt
            ? `${after.stoppedAt ? "Stopped" : "Allowed"} selling batch ${after.batchNo}`
            : `Changed batch ${before.batchNo}`,
        details: { batchId: after.id, before: fields(before), after: fields(after) },
      });
      const { batches } = await listItemBatches(db, { businessId, itemId: after.itemId });
      return batches.find((b) => b.id === after.id)!;
    },

    itemsStockMoves: async (s, input: ListStockMovesInput) => listStockMoves(db, requireContext(s).business.id, input),

    itemsGetStockByWarehouse: async (s, itemId: string) => {
      return getItemStockByWarehouse(db, { businessId: requireContext(s).business.id, itemId });
    },

    itemsGetProfitSummary: async (s, itemId: string, dateStart: number, dateEnd: number) => {
      return getItemProfitSummary(db, { businessId: requireContext(s).business.id, itemId, dateStart, dateEnd });
    },

    warehousesList: async (s, scope?: "branch") => {
      const ctx = requireContext(s);
      return listWarehouses(db, { businessId: ctx.business.id, branchId: scope === "branch" ? ctx.branchId : undefined });
    },

    // Branches (plans/research/branches.md). A Branch Manager may manage their own branch's godowns only.
    warehousesCreate: async (s, input: CreateWarehouseInput) => {
      if (s.user?.branchId !== input.branchId) assertAllBranches(s.user);
      const place = await createWarehouse(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "warehouse.create",
        entityType: "warehouse",
        entityId: place.id,
        summary: `Added godown ${place.name}`,
        details: { branchId: place.branchId },
      });
      return place;
    },
    warehousesUpdate: async (s, input: UpdateWarehouseInput) => {
      const businessId = requireContext(s).business.id;
      if (s.user?.branchId) await assertOwnPlace(s, businessId, input.id);
      const place = await updateWarehouse(db, businessId, input);
      await audit(s, {
        action: "warehouse.update",
        entityType: "warehouse",
        entityId: place.id,
        summary: `Changed ${place.name}`,
        details: input,
      });
      return place;
    },
    warehousesClose: async (s, input: CloseWarehouseInput) => {
      const businessId = requireContext(s).business.id;
      if (s.user?.branchId) await assertOwnPlace(s, businessId, input.id);
      const place = await closeWarehouse(db, businessId, input);
      await audit(s, {
        action: input.closed ? "warehouse.close" : "warehouse.reopen",
        entityType: "warehouse",
        entityId: place.id,
        summary: `${input.closed ? "Closed" : "Reopened"} ${place.name}`,
      });
      return place;
    },
    branchesList: async (s) => listBranches(db, requireContext(s).business.id),
    branchesCreate: async (s, input: CreateBranchInput) => {
      assertAllBranches(s.user);
      const branch = await createBranch(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "branch.create",
        entityType: "branch",
        entityId: branch.id,
        summary: `Added branch ${branch.name}`,
        details: input,
      });
      await refreshContext(s);
      return branch;
    },
    branchesUpdate: async (s, input: UpdateBranchInput) => {
      assertAllBranches(s.user);
      const branch = await updateBranch(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "branch.update",
        entityType: "branch",
        entityId: branch.id,
        summary: `Changed branch ${branch.name}`,
        details: input,
      });
      await refreshContext(s);
      return branch;
    },
    branchesClose: async (s, input: CloseBranchInput) => {
      assertAllBranches(s.user);
      const branch = await closeBranch(db, requireContext(s).business.id, input);
      await audit(s, {
        action: input.closed ? "branch.close" : "branch.reopen",
        entityType: "branch",
        entityId: branch.id,
        summary: `${input.closed ? "Closed" : "Reopened"} branch ${branch.name}`,
      });
      await refreshContext(s);
      return branch;
    },
    devicesSetBranch: async (s, input: SetDeviceBranchInput) => {
      assertAllBranches(s.user);
      const device = await setDeviceBranch(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "device.moveBranch",
        entityType: "device",
        entityId: device.id,
        summary: `Moved ${device.name} (${device.code}) to another branch`,
        details: { branchId: input.branchId },
      });
      // This till's own branch changed: it sells from the new branch's shop and drawer from now on.
      if (device.id === s.device?.id) await refreshContext(s);
      return device;
    },

    transfersList: async (s, input: ListTransfersInput) => listTransfers(db, requireContext(s).business.id, input ?? {}),

    transfersGet: async (s, id: string) => getTransfer(db, requireContext(s).business.id, String(id)),

    transfersCreate: async (s, input: CreateTransferInput) => {
      const transfer = await createTransfer(db, transferCtx(s), input);
      await auditTransfer(s, "stock.transfer", await getTransfer(db, transfer.businessId, transfer.id), "Sent");
      return transfer;
    },

    transfersReceive: async (s, input: ReceiveTransferInput) => {
      const view = await receiveTransfer(db, transferCtx(s), input);
      await auditTransfer(s, "stock.transfer.receive", view, "Received", { lines: input.lines });
      return view;
    },

    transfersClose: async (s, input: CloseTransferInput) => {
      const view = await closeTransfer(db, transferCtx(s), input);
      const what = !view.betweenBranches
        ? "Took back"
        : input.mode === "return"
          ? "Sent back the rest of"
          : "Wrote off as lost the rest of";
      await auditTransfer(s, "stock.transfer.close", view, what, { mode: input.mode, note: input.note });
      return view;
    },

    inventoryUndoMovement: async (s, entryIds: string[]) => {
      const businessId = requireContext(s).business.id;
      const ids = Array.isArray(entryIds) ? entryIds.map(String) : [];
      const reversals = await undoStockMovement(db, { businessId }, ids);
      const itemId = reversals[0]!.itemId;
      const name = (await getItemSnapshot(db, businessId, itemId))?.name ?? "item";
      await audit(s, {
        action: "stock.undo",
        entityType: "item",
        entityId: itemId,
        summary: `Undid a stock change for ${name}`,
        details: { entryIds: ids },
      });
      return reversals;
    },

    inventoryAdjustStock: async (s, input: AdjustItemStockInput) => {
      const businessId = requireContext(s).business.id;
      const result = await adjustItemStock(db, { businessId }, input);
      const name = (await getItemSnapshot(db, businessId, input.itemId))?.name ?? "item";
      await audit(s, {
        action: "stock.adjust",
        entityType: "item",
        entityId: input.itemId,
        summary: `Stock ${input.direction === "in" ? "in" : "out"} (${input.reason.replace("_", " ")}): ${input.qty} × ${name}`,
        details: input,
      });
      return result;
    },

    itemListsList: async (s, kind: ItemListKind) => {
      if (!ITEM_LIST_KINDS.includes(kind)) throw new Error("Unknown list");
      return listItemList(db, requireContext(s).business.id, kind);
    },

    itemListsSave: async (s, input: SaveItemListEntryInput) => {
      const entry = await saveItemListEntry(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "settings.update",
        entityType: input.kind,
        entityId: entry.id,
        summary: input.id ? `Saved ${entry.name} (${input.kind})` : `Added ${entry.name} (${input.kind})`,
      });
      return entry;
    },

    itemListsArchive: async (s, input: ArchiveItemListEntryInput) => {
      const entry = await archiveItemListEntry(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "settings.update",
        entityType: input.kind,
        entityId: entry.id,
        summary: `${input.archived ? "Archived" : "Restored"} ${entry.name} (${input.kind})`,
      });
      return entry;
    },

    itemsSalts: async (s) => listSalts(db, requireContext(s).business.id),

    itemsRenameSalt: async (s, input: RenameSaltInput) => {
      const result = await renameSalt(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "settings.update",
        entityType: "salt",
        entityId: result.name,
        summary: `Renamed the salt ${input.from} to ${result.name} on ${result.items} item${result.items === 1 ? "" : "s"}`,
        details: { from: input.from, to: result.name, items: result.items },
      });
      return result;
    },

    itemsSetImage: async (s, itemId: string, imageBase64: string | null) => {
      await setItemImage(
        db,
        { businessId: requireContext(s).business.id },
        { itemId, image: imageBase64 ? Buffer.from(imageBase64, "base64") : null },
      );
    },

    itemsGetImage: async (s, itemId: string) => {
      const image = await getItemImage(db, { businessId: requireContext(s).business.id, itemId });
      return image ? image.toString("base64") : null;
    },

    itemsSetFavourite: async (s, itemId: string, favourite: boolean) => {
      return setItemFavourite(db, { businessId: requireContext(s).business.id }, { itemId, favourite: favourite === true });
    },

    itemsTopSelling: async (s, since: number, limit: number) => {
      return listTopSellingItemIds(db, {
        businessId: requireContext(s).business.id,
        since: Number(since) || 0,
        limit: Math.min(Math.max(Number(limit) || 0, 1), 100),
      });
    },

    salesCreate: async (s, input: CreateSaleInput & { replacesSaleId?: string }) => {
      const activeCtx = requireContext(s);
      if (await saleSetsPrices(db, activeCtx.business.id, input, activeCtx.branchId)) assertPermission(s.user, "sales.discount");
      // No invoiceNumber: core takes the next number of this device's series (A-000123)
      // inside the same transaction as the sale.
      const saleCtx = {
        businessId: activeCtx.business.id,
        branchId: activeCtx.branchId,
        warehouseId: activeCtx.warehouseId,
        // Tenders come in input.payments; a leftover exchange credit is paid out from cash.
        cashAccountId: activeCtx.cashAccountId,
        // Who rang it up: printed as the cashier on the bill.
        createdBy: s.user?.id,
      };
      // Editing a posted sale: void the original and save the correction atomically.
      if (input.replacesSaleId) assertPermission(s.user, "sales.void");
      if (!input.replacesSaleId) return createSale(db, saleCtx, input);
      const replacement = await replaceSale(db, saleCtx, input.replacesSaleId, input);
      await audit(s, {
        action: "sale.replace",
        entityType: "sale",
        entityId: input.replacesSaleId,
        summary: `Edited a sale: voided the original, saved #${replacement.invoiceNumber} (Rs ${replacement.total / 100})`,
        details: {
          originalSaleId: input.replacesSaleId,
          newSaleId: replacement.id,
          newInvoiceNumber: replacement.invoiceNumber,
          newTotal: replacement.total,
        },
      });
      return replacement;
    },

    salesGetHistory: async (s, saleId: string) =>
      getBillHistory(db, { businessId: requireContext(s).business.id, kind: "sale", id: String(saleId) }),

    purchasesGetHistory: async (s, purchaseId: string) =>
      getBillHistory(db, { businessId: requireContext(s).business.id, kind: "purchase", id: String(purchaseId) }),

    salesGetDetail: async (s, saleId: string) => {
      return getSaleDetail(db, { businessId: requireContext(s).business.id, saleId });
    },

    salesSearch: async (s, query: string) => {
      return searchSales(db, { businessId: requireContext(s).business.id, query: String(query ?? ""), limit: 8 });
    },

    salesRecordPayment: async (s, input: RecordSalePaymentInput) => {
      return recordSalePayment(db, { ...branchCtx(s), createdBy: s.user?.id }, input);
    },

    // A person's delete always says why (plans/research/bills.md "Deleted bills"); missing = refused in core.
    salesVoid: async (s, saleId: string, why: DeleteReasonInput) => {
      const voided = await voidSale(db, deleteCtx(s), saleId, why ?? ({} as DeleteReasonInput));
      await audit(s, {
        action: "sale.void",
        entityType: "sale",
        entityId: saleId,
        summary: `Deleted sale #${voided.invoiceNumber} (Rs ${voided.total / 100})`,
        details: {
          invoiceNumber: voided.invoiceNumber,
          total: voided.total,
          partyId: voided.partyId,
          reason: voided.voidReason,
          note: voided.voidNote,
        },
      });
      return voided;
    },

    salesFindForReturn: async (s, query: string) =>
      searchSales(db, { businessId: requireContext(s).business.id, query: String(query ?? ""), limit: 8, recentWhenEmpty: true }),

    purchasesFindForReturn: async (s, query: string) =>
      searchPurchases(db, { businessId: requireContext(s).business.id, query: String(query ?? ""), limit: 8 }),

    purchasesGetReturnable: async (s, purchaseId: string) =>
      getReturnablePurchase(db, requireContext(s).business.id, String(purchaseId)),

    purchasesCreateReturn: async (s, input: CreatePurchaseReturnInput) => {
      const activeCtx = requireContext(s);
      if (input.refundMethod === "cash") assertPermission(s.user, "purchases.pay");
      const created = await createPurchaseReturn(
        db,
        {
          businessId: activeCtx.business.id,
          branchId: activeCtx.branchId,
          warehouseId: activeCtx.warehouseId,
          cashAccountId: activeCtx.cashAccountId,
          createdBy: s.user?.id,
        },
        input,
      );
      await audit(s, {
        action: "purchase.return",
        entityType: "purchase_return",
        entityId: created.id,
        summary: `Return to supplier ${created.returnNumber}: ${formatMoney(created.total)} (${created.refundMethod})${created.purchaseId ? "" : " — no bill"}`,
        details: {
          returnNumber: created.returnNumber,
          purchaseId: created.purchaseId,
          total: created.total,
          refundMethod: created.refundMethod,
          reason: created.reason,
        },
      });
      return created;
    },

    purchasesGetReturnDetail: async (s, returnId: string) =>
      getPurchaseReturnDetail(db, { businessId: requireContext(s).business.id, returnId: String(returnId) }),

    salesOpenExchangeCredits: async (s) => listOpenExchangeCredits(db, requireContext(s).business.id),

    // Deleted expenses are a report (who deleted what): reports.view only.
    expensesList: async (s, dateStart: number, dateEnd: number, branchId?: string, options?: { deleted?: boolean }) =>
      listExpenses(db, {
        businessId: requireContext(s).business.id,
        dateStart: Number(dateStart),
        dateEnd: Number(dateEnd),
        branchId: viewBranch(s, branchId),
        deleted: options?.deleted === true && hasPermission(s.user?.role, "reports.view"),
      }),

    expensesCategories: async (s) => listExpenseCategories(db, requireContext(s).business.id),

    expensesCreate: async (s, input: CreateExpenseInput) => {
      const activeCtx = requireContext(s);
      const expense = await createExpense(
        db,
        { businessId: activeCtx.business.id, branchId: activeCtx.branchId, createdBy: s.user?.id },
        input,
      );
      await audit(s, {
        action: "expense.create",
        entityType: "expense",
        entityId: expense.id,
        summary: `Expense: ${expense.category} ${formatMoney(expense.amount)}`,
        details: { category: expense.category, amount: expense.amount, accountId: expense.accountId, note: expense.note },
      });
      return expense;
    },

    expensesVoid: async (s, expenseId: string, why: DeleteReasonInput) => {
      const voided = await voidExpense(db, deleteCtx(s), String(expenseId), why ?? ({} as DeleteReasonInput));
      await audit(s, {
        action: "expense.void",
        entityType: "expense",
        entityId: voided.id,
        summary: `Deleted expense: ${voided.category} ${formatMoney(voided.amount)}`,
        details: { category: voided.category, amount: voided.amount, reason: why?.reason, note: why?.note },
      });
      return voided;
    },

    shiftsCurrent: async (s) => {
      const { business, cashAccountId } = requireContext(s);
      return {
        shift: await getCurrentShift(db, business.id),
        drawerBalance: await accountBalanceInTx(db, { businessId: business.id, accountId: cashAccountId }),
      };
    },

    shiftsOpen: async (s, input: OpenShiftInput) => {
      const { business, cashAccountId } = requireContext(s);
      const shift = await openShift(
        db,
        { businessId: business.id, cashAccountId, userId: s.user?.id, userName: s.user?.name },
        input,
      );
      const diff = shift.openingCounted - shift.openingExpected;
      await audit(s, {
        action: "shift.open",
        entityType: "shift",
        entityId: shift.id,
        summary: `Shift started with ${formatMoney(shift.openingCounted)} in the drawer${diff ? ` (${diff > 0 ? "+" : ""}${formatMoney(diff)} vs books)` : ""}`,
        details: { openingCounted: shift.openingCounted, openingExpected: shift.openingExpected },
      });
      return shift;
    },

    shiftsReport: async (s, shiftId: string) =>
      shiftView(s, await getShiftReport(db, requireContext(s).business.id, String(shiftId))),

    shiftsClose: async (s, input: CloseShiftInput) => {
      const report = await closeShift(
        db,
        { businessId: requireContext(s).business.id, userId: s.user?.id, userName: s.user?.name },
        input,
      );
      const { shift } = report;
      await audit(s, {
        action: "shift.close",
        entityType: "shift",
        entityId: shift.id,
        summary: `Shift closed: counted ${formatMoney(shift.closingCounted ?? 0)}, expected ${formatMoney(shift.closingExpected ?? 0)}`,
        details: {
          closingCounted: shift.closingCounted,
          closingExpected: shift.closingExpected,
          difference: shift.difference,
          note: shift.note,
        },
      });
      return report;
    },

    shiftsList: async (s, branchId?: string) => listShifts(db, requireContext(s).business.id, 30, viewBranch(s, branchId)),

    heldBillsList: async (s, screen: HeldScreen) =>
      listHeldBills(db, requireContext(s).business.id, screen === "sale" ? "sale" : "pos"),

    heldBillsHold: async (s, input: HoldBillInput) =>
      holdBill(db, { businessId: requireContext(s).business.id, userId: s.user?.id, userName: s.user?.name }, input),

    heldBillsTake: async (s, heldBillId: string) => takeHeldBill(db, requireContext(s).business.id, String(heldBillId)),

    heldBillsDiscard: async (s, heldBillId: string) => {
      const discarded = await discardHeldBill(db, requireContext(s).business.id, String(heldBillId));
      await audit(s, {
        action: "held_bill.discard",
        entityType: "held_bill",
        entityId: discarded.id,
        summary: `Discarded a held bill (${discarded.itemCount} items, ${formatMoney(discarded.total)})`,
        details: { ...discarded },
      });
      return discarded;
    },

    salesGetReturnable: async (s, saleId: string) => getReturnableSale(db, requireContext(s).business.id, String(saleId)),

    salesCreateReturn: async (s, input: CreateSaleReturnInput) => {
      const activeCtx = requireContext(s);
      const created = await createSaleReturn(
        db,
        {
          businessId: activeCtx.business.id,
          branchId: activeCtx.branchId,
          warehouseId: activeCtx.warehouseId,
          cashAccountId: activeCtx.cashAccountId,
          createdBy: s.user?.id,
          allowWithoutReceipt: hasPermission(s.user?.role, "sales.returnWithoutReceipt"),
        },
        input,
      );
      await audit(s, {
        action: created.saleId ? "sale.return" : "sale.return_without_receipt",
        entityType: "sale_return",
        entityId: created.id,
        summary: `Return ${created.returnNumber}: ${formatMoney(created.total)} refunded (${created.refundMethod})${created.saleId ? "" : " — no bill"}`,
        details: {
          returnNumber: created.returnNumber,
          saleId: created.saleId,
          total: created.total,
          refundMethod: created.refundMethod,
          reason: created.reason,
        },
      });
      return created;
    },

    salesGetReturnDetail: async (s, returnId: string) =>
      getSaleReturnDetail(db, { businessId: requireContext(s).business.id, returnId: String(returnId) }),

    purchasesCreate: async (s, input: CreatePurchaseInput & { amountPaid?: number }) => {
      const activeCtx = requireContext(s);
      // Paying the supplier now moves money: a Stock Keeper records the bill on credit.
      if ((input.amountPaid ?? 0) > 0) assertPermission(s.user, "purchases.pay");
      return createPurchase(
        db,
        {
          businessId: activeCtx.business.id,
          branchId: activeCtx.branchId,
          warehouseId: activeCtx.warehouseId,
          amountPaid: input.amountPaid,
          payingAccountId: activeCtx.cashAccountId,
          createdBy: s.user?.id,
        },
        input,
      );
    },

    purchasesGetDetail: async (s, purchaseId: string) => {
      return getPurchaseDetail(db, { businessId: requireContext(s).business.id, purchaseId });
    },

    // The screen's filters go first: the shop (and a cashier's limits) always come from the session.
    purchasesList: async (s, dateStart: number, dateEnd: number, filters?: PurchaseListFilters) =>
      listPurchases(db, {
        ...filters,
        businessId: requireContext(s).business.id,
        dateStart: Number(dateStart),
        dateEnd: Number(dateEnd),
        branchId: viewBranch(s, filters?.branchId),
        // Deleted purchases are a report (who deleted what): reports.view only.
        deleted: filters?.deleted === true && hasPermission(s.user?.role, "reports.view"),
      }),

    purchasesCheckDelete: async (s, purchaseId: string) => checkPurchaseDelete(db, deleteCtx(s), String(purchaseId)),

    purchasesVoid: async (s, purchaseId: string, why: DeleteReasonInput) => {
      const voided = await voidPurchase(db, deleteCtx(s), String(purchaseId), why ?? ({} as DeleteReasonInput));
      await audit(s, {
        action: "purchase.void",
        entityType: "purchase",
        entityId: voided.id,
        summary: `Deleted purchase${voided.billNumber ? ` #${voided.billNumber}` : ""} (${formatMoney(voided.total)})`,
        details: {
          billNumber: voided.billNumber,
          total: voided.total,
          partyId: voided.partyId,
          reason: why?.reason,
          note: why?.note,
        },
      });
      return voided;
    },

    stockAdjustmentGet: async (s, rowId: string) => getStockAdjustment(db, requireContext(s).business.id, String(rowId)),

    stockAdjustmentCheckDelete: async (s, rowId: string) => checkStockAdjustmentDelete(db, deleteCtx(s), String(rowId)),

    stockAdjustmentVoid: async (s, rowId: string, why: DeleteReasonInput) => {
      const businessId = requireContext(s).business.id;
      const reversal = await voidStockAdjustment(db, deleteCtx(s), String(rowId), why ?? ({} as DeleteReasonInput));
      const name = (await getItemSnapshot(db, businessId, reversal.itemId))?.name ?? "item";
      await audit(s, {
        action: "stock.adjustment.void",
        entityType: "item",
        entityId: reversal.itemId,
        summary: `Deleted a stock in/out of ${name} (${-reversal.changeQty > 0 ? "+" : ""}${-reversal.changeQty})`,
        details: { rowId, reason: why?.reason, note: why?.note },
      });
      return reversal;
    },

    returnsCheckDelete: async (s, kind: ReturnKind, returnId: string) =>
      checkReturnDelete(db, deleteCtx(s), returnKind(kind), String(returnId)),

    returnsVoid: async (s, rawKind: ReturnKind, returnId: string, why: DeleteReasonInput) => {
      const kind = returnKind(rawKind);
      const voided = await voidReturn(db, deleteCtx(s), kind, String(returnId), why ?? ({} as DeleteReasonInput));
      await audit(s, {
        action: `${kind}_return.void`,
        entityType: `${kind}_return`,
        entityId: voided.id,
        summary: `Deleted ${kind === "sale" ? "sale return" : "return to supplier"} #${voided.returnNumber} (${formatMoney(voided.total)})`,
        details: {
          returnNumber: voided.returnNumber,
          total: voided.total,
          partyId: voided.partyId,
          reason: why?.reason,
          note: why?.note,
        },
      });
      return voided;
    },

    // The number this till's next sale will get (a preview; it's taken when the sale is saved).
    salesNextNumber: async (s) => peekDocumentNumber(db, { businessId: requireContext(s).business.id, docType: "sale" }),

    salesList: async (s, dateStart: number, dateEnd: number, filters?: SaleListFilters) => {
      // Without reports.view (a cashier) only their own sales from today (plans/research/document-lists.md).
      const ownToday = !hasPermission(s.user?.role, "reports.view");
      return getSaleReport(db, {
        ...filters,
        businessId: requireContext(s).business.id,
        dateStart: ownToday ? Math.max(Number(dateStart), new Date(now()).setHours(0, 0, 0, 0)) : Number(dateStart),
        dateEnd: Number(dateEnd),
        // No user can't happen past the permission check; "" would match no sale rather than all.
        // A cashier's own-sales limit always wins over a Staff filter they might send.
        createdBy: ownToday ? (s.user?.id ?? "") : filters?.createdBy,
        branchId: viewBranch(s, filters?.branchId),
        // Deleted bills are a report (who deleted what): reports.view only.
        deleted: filters?.deleted === true && !ownToday,
      });
    },

    // forPayments: what this till may take money into (its own branch's cash, shared banks).
    accountsList: async (s, options?: { includeClosed?: boolean; forPayments?: boolean; branchId?: string }) => {
      const ctx = requireContext(s);
      return listAccountsWithBalance(db, {
        businessId: ctx.business.id,
        includeClosed: options?.includeClosed === true,
        // Paying: this till's drawer. Looking: the branch picked; staff of one branch never see another's cash.
        branchId: options?.forPayments ? ctx.branchId : viewBranch(s, options?.branchId),
      });
    },

    accountsCreate: async (s, input: CreateAccountInput) => {
      const activeCtx = requireContext(s);
      return createAccount(db, { businessId: activeCtx.business.id, branchId: activeCtx.branchId }, input);
    },

    accountsUpdate: async (s, input: UpdateAccountInput) => {
      const account = await updateAccount(db, requireContext(s).business.id, input);
      await audit(s, {
        action: "cash.accountUpdate",
        entityType: "account",
        entityId: account.id,
        summary: `Account saved: ${account.name}`,
        details: input,
      });
      return account;
    },

    accountsClose: async (s, input: CloseAccountInput) => {
      const account = await closeAccount(db, requireContext(s).business.id, input);
      await audit(s, {
        action: input.closed ? "cash.accountClose" : "cash.accountReopen",
        entityType: "account",
        entityId: account.id,
        summary: `${input.closed ? "Closed" : "Reopened"} ${account.name}`,
      });
      return account;
    },

    accountsRecordMoney: async (s, input: RecordMoneyInput) => {
      const activeCtx = requireContext(s);
      const entry = await recordMoney(
        db,
        { businessId: activeCtx.business.id, branchId: activeCtx.branchId, createdBy: s.user?.id },
        input,
      );
      await audit(s, {
        action: "cash.moneyEntry",
        entityType: "money_entry",
        entityId: entry.id,
        summary: `Money ${MONEY_IN_KINDS.includes(entry.kind) ? "in" : "out"} (${entry.kind.replace(/_/g, " ")}): ${formatMoney(entry.amount)}`,
        details: { ...input, loanId: entry.loanId },
      });
      return entry;
    },

    accountsVoidMoney: async (s, entryId: string, why: DeleteReasonInput) => {
      const voided = await voidMoneyEntry(db, deleteCtx(s), String(entryId), why ?? ({} as DeleteReasonInput));
      await audit(s, {
        action: "cash.moneyEntryVoid",
        entityType: "money_entry",
        entityId: voided.id,
        summary: `Deleted money entry (${voided.kind.replace(/_/g, " ")}): ${formatMoney(voided.amount)}`,
        details: { kind: voided.kind, amount: voided.amount, accountId: voided.accountId, reason: why?.reason, note: why?.note },
      });
      return voided;
    },

    accountsDeletedMoney: async (s, dateStart: number, dateEnd: number, branchId?: string) =>
      listDeletedMoneyEntries(db, {
        businessId: requireContext(s).business.id,
        dateStart: Number(dateStart),
        dateEnd: Number(dateEnd),
        branchId: viewBranch(s, branchId),
      }),

    accountsLoans: async (s) => listLoans(db, requireContext(s).business.id),

    accountsMoneyBook: async (s, input: ListMoneyBookInput) =>
      listMoneyBook(db, requireContext(s).business.id, { ...input, branchId: viewBranch(s, input?.branchId) }),

    booksProfitLoss: async (s, periods: Period[], branchId?: string) =>
      getProfitAndLoss(db, requireContext(s).business.id, periods, viewBranch(s, branchId)),
    booksBalanceSheet: async (s, columns: AsOf[]) => getBalanceSheet(db, requireContext(s).business.id, columns),
    booksCashFlow: async (s, periods: Period[]) => getCashFlowStatement(db, requireContext(s).business.id, periods),
    booksLines: async (s, query: BooksLinesQuery) =>
      getBooksLines(db, requireContext(s).business.id, { ...query, branchId: viewBranch(s, query?.branchId) }),
    booksSalesTax: async (s, period: Period) => getSalesTaxReport(db, requireContext(s).business.id, period),
    booksAllTransactions: async (s, period: Period) => getAllTransactions(db, requireContext(s).business.id, period),
    booksMovements: async (s, group: MovementGroup, period: Period) =>
      getAccountMovements(db, requireContext(s).business.id, group, period),
    booksPartyTotals: async (s, side: PartySide, periods: Period[]) =>
      getPartyTotals(db, requireContext(s).business.id, side, periods),
    booksDiscounts: async (s, periods: Period[]) => getDiscounts(db, requireContext(s).business.id, periods),
    booksVoidsReturns: async (s, period: Period) => getVoidsAndReturns(db, requireContext(s).business.id, period),
    booksStockMovement: async (s, period: Period) => getStockMovement(db, requireContext(s).business.id, period),
    booksSalesTaxRegister: async (s, query: { register: TaxRegister } & Period) =>
      getSalesTaxRegister(db, requireContext(s).business.id, query),

    // Accountant tools (plans/research/accounting.md, step 7).
    booksTrialBalance: async (s, asOf: number) => {
      checkPeriods([{ start: 0, end: asOf }]);
      return getTrialBalance(db, requireContext(s).business.id, { to: asOf });
    },
    booksCheck: async (s) => checkBooks(db, requireContext(s).business.id),
    booksChart: async (s) => listChartOfAccounts(db, requireContext(s).business.id),
    booksGeneralLedger: async (s, query: { ledgerAccountId: string } & Period) =>
      getGeneralLedger(db, requireContext(s).business.id, query),
    booksJournal: async (s, query: Period | { afterClosing: true }) => getJournal(db, requireContext(s).business.id, query),

    booksSaveAccount: async (s, input: SaveLedgerAccountInput) => {
      const account = await saveLedgerAccount(db, requireContext(s).business.id, input);
      await audit(s, {
        action: input.id ? "books.accountUpdate" : "books.accountCreate",
        entityType: "ledger_account",
        entityId: account.id,
        summary: `${input.id ? "Changed" : "Added"} the account "${account.name}" (${account.type})`,
        details: { name: account.name, type: account.type },
      });
      return account;
    },

    booksArchiveAccount: async (s, id: string) => {
      const account = await archiveLedgerAccount(db, requireContext(s).business.id, String(id));
      await audit(s, {
        action: "books.accountArchive",
        entityType: "ledger_account",
        entityId: account.id,
        summary: `Archived the account "${account.name}"`,
      });
      return account;
    },

    booksRestoreAccount: async (s, id: string) => {
      const account = await restoreLedgerAccount(db, requireContext(s).business.id, String(id));
      await audit(s, {
        action: "books.accountRestore",
        entityType: "ledger_account",
        entityId: account.id,
        summary: `Restored the account "${account.name}"`,
      });
      return account;
    },

    booksManualCreate: async (s, input: ManualJournalInput) => {
      const journal = await createManualJournal(db, { businessId: requireContext(s).business.id, createdBy: s.user?.id }, input);
      const total = input.lines.reduce((sum, l) => sum + l.debit, 0);
      await audit(s, {
        action: "books.manualEntry",
        entityType: "manual_journal",
        entityId: journal.id,
        summary: `Manual entry ${journal.number}: ${journal.note}`,
        details: { date: journal.date, total, lines: input.lines },
      });
      return journal;
    },

    booksManualVoid: async (s, input: VoidManualJournalInput) => {
      const journal = await voidManualJournal(db, { businessId: requireContext(s).business.id, createdBy: s.user?.id }, input);
      await audit(s, {
        action: "books.manualEntryUndo",
        entityType: "manual_journal",
        entityId: journal.id,
        summary: `Undid manual entry ${journal.number}: ${input.reason}`,
        details: { reason: input.reason },
      });
      return journal;
    },

    startingBalancesGet: async (s) => getStartingBalances(db, requireContext(s).business.id),

    startingBalancesSave: async (s, input: SaveStartingBalancesInput) => {
      const result = await saveStartingBalances(db, { businessId: requireContext(s).business.id, createdBy: s.user?.id }, input);
      await audit(s, {
        action: "books.startingBalances",
        entityType: "business",
        entityId: requireContext(s).business.id,
        summary: `Starting balances saved (${result.changed} changed)`,
        details: input,
      });
      return result;
    },

    accountsIncomeCategories: async (s) => listIncomeCategories(db, requireContext(s).business.id),

    accountsTransfer: async (s, input: TransferMoneyInput) => {
      const transfer = await transferMoney(db, { businessId: requireContext(s).business.id }, input);
      await audit(s, {
        action: "cash.transfer",
        entityType: "account",
        entityId: input.fromAccountId,
        summary: `${transfer.outEntry.reason}: Rs ${input.amount}`,
        details: { ...input, transferId: transfer.transferId },
      });
      return transfer;
    },

    businessGetImage: async (s, kind: BusinessImage) => getBusinessImage(db, requireContext(s).business.id, imageKind(kind)),

    businessSetImage: async (s, kind: BusinessImage, base64: string | null) => {
      const activeCtx = requireContext(s);
      const image = imageKind(kind);
      const business = await setBusinessImage(db, activeCtx.business.id, image, base64 ? String(base64) : null);
      s.context = { ...activeCtx, business };
      const what = image === "logo" ? "shop logo" : "payment QR";
      await audit(s, {
        action: "settings.update",
        entityType: "business",
        entityId: business.id,
        summary: base64 ? `Changed the ${what}` : `Removed the ${what}`,
      });
      return business;
    },

    settingsUpdateProfile: async (s, input: UpdateBusinessProfileInput) => {
      const activeCtx = requireContext(s);
      const before = activeCtx.business;
      const business = await updateBusinessProfile(db, activeCtx.business.id, input);
      s.context = { ...activeCtx, business };
      await audit(s, {
        action: "settings.update",
        entityType: "business",
        entityId: business.id,
        summary: "Changed business settings",
        details: {
          before: { name: before.name, language: before.language, printerPreference: before.printerPreference },
          after: input,
        },
      });
      return business;
    },

    settingsUpdateBills: async (s, input: UpdateBillSettingsInput) => {
      const activeCtx = requireContext(s);
      const before = activeCtx.business;
      const business = await updateBillSettings(db, activeCtx.business.id, input);
      s.context = { ...activeCtx, business };
      const pick = (b: typeof business) => ({
        billHeader: b.billHeader,
        billFooter: b.billFooter,
        billLanguage: b.billLanguage,
        billShowLogo: b.billShowLogo,
        billShowBalance: b.billShowBalance,
        billShowSaved: b.billShowSaved,
        billAmountInWords: b.billAmountInWords,
        billSignatureLines: b.billSignatureLines,
        showSaleProfit: b.showSaleProfit,
        costHintOnSale: b.costHintOnSale,
        costHintOnPos: b.costHintOnPos,
        billLineCode: b.billLineCode,
        billLineCategory: b.billLineCategory,
        billLineDescription: b.billLineDescription,
        billLineDiscount: b.billLineDiscount,
      });
      await audit(s, {
        action: "settings.update",
        entityType: "business",
        entityId: business.id,
        summary: "Changed the bill design",
        details: { before: pick(before), after: pick(business) },
      });
      return business;
    },

    settingsUpdateBooks: async (s, input: UpdateBooksSettingsInput) => {
      const activeCtx = requireContext(s);
      const before = activeCtx.business;
      const business = await updateBooksSettings(db, activeCtx.business.id, input);
      s.context = { ...activeCtx, business };
      const reopened = before.booksClosedThrough != null && (business.booksClosedThrough ?? 0) < before.booksClosedThrough;
      const pick = (b: typeof business) => ({ accountantTools: b.accountantTools, booksClosedThrough: b.booksClosedThrough });
      await audit(s, {
        action: "settings.update",
        entityType: "business",
        entityId: business.id,
        summary: reopened
          ? `Reopened closed months: ${input.reason}`
          : business.booksClosedThrough !== before.booksClosedThrough
            ? "Closed the books up to a date"
            : business.accountantTools
              ? "Switched accountant tools on"
              : "Switched accountant tools off",
        details: { before: pick(before), after: pick(business), reason: input.reason },
      });
      return business;
    },

    settingsUpdateShopType: async (s, input: UpdateShopTypeInput) => {
      const activeCtx = requireContext(s);
      const before = { businessType: activeCtx.business.businessType, businessTypeOther: activeCtx.business.businessTypeOther };
      const result = await updateShopType(db, activeCtx.business.id, input);
      s.context = { ...activeCtx, business: result.business };
      await audit(s, {
        action: "settings.update",
        entityType: "business",
        entityId: result.business.id,
        summary: `Changed the shop type: ${before.businessType} → ${result.business.businessType}`,
        details: {
          before,
          after: { businessType: result.business.businessType, businessTypeOther: result.business.businessTypeOther },
          added: result.added,
        },
      });
      return result;
    },

    settingsUpdateStock: async (s, input: UpdateStockSettingsInput) => {
      const activeCtx = requireContext(s);
      const pick = (b: typeof activeCtx.business) => ({
        stopSaleBelowZero: b.stopSaleBelowZero,
        trackBatches: b.trackBatches,
        trackFormula: b.trackFormula,
      });
      const before = pick(activeCtx.business);
      if (input.trackBatches && !before.trackBatches) {
        // An older till can't take batches from sync: every till must have the new app first.
        const old = (await options.oldTillsForBatches?.(activeCtx.business.id)) ?? [];
        if (old.length) throw new Error(`Update the app on these computers first: ${old.join(", ")}.`);
      }
      const business = await updateStockSettings(db, activeCtx.business.id, input);
      s.context = { ...activeCtx, business };
      const after = pick(business);
      const names = {
        stopSaleBelowZero: "stop sale below zero stock",
        trackBatches: "batch and expiry",
        trackFormula: "medicine formula",
      };
      const changed = (Object.keys(names) as (keyof typeof names)[]).filter((k) => after[k] !== before[k]);
      await audit(s, {
        action: "settings.update",
        entityType: "business",
        entityId: business.id,
        summary: changed.length
          ? changed.map((k) => `Turned ${after[k] ? "on" : "off"}: ${names[k]}`).join("; ")
          : "Saved the stock settings (no change)",
        details: { before, after },
      });
      return business;
    },

    settingsUpdateAlerts: async (s, input: AlertSettingsInput) => {
      const activeCtx = requireContext(s);
      const before = activeCtx.business.alertsOff;
      const business = await updateAlertSettings(db, activeCtx.business.id, input);
      s.context = { ...activeCtx, business };
      await audit(s, {
        action: "settings.update",
        entityType: "business",
        entityId: business.id,
        summary: "Changed which notifications show",
        details: { before: { off: before }, after: { off: business.alertsOff } },
      });
      return business;
    },

    settingsUpdateTax: async (s, input: UpdateTaxSettingsInput) => {
      const activeCtx = requireContext(s);
      const before = activeCtx.business;
      const business = await updateTaxSettings(db, activeCtx.business.id, input);
      s.context = { ...activeCtx, business };
      const pick = (b: typeof business) => ({
        salesTaxEnabled: b.salesTaxEnabled,
        pricesIncludeTax: b.pricesIncludeTax,
        strn: b.strn,
        province: b.province,
        furtherTaxRate: b.furtherTaxRate,
        advanceTaxRate: b.advanceTaxRate,
      });
      await audit(s, {
        action: "settings.update",
        entityType: "business",
        entityId: business.id,
        summary: business.salesTaxEnabled ? "Changed the sales tax settings" : "Turned sales tax off",
        details: { before: pick(before), after: pick(business) },
      });
      return business;
    },

    taxTypesList: async (s, options?: { archived?: boolean }) =>
      listTaxTypes(db, { businessId: requireContext(s).business.id }, { archived: options?.archived === true }),

    taxTypesSave: async (s, input: SaveTaxTypeInput) => {
      const type = await saveTaxType(db, { businessId: requireContext(s).business.id }, input);
      await audit(s, {
        action: "settings.update",
        entityType: "tax_type",
        entityId: type.id,
        summary: `${input.id ? "Changed" : "Added"} the tax type ${type.name} (${type.rate / 100}%)`,
        details: { name: type.name, rate: type.rate, kind: type.kind, isDefault: type.isDefault },
      });
      return type;
    },

    taxTypesArchive: async (s, id: string) => {
      const type = await archiveTaxType(db, { businessId: requireContext(s).business.id }, String(id));
      await audit(s, {
        action: "settings.update",
        entityType: "tax_type",
        entityId: type.id,
        summary: `Archived the tax type ${type.name}`,
      });
      return type;
    },

    taxTypesRestore: async (s, id: string) => {
      const type = await restoreTaxType(db, { businessId: requireContext(s).business.id }, String(id));
      await audit(s, {
        action: "settings.update",
        entityType: "tax_type",
        entityId: type.id,
        summary: `Restored the tax type ${type.name}`,
      });
      return type;
    },

    fbrStatus: async (s) => getFbrSetup(db, requireContext(s).business.id, fbr()),

    fbrSaveKey: async (s, input: FbrSaveKeyInput) => {
      const setup = await saveFbrKey(db, requireContext(s).business.id, input, fbr(), s.user?.id ?? null);
      const env = fbrEnv(input?.env);
      // Only the last four characters are ever logged.
      await audit(s, {
        action: "fbr.key",
        entityType: "business",
        entityId: requireContext(s).business.id,
        summary: `Saved the FBR ${env === "live" ? "production" : "sandbox"} key ending ${setup.keys[env]}`,
      });
      return setup;
    },

    fbrRemoveKey: async (s, rawEnv: unknown) => {
      const env = fbrEnv(rawEnv);
      const setup = await removeFbrKey(db, requireContext(s).business.id, env, fbr());
      await audit(s, {
        action: "fbr.key",
        entityType: "business",
        entityId: requireContext(s).business.id,
        summary: `Removed the FBR ${env === "live" ? "production" : "sandbox"} key`,
      });
      return setup;
    },

    fbrSetMode: async (s, input: FbrSetModeInput) => {
      const setup = await setFbrMode(db, requireContext(s).business.id, input, fbr());
      await audit(s, {
        action: "fbr.mode",
        entityType: "business",
        entityId: requireContext(s).business.id,
        summary: { off: "Stopped sending bills to FBR", sandbox: "Started FBR testing", live: "Started sending bills to FBR" }[
          setup.mode
        ],
        details: { mode: setup.mode },
      });
      return setup;
    },

    // Core only: works on the desktop too (its data syncs from the shop).
    fbrReadiness: async (s) => getFbrReadiness(db, requireContext(s).business.id),

    fbrLookup: async (s, input: FbrLookupInput) => fbr().lookup(requireContext(s).business.id, input),

    fbrRunTest: async (s, scenario: unknown) => {
      const result = await runFbrTest(db, requireContext(s).business.id, scenario, fbr().sender);
      await audit(s, {
        action: "fbr.test",
        entityType: "business",
        entityId: requireContext(s).business.id,
        summary: `Ran FBR test ${result.scenario}: ${result.outcome}`,
        details: { ...result },
      });
      return result;
    },

    fbrResend: async (s, saleId: string) => {
      const status = await resendFbrBill(db, requireContext(s).business.id, String(saleId));
      await audit(s, { action: "fbr.resend", entityType: "sale", entityId: String(saleId), summary: "Sent a bill to FBR again" });
      return status;
    },

    fbrBills: async (s) => listFbrBills(db, requireContext(s).business.id),
    fbrBillProblems: async (s, saleId: string) => getFbrBillProblems(db, requireContext(s).business.id, String(saleId)),
    fbrMarkSent: async (s, input: { saleId: string; fbrInvoiceNo: string }) => {
      const saleId = String(input?.saleId);
      const fbrInvoiceNo = String(input?.fbrInvoiceNo ?? "");
      await markFbrBillSent(db, requireContext(s).business.id, { saleId, fbrInvoiceNo });
      await audit(s, {
        action: "fbr.mark-sent",
        entityType: "sale",
        entityId: saleId,
        summary: "Marked a bill as received by FBR",
        details: { fbrInvoiceNo: fbrInvoiceNo.trim().toUpperCase() },
      });
    },

    fbrCancelCheck: async (s, saleId: string) => checkFbrCancel(db, deleteCtx(s), String(saleId)),
    fbrCancel: async (s, saleId: string, why?: DeleteReasonInput) => {
      const bill = await cancelFbrBill(db, deleteCtx(s), String(saleId), why);
      await audit(s, {
        action: "fbr.cancel",
        entityType: "sale",
        entityId: bill.id,
        summary: `Cancelled sale #${bill.invoiceNumber} (Rs ${bill.total / 100}), already cancelled on FBR`,
        details: {
          invoiceNumber: bill.invoiceNumber,
          fbrInvoiceNo: bill.fbrInvoiceNo,
          total: bill.total,
          partyId: bill.partyId,
          reason: bill.voidReason,
          note: bill.voidNote,
        },
      });
      return bill;
    },

    draftsLoad: async (s) => getUserDrafts(db, draftsKey(s)),

    draftsSave: async (s, values: unknown) => saveUserDrafts(db, draftsKey(s), values),

    auditList: async (s, before?: AuditLogCursor) => {
      // Only the two cursor fields cross IPC — never trust the rest of a renderer object.
      const cursor = before ? { createdAt: Number(before.createdAt), id: String(before.id) } : undefined;
      return listAuditLog(db, { businessId: requireContext(s).business.id, limit: 100, before: cursor });
    },

    reportsDayBook: async (s, dateStart: number, dateEnd: number) => {
      return getDayBook(db, { businessId: requireContext(s).business.id, dateStart, dateEnd });
    },

    reportsAccountStatement: async (s, accountId: string, dateStart: number, dateEnd: number) => {
      return getAccountStatement(db, { businessId: requireContext(s).business.id, accountId, dateStart, dateEnd });
    },

    reportsReorder: async (s) => {
      const rows = await getReorderList(db, requireContext(s).business.id);
      return canSeeCosts(s) ? rows : rows.map((r) => ({ ...r, lastCost: null }));
    },

    reportsProfit: async (s, dateStart: number, dateEnd: number, branchId?: string) =>
      getProfitReport(db, {
        businessId: requireContext(s).business.id,
        dateStart: Number(dateStart),
        dateEnd: Number(dateEnd),
        branchId: viewBranch(s, branchId),
      }),

    reportsPartyItems: async (s, query: PartyItemsQuery) =>
      getPartyItems(db, { ...partyItemsInput(s, query), withCosts: canSeeCosts(s) }),

    reportsPartyItemBills: async (s, query: PartyItemBillsQuery) =>
      getPartyItemBills(db, { ...partyItemsInput(s, query), itemId: String(query.itemId) }),

    reportsSalesAnalytics: async (s, dateStart: number, dateEnd: number, utcOffsetMinutes: number) =>
      getSalesAnalytics(db, {
        businessId: requireContext(s).business.id,
        dateStart: Number(dateStart),
        dateEnd: Number(dateEnd),
        utcOffsetMinutes: Number(utcOffsetMinutes) || 0,
      }),

    reportsAgeing: async (s) => getReceivablesAgeing(db, requireContext(s).business.id),

    reportsPartyStatement: async (s, partyId: string, dateStart: number, dateEnd: number) => {
      return getPartyStatement(db, { businessId: requireContext(s).business.id, partyId, dateStart, dateEnd });
    },

    reportsExpiry: async (s, input?: { window?: ExpiryWindow; branchId?: string }) =>
      getExpiryReport(db, {
        businessId: requireContext(s).business.id,
        window: input?.window,
        branchId: viewBranch(s, input?.branchId),
      }),
    reportsStockSummary: async (s, branchId?: string) => {
      return getStockSummary(db, requireContext(s).business.id, viewBranch(s, branchId));
    },

    usersList: async (s) => {
      return listUsers(db, requireContext(s).business.id);
    },

    usersCreate: async (s, input: CreateUserInput) => {
      const businessId = requireContext(s).business.id;
      // Without a login, only the very first account can be created — and only as owner.
      const isFirstUser = (await listUsers(db, businessId)).length === 0;
      if (isFirstUser) {
        if (input.role !== "owner") throw new Error("The first account must be the owner.");
      } else {
        assertPermission(s.user, "users.manage");
      }
      const created = await createUser(db, { businessId }, input);
      await audit(
        s,
        {
          action: "user.create",
          entityType: "user",
          entityId: created.id,
          summary: `Added staff ${created.name} (${created.role})`,
          details: { role: created.role },
        },
        isFirstUser ? created : s.user,
      );
      return created;
    },

    usersUpdate: async (s, input: UpdateUserInput) => {
      const before = (await listUsers(db, requireContext(s).business.id)).find((u) => u.id === input.id);
      const updated = await updateUser(db, { businessId: requireContext(s).business.id, actorId: s.user!.id }, input);
      await audit(s, {
        action: "user.update",
        entityType: "user",
        entityId: updated.id,
        summary: `Changed staff ${updated.name}${updated.archivedAt ? " (switched off)" : ""}`,
        details: {
          before: before && { role: before.role, branchId: before.branchId, active: before.archivedAt == null },
          after: { role: updated.role, branchId: updated.branchId, active: updated.archivedAt == null },
        },
      });
      return updated;
    },

    usersVerifyPin: async (s, input: VerifyUserPinInput) => {
      const businessId = requireContext(s).business.id;
      const staffName = (await listUsers(db, businessId)).find((u) => u.id === input.userId)?.name ?? "Unknown user";
      let user: SafeUser | null;
      try {
        user = await verifyUserPin(db, input);
      } catch (err) {
        if (err instanceof PinLockedError) {
          await audit(
            s,
            {
              action: "auth.locked",
              summary: `PIN login locked for ${staffName}`,
              details: { userId: input.userId, retryAfterMs: err.retryAfterMs },
            },
            null,
          );
        }
        throw err;
      }
      // Only staff of this business can log in here, and staff of one branch only at its tills; a
      // browser isn't at any shop, so there they work at their own branch (a branch with staff is open).
      s.user = user && user.businessId === businessId ? user : null;
      const ctx = requireContext(s);
      if (s.user?.branchId && !s.device?.browser && s.user.branchId !== ctx.branchId) {
        const worksAt = (await findBranch(db, businessId, s.user.branchId)).name;
        const refused = `${s.user.name} works at ${worksAt}. This till is at ${ctx.branch.name}.`;
        await audit(s, { action: "auth.loginFailed", summary: refused, details: { userId: s.user.id } }, null);
        s.user = null;
        throw new Error(refused);
      }
      if (s.user) await audit(s, { action: "auth.login", summary: `${s.user.name} logged in` });
      else
        await audit(
          s,
          { action: "auth.loginFailed", summary: `Wrong PIN for ${staffName}`, details: { userId: input.userId } },
          null,
        );
      return s.user;
    },

    usersChangePin: async (s, input: ChangePinInput) => {
      const user = s.user!;
      const changed = await changeUserPin(db, { businessId: requireContext(s).business.id, userId: user.id }, input);
      await audit(s, {
        action: "user.pinChange",
        entityType: "user",
        entityId: user.id,
        summary: `${user.name} changed their PIN`,
      });
      return changed;
    },

    usersResetPin: async (s, input: ResetPinInput) => {
      const reset = await resetUserPin(db, { businessId: requireContext(s).business.id, actorId: s.user!.id }, input);
      await audit(s, {
        action: "user.pinReset",
        entityType: "user",
        entityId: reset.id,
        summary: `Set a new PIN for ${reset.name}`,
      });
      return reset;
    },

    usersNewRecoveryCode: async (s) => {
      const code = await newRecoveryCode(db, { businessId: requireContext(s).business.id, userId: s.user!.id });
      await audit(s, {
        action: "user.recoveryCode",
        entityType: "user",
        entityId: s.user!.id,
        summary: "Made a new PIN recovery code",
      });
      return code;
    },

    usersRecoverPin: (s, input: RecoverPinInput) =>
      recoverPin(s, input, "recovery code", (businessId) => recoverOwnerPin(db, { businessId }, input)),

    usersAskPinHelp: async (s, userId: string): Promise<PinHelpRequest> => {
      const desk = pinHelp();
      const { business } = requireContext(s);
      const owner = (await listUsers(db, business.id)).find((u) => u.id === userId && u.role === "owner");
      if (!owner) throw new Error("Only the owner can ask us for a new PIN.");
      let asked = desk.read();
      // The same message again after the app was closed: our reply to it must still work.
      if (!pinHelpIsOpen(asked, owner.id)) {
        const askedAt = Date.now();
        const till = (await listBranches(db, business.id)).flatMap((b) => b.tills).find((d) => d.id === s.device?.id);
        const { code, message } = askPinHelp(desk.publicKey, {
          businessId: business.id,
          shopName: business.name,
          ownerName: owner.name,
          till: till ? `${till.name} (${till.code})` : "Computer",
          askedAt,
        });
        asked = { userId: owner.id, codeHash: await hashPin(code), askedAt, message };
        desk.write(asked);
        await audit(
          s,
          {
            action: "auth.pinHelpAsked",
            entityType: "user",
            entityId: owner.id,
            summary: `Asked for a new PIN for ${owner.name}`,
          },
          null,
        );
      }
      return { message: asked.message, whatsApp: await desk.whatsApp(), expiresAt: asked.askedAt + PIN_HELP_VALID_MS };
    },

    usersRecoverWithHelp: async (s, input: RecoverPinInput) => {
      const desk = pinHelp();
      const recovered = await recoverPin(s, input, "code from support", (businessId) =>
        recoverOwnerPinWithHelp(db, { businessId }, input, desk.read()),
      );
      if (recovered) desk.write(null); // it works once
      return recovered;
    },
  };

  return {
    audit,
    async call(channel, session, extra, args) {
      try {
        // Staff of one branch are logged out once this till works for another branch.
        if (session.user?.branchId && session.context && session.user.branchId !== session.context.branchId) session.user = null;
        authorize(CHANNEL_PERMISSIONS[channel], session.user);
        const run = () =>
          (PLATFORM_CHANNELS as readonly string[]).includes(channel)
            ? platform[channel as PlatformChannel](session, extra, ...args)
            : handlers[channel as Exclude<ChannelName, PlatformChannel>](session, ...args);
        // Every write is stamped with who made it and on which device (plans/research/sync-ready-data.md).
        if (!session.device) return await run();
        return await runAsWriter({ userId: session.user?.id ?? null, deviceCode: session.device.code }, run);
      } catch (err) {
        // Refused attempts are part of the trail (who tried to do what they may not), whether
        // the channel was refused or a handler refused part of it (e.g. a discount).
        if (err instanceof PermissionDeniedError && err.permission !== "login") {
          await audit(session, {
            action: "access.denied",
            summary: `Refused: ${err.message}`,
            details: { channel, permission: err.permission },
          });
        }
        throw err;
      }
    },
  };
}
