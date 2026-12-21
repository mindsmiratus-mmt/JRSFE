// Counter POS (/admin/pos) — API calls. Every amount is computed on the server; the screen only displays it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/axios";

// ================================
// Types (camelCase JSON from JRS)
// ================================

export interface PosItemCost {
  goldCost: number;
  diamondCost: number;
  stoneCost: number;
  makingCharges: number;
  discount: number;
  igst: number;
  cgst: number;
  sgst: number;
  totalSalePrice: number;
  goldRate: number;
  goldMakingChargeRaw: number;
  goldMakingChargeType: string;
  goldDiscountRaw: number;
  goldDiscountType: string;
  discountOnMaking: number;
  diamondMakingChargeRaw: number;
  diamondMakingChargeType: string;
  diamondDiscountRaw: number;
  diamondDiscountType: string;
  diamondDiscount: number;
  stoneDiscountRaw: number;
  stoneDiscountType: string;
  stoneDiscount: number;
  totalSalePriceBeforeTax: number;
  igstPercent: number;
  couponDiscount: number;
  manualCostOverride?: boolean;
}

export interface PosBillDiscountMark {
  amount: number;
  originalGoldDiscountRaw: number;
  originalGoldDiscountType: string;
  originalManualCostOverride: boolean;
}

export interface PosCartItem {
  id: string;
  itemId: number;
  tagNumber: string;
  itemName: string;
  metal: string;
  category: string;
  quantity: number;
  /** Metal purity rate id (e.g. "22K") and diamond purity rate id — the ids a back-dated bill needs a rate for. */
  gPurityId?: string | null;
  dPurityId?: string | null;
  purityPercent?: string | null;
  grossWeight: number;
  netWeight: number;
  diamondCarat: number;
  diamondWeight: number;
  stoneWeight: number;
  pricingModel?: string | null;
  huid?: string | null;
  itemCostDetails?: PosItemCost | null;
  billDiscount?: PosBillDiscountMark | null;
}

export interface PosAppliedBillDiscount {
  mode: "Extra" | "AgreedAmount" | string;
  requestedAmount: number;
  appliedBy?: string | null;
  appliedAt?: string;
}

export interface PosCart {
  id: string;
  status: number;
  shopId: number;
  userId: number;
  items: PosCartItem[];
  grandTotal: number;
  appliedCoupon?: unknown;
  appliedBillDiscount?: PosAppliedBillDiscount | null;
  /** Back-dated bill (BACK_DATE_ROLES): the bill date and the rate per rate id of that date. Null = today, live rates. */
  billDate?: PosBillDate | null;
  /** "Open in Counter POS": the unpaid order this bill replaces (cancelled by Complete Sale). Cleared when the bill is emptied. */
  reopenOrderId?: number | null;
  reopenOrderNo?: string | null;
}

export interface PosBillDate {
  date: string;
  rates: Record<string, number>;
  setBy?: string | null;
}

/** A suggested rate of a past date: from rate history, the shop's last invoice, or none (type it). */
export interface SuggestedRate {
  currentRateId: string;
  description: string;
  rate: number | null;
  source: "RateHistory" | "Invoice" | "None" | string;
  sourceDetail?: string | null;
}

export interface PosSession {
  sessionId: string;
  cartId: string;
}

export interface PosSaleItem {
  id: string;
  itemId: number;
  tagNumber: string;
  quantity: number;
  status: string;
  isBulkItem: boolean;
  itemName: string;
  category: string;
  remainingWeight?: number | null;
}

export type BillDiscountMode = "Extra" | "AgreedAmount";

export interface BillDiscountLineResult {
  cartItemId: string;
  itemName: string;
  tagNumber: string;
  makingCharge: number;
  makingDiscountBefore: number;
  extraDiscount: number;
  makingDiscountAfter: number;
  taxableBefore: number;
  taxableAfter: number;
  gstBefore: number;
  gstAfter: number;
  totalBefore: number;
  totalAfter: number;
  /** Part of extraDiscount taken from metal value (0 when the making charge covered it). */
  metalDiscount?: number;
}

