// Old metal melt / sell batches, OM4 (JRS docs/OldMetal/OLD_METAL_PLAN.md §2.3, §2.4 C). API: JRS OldMetalController
// (api/OldMetal/batches…). Saving a batch takes the weight off the purchases; an Admin records the result or cancels it.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/axios";

export type OldMetalBatchKind = "Sale" | "Refine";
export type OldMetalBatchStatus = "Sent" | "Settled" | "Cancelled";

export const BATCH_KIND_LABEL: Record<string, string> = { Sale: "Sell to buyer", Refine: "Send for refining" };
export const BATCH_STATUS_LABEL: Record<string, string> = { Sent: "Sent", Settled: "Settled", Cancelled: "Cancelled" };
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

export interface CreateOldMetalBatchRequest {
    clientRequestId: string;
    shopId: number;
    metalType: string;
    kind: OldMetalBatchKind;
    partyVendorId?: number | null;
    partyName?: string | null;
    notes?: string | null;
    /** grossWeight null = all that is free. */
    lines: { purchaseId: number; grossWeight?: number | null }[];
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
    grossWeight: number;
    fineWeight: number;
    cost: number;
    status: OldMetalBatchStatus;
    resultDate: string | null;
    amountReceived: number | null;
    fineWeightReturned: number | null;
    partyBillNo: string | null;
    /** Sale: amount − cost. */
    gain: number | null;
    /** Refine: fine weight lost, % of the fine weight sent. */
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
        purchaseId: number; purchaseNo: string; purchaseDate: string; customerName: string | null; purity: string | null;
        grossWeight: number; fineWeight: number; cost: number;
    }[];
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
