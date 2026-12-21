// Stock → Old Metal, OM1 (JRS docs/OldMetal/OLD_METAL_PLAN.md): register of every old-metal purchase, the metal in the
// shop now, the purchase detail, Admin cancel / mark-in-store. API: JRS OldMetalController (api/OldMetal).
// Purchases are still created on the customer's wallet page (POST api/Wallet/old-metal-purchase), unchanged.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/axios";

export type OldMetalStatus = "InStore" | "PartlyUsed" | "Used" | "Cancelled" | "BeforeTracking";

export interface OldMetalRegisterFilters {
    fromDate?: string | null;
    toDate?: string | null;
    shopId?: number | null;
    metalType?: string | null;
    /** "all", "onhand" (In store + Partly used) or a status code. */
    status?: string | null;
    search?: string | null;
    page?: number;
    pageSize?: number;
}

export interface OldMetalRow {
    id: number;
    purchaseNo: string;
    purchaseDate: string;
    customerId: number;
    customerName: string | null;
    customerPhone: string | null;
    shopId: number | null;
    shopName: string | null;
    metalType: string;
    purity: string | null;
    grossWeight: number;
    /** The stored "net" weight (Gross × Purity %): the fine weight. */
    fineWeight: number;
    rate: number;
    totalCost: number;
    remainingGrossWeight: number;
    remainingFineWeight: number;
    status: OldMetalStatus;
    createdBy: string | null;
    /** OM2: the bill it was used on at the counter, and how much of it that bill used. */
    linkedInvoiceId: number | null;
    linkedInvoiceNo: string | null;
    linkedAmount: number | null;
}

export interface OldMetalTotals {
    count: number;
    grossWeight: number;
    fineWeight: number;
    amount: number;
}

export interface OldMetalRegisterResult {
    data: OldMetalRow[];
    totalCount: number;
    page: number;
    pageSize: number;
    totals: OldMetalTotals;
    metals: string[];
}

export interface OldMetalOnHand {
    metalType: string;
    purchases: number;
    grossWeight: number;
    fineWeight: number;
    cost: number;
}

export interface OldMetalWalletEntry {
    createdAt: string;
    transactionType: "Credit" | "Debit" | string;
    source: string;
    amount: number;
    returnBalanceAfter: number;
    note: string | null;
}

export interface OldMetalDetail extends OldMetalRow {
    purityPercent: number | null;
    remarks: string | null;
    cancelledAt: string | null;
    cancelledBy: string | null;
    cancelReason: string | null;
    shopDisplayName: string | null;
    shopAddress: string | null;
    shopPhone: string | null;
    shopGstNo: string | null;
    walletEntries: OldMetalWalletEntry[];
    customerReturnBalance: number | null;
    canCancel: boolean;
    cancelBlockedReason: string | null;
    canMarkInStore: boolean;
    // OM3: move to stock (JRS docs/OldMetal/OLD_METAL_PLAN.md §2.4 B)
    stockReceiptId: number | null;
    stockReceiptNo: string | null;
    stockReceiptStatus: "Open" | "Completed" | null;
    stockPieces: OldMetalStockPiece[];
    canMoveToStock: boolean;
    moveToStockBlockedReason: string | null;
    /** OM4: melt / sell batches that took weight from this purchase. */
    batches: OldMetalPurchaseBatchUse[];
}

export interface OldMetalPurchaseBatchUse {
    batchId: number;
    batchNo: string;
    kind: "Sale" | "Refine";
    status: "Sent" | "Settled" | "Cancelled";
    sentDate: string;
    partyName: string;
    grossWeight: number;
    fineWeight: number;
}

export interface OldMetalStockPiece {
    itemId: number;
    tagNumber: string;
    itemName: string;
    grossWeight: number;
    pureWeight: number;
}

export interface OldMetalToStockResult {
    receiptId: number;
    receiptNo: string;
    alreadyOpen: boolean;
}

export interface OldMetalActionResult {
    id: number;
    purchaseNo: string;
    status: OldMetalStatus;
    message: string;
}

export const OLD_METAL_STATUS_LABEL: Record<string, string> = {
    InStore: "In store",
    PartlyUsed: "Partly used",
    Used: "Used",
    Cancelled: "Cancelled",
    BeforeTracking: "Before tracking",
};