export interface BillDiscountPreview {
  mode: BillDiscountMode;
  requestedAmount: number;
  succeeded: boolean;
  error: string;
  message?: string | null;
  extraDiscount: number;
  /** Part of extraDiscount taken from metal value: only beyond the bill's making charge, up to 10% of metal value. */
  metalDiscount?: number;
  maxExtraDiscount: number;
  maxMakingDiscount?: number;
  maxMetalDiscount?: number;
  billTotalBefore: number;
  gstBefore: number;
  netPayableBefore: number;
  billTotalAfter: number;
  gstAfter: number;
  roundOff: number;
  netPayable: number;
  minNetPayable: number;
  lines: BillDiscountLineResult[];
}

export interface BillDiscountState {
  applied?: PosAppliedBillDiscount | null;
  appliedExtraDiscount: number;
  linesDiscounted: number;
  maxExtraDiscount: number;
  billTotal: number;
  roundOff: number;
  netPayable: number;
  canApply: boolean;
}

/** PaymentMethodType on the server: Cash 0, Card 1, UPI 2, OnlineBanking 3, Exchange (Return Balance) 4. */
export interface PosPaymentEntry {
  method: number;
  amount: number;
  machineOrBank?: string;
  reference?: string;
  note?: string;
  /** OM2: this Return Balance payment is the credit of an old-metal purchase taken at the counter. */
  oldMetalPurchaseId?: number;
}

export interface PosSaleRequest {
  cartId: string;
  customerId: number;
  walletRedeemAmount: number;
  expectedGrandTotal: number;
  paymentDetail: {
    payments: PosPaymentEntry[];
    exchangeItems: [];
    /** Negative = change returned from cash. The counter POS never sends a positive adjustment. */
    adjustAmount: number;
  };
  /** Back-dated bill only: the invoice number typed by the user (saved as typed). */
  invoiceNo?: string;
  /** Cash Customer bill only: the buyer's name (printed on the invoice). */
  buyerName?: string;
}

export interface PosSaleResult {
  orderId: number;
  invoiceId: number;
  invoiceNo: string;
  grandTotal: number;
  changeAmount: number;
  roundOff: number;
  netPayable: number;
}

export interface EditCostPayload {
  goldMakingCharge: number;
  goldMakingChargeType: string;
  goldDiscount: number;
  goldDiscountType: string;
  diamondMakingCharge: number;
  diamondMakingChargeType: string;
  diamondDiscount: number;
  diamondDiscountType: string;
  stoneDiscount: number;
  stoneDiscountType: string;
}

export interface AddPosItemPayload {
  itemId: number;
  quantity: number;
  bulkGrossWeight?: number;
  bulkNetWeight?: number;
  bulkDiamondCarat?: number;
  bulkStoneWeight?: number;
}

// ================================
// Queries
// ================================

export const posCartKey = (cartId: string | null) => ["pos-cart", cartId] as const;
export const billDiscountKey = (cartId: string | null) => ["pos-bill-discount", cartId] as const;

/** GET Cart/{id} — the server reprices the bill with live rates on every read. */
export const usePosCart = (cartId: string | null) =>
  useQuery<PosCart>({
    queryKey: posCartKey(cartId),
    queryFn: async () => (await api.get<PosCart>(`/Cart/${cartId}`)).data,
    enabled: !!cartId,
    refetchOnWindowFocus: false,
  });

/** GET Cart/{id}/bill-discount — the discount now on the bill, and whether this user may change it. */
export const useBillDiscountState = (cartId: string | null, cartVersion: string) =>
  useQuery<BillDiscountState>({
    queryKey: [...billDiscountKey(cartId), cartVersion],
    queryFn: async () => (await api.get<BillDiscountState>(`/Cart/${cartId}/bill-discount`)).data,
    enabled: !!cartId,
    refetchOnWindowFocus: false,
  });

export const searchSaleItems = async (q: string, shopId: number): Promise<PosSaleItem[]> =>
  (await api.get<PosSaleItem[]>(`/SaleItemAvailability/search`, { params: { q, shopId, take: 12 } })).data;

export const lookupSaleItem = async (tag: string, shopId: number): Promise<PosSaleItem> =>
  (await api.get<PosSaleItem>(`/SaleItemAvailability/lookup`, { params: { tag, shopId } })).data;

// ================================
// Mutations
// ================================

export const useStartPosSession = () =>
  useMutation({
    mutationFn: async (body: { userId: number; shopId: number }) =>
      (await api.post<PosSession>("/Session/create", { ...body, timeoutMinutes: 0 })).data,
  });

export const useClosePosSession = () =>
  useMutation({
    mutationFn: async (sessionId: string) => (await api.post(`/Session/${sessionId}/close`)).data,
  });

