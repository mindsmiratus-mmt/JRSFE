// Melting batches (JRS docs/OldMetal/MELTING_PLAN.md, on OM4 of OLD_METAL_PLAN.md). API: JRS OldMetalController
// (api/OldMetal/batches…, /fine-metal). Old stock and customer old metal go out together; fine metal, money or both come back.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/axios";

export type OldMetalBatchKind = "Sale" | "Refine";
export type OldMetalBatchStatus = "Sent" | "Settled" | "Cancelled";

export const BATCH_STATUS_LABEL: Record<string, string> = { Sent: "At refinery", Settled: "Received", Cancelled: "Cancelled" };
export const BATCH_STATUS_CLASS: Record<string, string> = {
    Sent: "bg-amber-50 text-amber-800 border-amber-200",
    Settled: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Cancelled: "bg-gray-100 text-gray-600 border-gray-200",
};

export interface OldMetalBatchCandidate {
    purchaseId: number;
    purchaseNo: string;
    purchaseDate: string;
    customerName: string | null;
    metalType: string;
    purity: string | null;
    remainingGrossWeight: number;
    remainingFineWeight: number;
    /** Tagged on an open "Move to stock" receipt: not free until that receipt is finished. */
    openStockReceiptGross: number;
    freeGrossWeight: number;
    freeFineWeight: number;
    freeCost: number;
}

/** A tagged, available stock piece that can go for melting. */
export interface MeltingStockCandidate {
    itemId: number;
    tagNumber: string;
    itemName: string;
    category: string | null;
    purity: string | null;
    inStockSince: string;
    grossWeight: number;
    fineWeight: number;
}

/** Fine metal in a shop now (received from melting). */
export interface FineMetalRow {
    shopId: number;
    shopName: string | null;
    metalType: string;
    itemId: number;
    weight: number;
}

export type FineMetalUse = "Karigar" | "Dealer" | "Other";

export interface TakeOutFineMetalRequest {
    clientRequestId: string;
    shopId: number;
    metalType: string;
    use: FineMetalUse;
    weight: number;
    personName?: string | null;
    note?: string | null;
}

export interface CorrectFineMetalRequest {
    clientRequestId: string;
    shopId: number;
    metalType: string;
    /** The weight shown when the form was opened. */
    currentWeight: number;
    newWeight: number;
    reason: string;
}

export interface AddFineMetalOpeningRequest {
    clientRequestId: string;
    shopId: number;
    metalType: string;
    weight: number;
    note?: string | null;
}

export interface FineMetalChangeResult {
    itemId: number;
    weight: number;
    message: string;
    alreadySaved: boolean;
}

export interface CreateOldMetalBatchRequest {
    clientRequestId: string;
    shopId: number;
    metalType: string;
    partyVendorId?: number | null;
    partyName?: string | null;
    notes?: string | null;
    /** grossWeight null = all that is free. */
    lines: { purchaseId: number; grossWeight?: number | null }[];
    stockItemIds: number[];
}

export interface OldMetalBatchListFilters {
    fromDate?: string | null;
    toDate?: string | null;
    shopId?: number | null;
    metalType?: string | null;
    status?: string | null;
    search?: string | null;
    page?: number;
    pageSize?: number;
}

export interface OldMetalBatchRow {
    id: number;
    batchNo: string;
    sentDate: string;
    shopId: number;
    shopName: string | null;
    metalType: string;
    kind: OldMetalBatchKind;
    partyName: string;
    purchases: number;
    stockItems: number;
    grossWeight: number;
    fineWeight: number;
    cost: number;
    status: OldMetalBatchStatus;
    resultDate: string | null;
    amountReceived: number | null;
    fineWeightReturned: number | null;
    partyBillNo: string | null;
    /** Money only, no stock pieces: amount − cost. */
    gain: number | null;
    /** Metal only: fine weight lost, % of the fine weight sent (negative = more than expected). */
    lossPercent: number | null;
    createdBy: string | null;
}

export interface OldMetalBatchListResult {
    data: OldMetalBatchRow[];
    totalCount: number;
    page: number;
    pageSize: number;
    totals: { count: number; grossWeight: number; fineWeight: number; cost: number; amountReceived: number };
}

export interface OldMetalBatchDetail extends OldMetalBatchRow {
    partyVendorId: number | null;
    notes: string | null;
    rate: number | null;
    resultNotes: string | null;
    settledBy: string | null;
    cancelledAt: string | null;
    cancelledBy: string | null;
    cancelReason: string | null;
    shopDisplayName: string | null;
    shopAddress: string | null;
    shopPhone: string | null;
    shopGstNo: string | null;
    lines: {
        id: number; purchaseId: number | null; purchaseNo: string | null; purchaseDate: string | null; customerName: string | null;
        itemId: number | null; tagNumber: string | null; itemName: string | null; purity: string | null;
        grossWeight: number; fineWeight: number; cost: number;
    }[];
    /** Fine metal of this kind in the shop now, before this batch's result. */
    fineMetalInShop: number;
    canRecordResult: boolean;
    canCancel: boolean;
}

export interface OldMetalBatchResultRequest {
    resultDate?: string | null;
    amountReceived?: number | null;
    rate?: number | null;
    fineWeightReturned?: number | null;
    partyBillNo?: string | null;
    notes?: string | null;
}

export interface OldMetalBatchActionResult {
    id: number;
    batchNo: string;
    status: OldMetalBatchStatus;
    message: string;
    alreadySaved: boolean;
}