export const OLD_METAL_STATUS_CLASS: Record<string, string> = {
    InStore: "bg-emerald-50 text-emerald-700 border-emerald-200",
    PartlyUsed: "bg-amber-50 text-amber-800 border-amber-200",
    Used: "bg-blue-50 text-blue-700 border-blue-200",
    Cancelled: "bg-gray-100 text-gray-600 border-gray-200",
    BeforeTracking: "bg-gray-50 text-gray-500 border-gray-200",
};

const keys = {
    all: ["old-metal"] as const,
    register: (f: OldMetalRegisterFilters) => ["old-metal", "register", f] as const,
    onHand: (shopId: number | null | undefined) => ["old-metal", "on-hand", shopId ?? null] as const,
    detail: (id: number) => ["old-metal", "detail", id] as const,
};

export const useOldMetalRegister = (filters: OldMetalRegisterFilters) =>
    useQuery<OldMetalRegisterResult>({
        queryKey: keys.register(filters),
        queryFn: async () => (await api.post<OldMetalRegisterResult>("/OldMetal/register", filters)).data,
        placeholderData: keepPreviousData,
    });

export const useOldMetalOnHand = (shopId: number | null | undefined) =>
    useQuery<OldMetalOnHand[]>({
        queryKey: keys.onHand(shopId),
        queryFn: async () => (await api.get<OldMetalOnHand[]>("/OldMetal/on-hand", { params: { shopId: shopId ?? undefined } })).data,
    });

export const useOldMetalPurchaseDetail = (id: number | null) =>
    useQuery<OldMetalDetail>({
        queryKey: keys.detail(id ?? 0),
        queryFn: async () => (await api.get<OldMetalDetail>(`/OldMetal/${id}`)).data,
        enabled: !!id,
    });

/** Each action refreshes the old-metal screens and the customer's wallet (a cancel takes the credit back). */
const useOldMetalMutation = <TVars,>(fn: (vars: TVars) => Promise<OldMetalActionResult>) => {
    const queryClient = useQueryClient();
    return useMutation<OldMetalActionResult, unknown, TVars>({
        mutationFn: fn,
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: keys.all }),
                queryClient.invalidateQueries({ queryKey: ["wallet"] }),
            ]);
        },
    });
};

export const useCancelOldMetalPurchase = () =>
    useOldMetalMutation(async ({ id, reason }: { id: number; reason: string }) =>
        (await api.post<OldMetalActionResult>(`/OldMetal/${id}/cancel`, { reason })).data);

export const useMarkOldMetalInStore = () =>
    useOldMetalMutation(async (id: number) => (await api.post<OldMetalActionResult>(`/OldMetal/${id}/mark-in-store`)).data);

/** OM3: opens (or continues) the purchase's Receive Stock receipt; the caller goes to Receive Stock with it. */
export const useMoveOldMetalToStock = () => {
    const queryClient = useQueryClient();
    return useMutation<OldMetalToStockResult, unknown, number>({
        mutationFn: async (id) => (await api.post<OldMetalToStockResult>(`/OldMetal/${id}/to-stock`)).data,
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: keys.all }),
                queryClient.invalidateQueries({ queryKey: ["purchaseReceipts"] }),
            ]);
        },
    });
};

/** The server's message for a refused request, else the fallback. */
export const oldMetalError = (error: unknown, fallback = "Something went wrong. Nothing was changed."): string => {
    const data = (error as { response?: { data?: unknown } })?.response?.data as { message?: string } | string | undefined;
    if (typeof data === "string" && data.trim()) return data;
    if (data && typeof data === "object" && typeof data.message === "string" && data.message.trim()) return data.message;
    return fallback;
};

/** Opens the purchase voucher print page in a new tab. Returns false when pop-ups are blocked. */
export const openOldMetalPrint = (id: number) => !!window.open(`/print/old-metal/${id}`, "_blank");

export const grams = (n: number | null | undefined) => `${(n ?? 0).toFixed(3)} g`;
export const rupees = (n: number | null | undefined) =>
    `₹${(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