/** Writes a returned cart into the cache (every cart mutation returns the repriced cart). */
const useSetCart = () => {
  const qc = useQueryClient();
  return (cart: PosCart | undefined | null) => {
    if (cart?.id) qc.setQueryData(posCartKey(cart.id), cart);
    qc.invalidateQueries({ queryKey: ["pos-bill-discount"] });
  };
};

export const useAddPosItem = () => {
  const setCart = useSetCart();
  return useMutation({
    mutationFn: async ({ cartId, item }: { cartId: string; item: AddPosItemPayload }) =>
      (await api.post<PosCart>(`/Cart/${cartId}/items`, item)).data,
    onSuccess: setCart,
  });
};

export const useRemovePosItem = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ cartId, cartItemId }: { cartId: string; cartItemId: string }) => {
      await api.delete(`/Cart/${cartId}/items/${cartItemId}`);
    },
    onSuccess: (_, v) => {
      qc.invalidateQueries({ queryKey: posCartKey(v.cartId) });
      qc.invalidateQueries({ queryKey: ["pos-bill-discount"] });
    },
  });
};

/** The existing Cart Edit Cost (Admin / Store Manager / Manager / Sales Manager / Sales). */
export const useEditPosItemCost = () => {
  const setCart = useSetCart();
  return useMutation({
    mutationFn: async ({ cartId, cartItemId, body }: { cartId: string; cartItemId: string; body: EditCostPayload }) =>
      (await api.put<PosCart>(`/Cart/${cartId}/items/${cartItemId}/cost`, body)).data,
    onSuccess: setCart,
  });
};

export const usePreviewBillDiscount = () =>
  useMutation({
    mutationFn: async ({ cartId, mode, amount }: { cartId: string; mode: BillDiscountMode; amount: number }) =>
      (await api.post<BillDiscountPreview>(`/Cart/${cartId}/bill-discount/preview`, { mode, amount })).data,
  });

export const useApplyBillDiscount = () => {
  const setCart = useSetCart();
  return useMutation({
    mutationFn: async ({ cartId, mode, amount }: { cartId: string; mode: BillDiscountMode; amount: number }) =>
      (await api.post<{ preview: BillDiscountPreview; cart: PosCart }>(`/Cart/${cartId}/bill-discount/apply`, { mode, amount })).data,
    onSuccess: (data) => setCart(data.cart),
  });
};

export const useRemoveBillDiscount = () => {
  const setCart = useSetCart();
  return useMutation({
    mutationFn: async (cartId: string) => (await api.delete<PosCart>(`/Cart/${cartId}/bill-discount`)).data,
    onSuccess: setCart,
  });
};

/** Roles that may key in a back-dated bill, in any shop — same list as the API's BackDatedBill.AllowedRoles. */
export const BACK_DATE_ROLES = ["Admin", "Store Manager", "Manager"];

/** PUT Cart/{id}/bill-date — sets (date + rates) or clears (date null) the back-date of the bill; returns the repriced cart. BACK_DATE_ROLES. */
export const useSetBillDate = () => {
  const setCart = useSetCart();
  return useMutation({
    mutationFn: async ({ cartId, date, rates }: { cartId: string; date: string | null; rates?: Record<string, number> }) =>
      (await api.put<PosCart>(`/Cart/${cartId}/bill-date`, { date, rates: rates ?? {} })).data,
    onSuccess: setCart,
  });
};

/**
 * POST Cart/{id}/bill-date/day-rates — saves the rates of the bill's date as day rates for the bill's shop (24K → every
 * gold purity; typed rates as given) and reprices the bill. The current rates are not changed. BACK_DATE_ROLES.
 */
export const useSaveDayRates = () => {
  const setCart = useSetCart();
  return useMutation({
    mutationFn: async ({ cartId, rate24K, rates }: { cartId: string; rate24K?: number; rates?: Record<string, number> }) =>
      (await api.post<PosCart>(`/Cart/${cartId}/bill-date/day-rates`, { rate24K: rate24K ?? null, rates: rates ?? {} })).data,
    onSuccess: setCart,
  });
};

/** GET Cart/{id}/bill-date/rates?date= — suggested rate of that date for every metal/diamond purity on the bill. BACK_DATE_ROLES. */
export const fetchSuggestedRates = async (cartId: string, date: string): Promise<SuggestedRate[]> =>
  (await api.get<SuggestedRate[]>(`/Cart/${cartId}/bill-date/rates`, { params: { date } })).data;