const keys = {
    candidates: (shopId: number | null, metal: string | null) => ["old-metal", "batch-candidates", shopId, metal] as const,
    list: (f: OldMetalBatchListFilters) => ["old-metal", "batches", f] as const,
    detail: (id: number) => ["old-metal", "batch", id] as const,
};

export const useOldMetalBatchCandidates = (shopId: number | null, metal: string | null) =>
    useQuery<OldMetalBatchCandidate[]>({
        queryKey: keys.candidates(shopId, metal),
        queryFn: async () => (await api.get<OldMetalBatchCandidate[]>("/OldMetal/batches/candidates", { params: { shopId, metal: metal || undefined } })).data,
        enabled: !!shopId,
    });

/** Available tagged pieces of the shop and metal in stock since `before` or earlier, oldest first (at most 200). */
export const useMeltingStockCandidates = (shopId: number | null, metal: string | null, before: string | null, enabled: boolean) =>
    useQuery<MeltingStockCandidate[]>({
        queryKey: ["old-metal", "melting-stock", shopId, metal, before],
        queryFn: async () => (await api.get<MeltingStockCandidate[]>("/OldMetal/batches/stock-candidates", { params: { shopId, metal, before: before || undefined } })).data,
        enabled: enabled && !!shopId && !!metal,
    });

/** One scanned tag; the server answers with the reason when the piece cannot go. */
export const useMeltingStockLookup = () =>
    useMutation<MeltingStockCandidate, unknown, { shopId: number; metal: string; tag: string }>({
        mutationFn: async (params) => (await api.get<MeltingStockCandidate>("/OldMetal/batches/stock-lookup", { params })).data,
    });

export const useFineMetal = (shopId?: number | null) =>
    useQuery<FineMetalRow[]>({
        queryKey: ["old-metal", "fine-metal", shopId ?? null],
        queryFn: async () => (await api.get<FineMetalRow[]>("/OldMetal/fine-metal", { params: { shopId: shopId || undefined } })).data,
    });

/** Success or not, the card reloads: a refusal often means the weight changed meanwhile. */
const useFineMetalMutation = <TVars,>(path: string) => {
    const queryClient = useQueryClient();
    return useMutation<FineMetalChangeResult, unknown, TVars>({
        mutationFn: async (req) => (await api.post<FineMetalChangeResult>(`/OldMetal/fine-metal/${path}`, req)).data,
        onSettled: async () => {
            await queryClient.invalidateQueries({ queryKey: ["old-metal"] });
            await queryClient.invalidateQueries({ queryKey: ["stockEntries"] });
        },
    });
};

/** Admin, Store Manager, Manager: takes grams out of the shop's fine metal. */
export const useTakeOutFineMetal = () => useFineMetalMutation<TakeOutFineMetalRequest>("use");
/** Admin: sets the right weight, with a reason. */
export const useCorrectFineMetal = () => useFineMetalMutation<CorrectFineMetalRequest>("correct");
/** Admin: the fine metal a shop already had, once per shop and metal. */
export const useAddFineMetalOpening = () => useFineMetalMutation<AddFineMetalOpeningRequest>("opening");

export const useOldMetalBatches = (filters: OldMetalBatchListFilters) =>
    useQuery<OldMetalBatchListResult>({
        queryKey: keys.list(filters),
        queryFn: async () => (await api.post<OldMetalBatchListResult>("/OldMetal/batches/list", filters)).data,
        placeholderData: keepPreviousData,
    });

export const useOldMetalBatch = (id: number | null) =>
    useQuery<OldMetalBatchDetail>({
        queryKey: keys.detail(id ?? 0),
        queryFn: async () => (await api.get<OldMetalBatchDetail>(`/OldMetal/batches/${id}`)).data,
        enabled: !!id,
    });

/** Every batch action changes purchases too (weights and statuses): refresh all old-metal screens. */
const useBatchMutation = <TVars,>(fn: (vars: TVars) => Promise<OldMetalBatchActionResult>) => {
    const queryClient = useQueryClient();
    return useMutation<OldMetalBatchActionResult, unknown, TVars>({
        mutationFn: fn,
        onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["old-metal"] }); },
    });
};

export const useCreateOldMetalBatch = () =>
    useBatchMutation(async (req: CreateOldMetalBatchRequest) => (await api.post<OldMetalBatchActionResult>("/OldMetal/batches", req)).data);

export const useRecordOldMetalBatchResult = () =>
    useBatchMutation(async ({ id, ...req }: OldMetalBatchResultRequest & { id: number }) =>
        (await api.post<OldMetalBatchActionResult>(`/OldMetal/batches/${id}/result`, req)).data);

export const useCancelOldMetalBatch = () =>
    useBatchMutation(async ({ id, reason }: { id: number; reason: string }) =>
        (await api.post<OldMetalBatchActionResult>(`/OldMetal/batches/${id}/cancel`, { reason })).data);

/** Opens the dispatch note print page in a new tab. Returns false when pop-ups are blocked. */
export const openOldMetalBatchPrint = (id: number) => !!window.open(`/print/old-metal-batch/${id}`, "_blank");

/** Admin, Store Manager or Manager may create a batch (and move old metal to stock). The server checks again. */
export const canManageOldMetal = (roles: string[]) => roles.some((r) => ["Admin", "Store Manager", "Manager"].includes(r));