export const usePosSale = () =>
  useMutation({
    mutationFn: async (body: PosSaleRequest) => (await api.post<PosSaleResult>("/Order/pos-sale", body)).data,
  });

export const fetchInvoicePdf = async (invoiceId: number): Promise<Blob> =>
  (await api.get<Blob>(`/Invoice/${invoiceId}/pdf`, { responseType: "blob" })).data;

export const fetchAdvanceReceiptPdf = async (orderId: number): Promise<Blob> =>
  (await api.get<Blob>(`/Order/${orderId}/advance-receipt-pdf`, { responseType: "blob" })).data;

// ================================
// Bill arithmetic for display (server figures, regrouped)
// ================================

export const isMrpLine = (item: PosCartItem) => String(item.pricingModel ?? "").trim().toUpperCase() === "MRP";

/** Same rule as the server (BackDatedBill.RequiredRateIds): each priced line's metal purity, and its diamond purity when it has diamonds. */
export const requiredRateIds = (items: PosCartItem[]): string[] => {
  const ids = new Map<string, string>();
  for (const i of items) {
    if (isMrpLine(i)) continue;
    const g = (i.gPurityId ?? "").trim();
    if (g) ids.set(g.toUpperCase(), g);
    const d = (i.dPurityId ?? "").trim();
    if (d && ((i.diamondWeight ?? 0) > 0 || (i.diamondCarat ?? 0) > 0)) ids.set(d.toUpperCase(), d);
  }
  return [...ids.values()];
};

/** A readable label per rate id on the bill ("Gold 18K", "Silver 999", "Diamond VVS"), keyed upper-case. */
export const rateIdLabels = (items: PosCartItem[]): Record<string, string> => {
  const labels: Record<string, string> = {};
  for (const i of items) {
    if (isMrpLine(i)) continue;
    const g = (i.gPurityId ?? "").trim();
    if (g && !labels[g.toUpperCase()]) labels[g.toUpperCase()] = `${(i.metal ?? "").trim()} ${g}`.trim();
    const d = (i.dPurityId ?? "").trim();
    if (d && ((i.diamondWeight ?? 0) > 0 || (i.diamondCarat ?? 0) > 0) && !labels[d.toUpperCase()]) labels[d.toUpperCase()] = `Diamond ${d}`;
  }
  return labels;
};

/** True when a bill line's metal is gold (its rate can be derived from a 24K rate). */
export const hasGoldLine = (items: PosCartItem[]) =>
  items.some((i) => !isMrpLine(i) && (i.metal ?? "").trim().toUpperCase() === "GOLD" && !!(i.gPurityId ?? "").trim());

/** The bill-date rate for an id (case-insensitive, as the server reads it). */
export const billDateRate = (billDate: PosBillDate | null | undefined, id: string): number | null => {
  if (!billDate?.rates) return null;
  const key = id.trim().toUpperCase();
  for (const [k, v] of Object.entries(billDate.rates)) if (k.trim().toUpperCase() === key && v > 0) return v;
  return null;
};

/** yyyy-MM-dd of a local date (the bill date input works in the browser's local day). */
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Earliest back-date allowed (server: BackDatedBill.MaxMonthsBack = 3 months). */
export const earliestBillDay = (today = new Date()) => isoDay(new Date(today.getFullYear(), today.getMonth() - 3, today.getDate()));

/** "15 Oct 2026" from yyyy-MM-dd (or an ISO date-time). */
export const formatDay = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

export interface PosBillBreakdown {
  metalValue: number;
  diamondValue: number;
  stoneValue: number;
  mrpTaxable: number;
  makingCharges: number;
  makingDiscount: number;
  diamondStoneDiscount: number;
  extraBillDiscount: number;
  couponDiscount: number;
  taxable: number;
  gst: number;
  billTotal: number;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export const billBreakdown = (cart: PosCart | undefined): PosBillBreakdown => {
  const b: PosBillBreakdown = {
    metalValue: 0, diamondValue: 0, stoneValue: 0, mrpTaxable: 0, makingCharges: 0, makingDiscount: 0,
    diamondStoneDiscount: 0, extraBillDiscount: 0, couponDiscount: 0, taxable: 0, gst: 0, billTotal: 0,
  };
  for (const item of cart?.items ?? []) {
    const c = item.itemCostDetails;
    if (!c) continue;
    const extra = n(item.billDiscount?.amount);
    if (isMrpLine(item)) {
      b.mrpTaxable += n(c.totalSalePriceBeforeTax);
    } else {
      b.metalValue += n(c.goldCost);
      b.diamondValue += n(c.diamondCost);
      b.stoneValue += n(c.stoneCost);
      b.makingCharges += n(c.makingCharges);
      b.makingDiscount += n(c.discountOnMaking) - extra;
      b.extraBillDiscount += extra;
      b.diamondStoneDiscount += n(c.diamondDiscount) + n(c.stoneDiscount);
      b.couponDiscount += n(c.couponDiscount);
    }
    b.taxable += n(c.totalSalePriceBeforeTax);
    b.gst += n(c.igst);
    b.billTotal += n(c.totalSalePrice);
  }
  return b;
};

/** Same rule as the server (PosRounding): nearest rupee, ₹0.50 rounds up. Works in paise to avoid float drift. */
export const roundOffFor = (amount: number) => {
  const paise = Math.round(Math.max(0, amount) * 100);
  const netPaise = Math.floor((paise + 50) / 100) * 100;
  return { netPayable: netPaise / 100, roundOff: (netPaise - paise) / 100 };
};

export const inr = (v: number | null | undefined, digits = 2) =>
  `₹${n(v).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

export const signedInr = (v: number) => (v > 0 ? `+ ${inr(v)}` : v < 0 ? `− ${inr(-v)}` : inr(0));

// ================================
// Invoice number counter ({ShopCode}-{n}, one per shop and financial year)
// ================================

export interface InvoiceCounterView {
  shopId: number;
  shopCode: string;
  financialYear: string;
  lastNumber: number;
  nextNumber: number;
  /** Shown before saving; the number is given out only when the sale is saved. */
  nextInvoiceNo: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
  note?: string | null;
}

export interface InvoiceNoCheck {
  available: boolean;
  message?: string | null;
  /** First free number after the bills of that day (numbers the counter has passed only). */
  suggestion?: string | null;
}

export const invoiceCounterKey = (shopId: number | null | undefined) => ["pos-invoice-counter", shopId ?? 0] as const;

/** GET InvoiceCounter/{shopId} — the next automatic invoice number (nothing is reserved). */
export const useInvoiceCounter = (shopId: number | null | undefined) =>
  useQuery<InvoiceCounterView>({
    queryKey: invoiceCounterKey(shopId),
    queryFn: async () => (await api.get<InvoiceCounterView>(`/InvoiceCounter/${shopId}`)).data,
    enabled: !!shopId,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  });

/** GET InvoiceCounter/{shopId}/check — whether a typed number can be saved on a bill of that date (yyyy-MM-dd). */
export const checkInvoiceNo = async (shopId: number, invoiceNo: string, date: string): Promise<InvoiceNoCheck> =>
  (await api.get<InvoiceNoCheck>(`/InvoiceCounter/${shopId}/check`, { params: { invoiceNo, date } })).data;

/** PUT InvoiceCounter/{shopId} — Admin: move the counter forward (never back). */
export const useSetInvoiceCounter = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { shopId: number; nextNumber: number; reason: string }) =>
      (await api.put<InvoiceCounterView>(`/InvoiceCounter/${v.shopId}`, { nextNumber: v.nextNumber, reason: v.reason })).data,
    onSuccess: (data, v) => qc.setQueryData(invoiceCounterKey(v.shopId), data),
  });
};

// ================================
// Open an unpaid (PendingPayment) order in the Counter POS
// ================================

export interface ReopenInPosResult {
  orderId: number;
  orderNo: string;
  orderDate: string;
  /** yyyy-MM-dd when the order is from an earlier day (the bill is back-dated to it). */
  billDate?: string | null;
  customer?: { id: number; name: string; phone: string } | null;
  added: number;
  notAdded: { itemId: number; tagNumber: string; itemName: string; reason: string }[];
  notes: string[];
}

/** POST Order/{id}/reopen-in-pos — the order's pieces are added to this (empty) POS bill; the order is cancelled only by Complete Sale. */
export const reopenOrderInPos = async (orderId: number, cartId: string): Promise<ReopenInPosResult> =>
  (await api.post<ReopenInPosResult>(`/Order/${orderId}/reopen-in-pos`, { cartId })).data;

