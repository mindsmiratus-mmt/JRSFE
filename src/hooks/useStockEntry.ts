// hooks/useStockEntry.ts
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import api from '@/lib/axios';

// ========================
// Full Types (Based on API payload)
// ========================

// Vendor (nested inside StockEntry)
export interface Vendor {
    id: number;
    name: string;
    phone: string;
    email: string;
    gstin: string;
    pan: string;
    adharNo: string;
    address: string;
    state: string;
    city: string;
    pinCode: string;
    vendorType: string;
    isActive: boolean;
}

// Shop (nested inside StockEntry)
export interface Shop {
    createDate: string;
    createdBy: string;
    updateDate: string;
    updatedBy: string;
    address: string;
    city: string;
    state: string;
    pinCode: string;
    id: number;
    name: string;
    latitude: number;
    longitude: number;
    phone: string;
    email: string;
    gstNo: string;
    isActive: boolean;
}

// Paginated Response Type
export interface PaginatedResponse<T> {
    data: T[];
    total: number;
    page: number;
    limit: number;
}

// Main StockEntry Interface
export interface StockEntry {
    id: number;
    itemId: number;
    tagNumber: string;
    metal: string;
    category: string;
    huid?: string;
    showOnWebsite: boolean;
    isBulkItem: boolean;
    itemName: string;
    brand: string;
    modeOfStock: string;
    caratOrKT: string;
    purityPercent: string;
    stoneName: string;
    dPurityId: string;
    clarity: string;
    color: string;
    cut: string;
    shape: string;
    quantity: number;
    grossWeight: number;
    stoneWeight: number;
    diamondWeight: number;
    diamondCarat: number;
    netWeight: number;
    pureWeight: number;
    purchaseStonePrice: number;
    purchaseDiamondRate: number;
    purchaseGoldRate: number;
    remarks: string;
    salePrice: number;
    stockEntryType: string;
    pricingModel: string;
    goldPurity: string;
    silverPurity: string;
    purchaseMakingCharge: number;
    purchaseMakingChargeType: string;
    // ✅ New sale fields
    saleMakingCharge?: number;
    saleMakingChargeType?: string;
    saleDiamondDiscount?: number;
    saleDiamondDiscountType?: string;
    saleDiscountOnMaking?: number;
    saleDiscountType?: string;
    shopId: number;
    shop: Shop;
    vendorId: number;
    vendor: Vendor;
    createdBy: string;
    createDate: string;
    updatedBy: string;
    updateDate: string;
    stonePrice: number;
}

// ========================
// Payload Types
// ========================

export interface CreateStockEntryData {
    itemId: number;
    tagNumber: string;
    hsnCode?: string;
    huid?: string;
    showOnWebsite: boolean;
    isBulkItem: boolean;
    metal: string;
    brand: string;
    category: string;
    itemName: string;
    modeOfStock: string;
    caratOrKT: string;
    purityPercent: string;
    stoneName: string;
    dPurityId: string;
    clarity: string;
    color: string;
    cut: string;
    shape: string;
    quantity: number;
    grossWeight: number;
    stoneWeight: number;
    diamondWeight: number;
    diamondCarat: number;
    netWeight: number;
    pureWeight: number;
    remarks?: string;
    pricingModel: string;
    stockEntryType: string;
    goldPurity?: string;
    silverPurity?: string;
    purchaseMakingCharge: number;
    purchaseMakingChargeType: string;
    // ✅ New sale fields
    saleMakingCharge?: number;
    saleMakingChargeType?: string;
    saleDiamondDiscount?: number;
    saleDiamondDiscountType?: string;
    saleDiscountOnMaking?: number;
    saleDiscountType?: string;
    shopId: number;
    vendorId: number;
    purchaseGoldRate: number;
    purchaseDiamondRate: number;
    purchaseStonePrice?: number;
    stonePrice: number;
    salePrice?: number;
}

export interface UpdateStockEntryData extends Partial<CreateStockEntryData> {
    id?: number;
}

// Filter params for list
export interface StockEntriesFilter {
    shopId?: number;
    metal?: string;
    fromDate?: string;
    toDate?: string;
    showOnWebsite?: boolean;
    isBulkItem?: boolean;
}

// ========================
// Batch Purchase Types
// ========================

// POST /api/StockEntry/{itemId}/batch
export interface AddBatchStockEntryData {
    itemId?: number;
    tagNumber?: string;
    huid?: string;
    hsnCode?: string;
    metal?: string;
    category?: string;
    itemName?: string;
    brand?: string;
    modeOfStock: string;
    caratOrKT?: string;
    purityPercent?: string;
    stoneName?: string;
    dPurityId?: string;
    clarity?: string;
    color?: string;
    cut?: string;
    shape?: string;
    quantity: number;
    grossWeight: number;
    stoneWeight: number;
    diamondWeight: number;
    diamondCarat: number;
    netWeight: number;
    pureWeight: number;
    remarks?: string;
    stockEntryType: string;
    pricingModel?: string;
    purchaseMakingCharge?: number;
    purchaseMakingChargeType?: string;
    purchaseGoldRate?: number;
    purchaseDiamondRate?: number;
    purchaseStonePrice?: number;
    stonePrice?: number;
    salePrice?: number;
    // ✅ New sale fields
    saleMakingCharge?: number;
    saleMakingChargeType?: string;
    saleDiscountOnMaking?: number;
    saleDiscountType?: string;
    isBulkItem?: boolean;
    showOnWebsite?: boolean;
    shopId: number;
    vendorId?: number | null;
}

// ========================
// Calculate Sale Price Types
// ========================

export interface CalculateSalePricePayload {
    gPurityId: string;
    netWeight: number;
    dPurityId: string;
    diamondWeight: number;
    diamondCarat: number;
    stoneName: string;
    grossWeight: number;
}

export interface CalculateSalePriceResponse {
    goldCost: number;
    diamondCost: number;
    stoneCost: number;
    makingCharges: number;
    discount: number;
    igst: number;
    cgst: number;
    sgst: number;
    otherCharges: number;
    totalSalePrice: number;
}

// ========================
// React Query Hooks
// ========================

// 1. Get All Stock Entries
export const useStockEntries = (filters?: StockEntriesFilter, enabled = true) => {
    return useQuery<StockEntry[]>({
        queryKey: ['stockEntries', filters],
        queryFn: async () => {
            const { data } = await api.get<StockEntry[]>('/StockEntry', {
                params: filters,
            });
            return data;
        },
        enabled,
    });
};

// 1a. One row per physical item (bulk: one row per batch). Read-only.
/** One per line: the stored availability status, or PendingSaleApproval / NotInStore (no availability yet). */
export type StockState =
    | 'Available' | 'TransferReserved' | 'InTransit' | 'Reserved' | 'Sold' | 'PendingSaleApproval' | 'NotInStore' | string;

export interface StockItemView {
    entry: StockEntry;
    /** Item (single piece), Batch, or TransferPart (bulk part split off by a partial transfer). */
    rowKind: 'Item' | 'Batch' | 'TransferPart' | string;
    stockState: StockState;
    /** Every stored row of this ItemId: the current row, batches and history copies. */
    rowCount: number;
    needsReview: boolean;
    reviewReason?: string | null;
    /** Available, TransferReserved, InTransit, Reserved (legacy in transit), Sold; null = not approved for sale. */
    availabilityStatus?: string | null;
    availableQuantity?: number | null;
}

/** Same endpoint with `page`: one page plus the summary of every filtered line (the text filters run on the server). */
export interface StockItemsPageParams extends StockEntriesFilter {
    page: number;
    pageSize: number;
    tagNumber?: string;
    itemName?: string;
    category?: string;
    entryType?: string;
    /** One stock state (e.g. "Available"), or "NeedsReview"; the summary still counts every state. */
    stockState?: string;
}

export interface StockRegisterSummary {
    /** Lines (items & bulk batches) after every filter. */
    total: number;
    /** Lines per stock state; the values add up to `total`. */
    states: Record<string, number>;
    needsReview: number;
}

export interface StockItemsPage {
    data: StockItemView[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    summary: StockRegisterSummary;
}

export const useStockItemsPage = (params: StockItemsPageParams, enabled = true) => {
    return useQuery<StockItemsPage>({
        // Under 'stockEntries' so every stock mutation that refreshes the list refreshes this view too.
        queryKey: ['stockEntries', 'onePerItemPage', params],
        queryFn: async () => {
            const { data } = await api.get<StockItemsPage>('/StockEntry/one-per-item', { params });
            return data;
        },
        enabled,
        // Keep the current page on screen while the next page or filter loads.
        placeholderData: keepPreviousData,
    });
};

export const useStockItems = (filters?: StockEntriesFilter, enabled = true) => {
    return useQuery<StockItemView[]>({
        // Under 'stockEntries' so every stock mutation that refreshes the list refreshes this view too.
        queryKey: ['stockEntries', 'onePerItem', filters],
        queryFn: async () => {
            const { data } = await api.get<StockItemView[]>('/StockEntry/one-per-item', { params: filters });
            return data;
        },
        enabled,
    });
};

// 1b. Item history: stored lifecycle events (Recorded) plus, for older steps, entries rebuilt from the documents. Read-only.
export type StockHistoryOrigin = 'Recorded' | 'FromDocuments';

/** The staff marker the backfill stores when the historical staff member is not known. */
export const UNRECORDED_STAFF = 'Not recorded (historical)';

export interface StockHistoryEntry {
    /** Restocked = a pending return approved and put back in stock; Other = a recorded step this app version does not know (title shows the raw type). */
    type: 'StockAdded' | 'TransferredOut' | 'TransferredIn' | 'IssuedOut' | 'ReturnedIn' | 'Sold' | 'Returned' | 'Restocked' | 'StockAdjusted' | 'Cancelled' | 'Other';
    title: string;
    /** Oldest first in the response. */
    occurredAt: string;
    shopName?: string | null;
    documentNo?: string | null;
    /** Older one-line text, kept for compatibility; the drawer shows the structured fields below. */
    details?: string | null;
    origin: StockHistoryOrigin;
    sourceKey?: string | null;
    /** Supplier/customer copied at the time (Recorded only). */
    partyName?: string | null;
    /** Staff member (Recorded only); null or UNRECORDED_STAFF = not known. */
    recordedBy?: string | null;
    quantity?: number | null;
    /** Transfers: the other shop. */
    otherShopName?: string | null;
    /** What the structured fields don't say (import, cancel reason, return outcome, website dispatch…). */
    note?: string | null;
    /** Raw stored EventType (Recorded only), e.g. "Adjusted"; kept for diagnosis. */
    eventType?: string | null;
    /** Who partyName is: "Supplier", "Customer" or another party type sent by the server. */
    partyLabel?: string | null;
    /** Structured reason code (Recorded only), e.g. RETURN_BACK_IN_STOCK, STOCK_EDIT. */
    purpose?: string | null;
    /** Gross weight moved by the step, grams (when known). */
    grossWeight?: number | null;
    /** What the step left the item as, e.g. "In transit, not for sale", "Back in stock". */
    availabilityAfter?: string | null;
}

export interface StockHistoryRow {
    id: string;
    createDate: string;
    stockEntryType?: string | null;
    modeOfStock?: string | null;
    shopId: number;
    shopName?: string | null;
    quantity: number;
    grossWeight: number;
    remarks?: string | null;
    role: string;
}

export interface StockItemHistory {
    itemId: number;
    tagNumber: string;
    itemName: string;
    metal: string;
    category: string;
    isBulkItem: boolean;
    currentShopId?: number | null;
    currentShopName?: string | null;
    availabilityStatus?: string | null;
    availableQuantity?: number | null;
    stockState: StockState;
    needsReview: boolean;
    reviewReason?: string | null;
    entries: StockHistoryEntry[];
    rows: StockHistoryRow[];
    notes: string[];
}

export const useStockItemHistory = (itemId: number | null) => {
    return useQuery<StockItemHistory>({
        queryKey: ['stockEntries', 'itemHistory', itemId],
        queryFn: async () => {
            const { data } = await api.get<StockItemHistory>(`/StockEntry/item/${itemId}/history`);
            return data;
        },
        enabled: itemId != null,
    });
};

// 2. Get Single Stock Entry by ID
export const useStockEntry = (id: string | null) => {
  return useQuery<StockEntry>({
    queryKey: ['stockEntry', id],
    queryFn: async () => {
      const { data } = await api.get<StockEntry>(`/StockEntry/${id}`);
      return data;
    },
    enabled: !!id,
  });
};

// 3. Create Stock Entry
export const useCreateStockEntry = () => {
    const queryClient = useQueryClient();

    return useMutation<StockEntry, Error, CreateStockEntryData>({
        mutationFn: async (payload) => {
            const { data } = await api.post<StockEntry>('/StockEntry', payload);
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['stockEntries'] });
        },
    });
};

// 4. Update Stock Entry
export const useUpdateStockEntry = () => {
    const queryClient = useQueryClient();

    return useMutation<
        void,
        Error,
        { id: number; data: UpdateStockEntryData }
    >({
        mutationFn: async ({ id, data }) => {
            await api.put(`/StockEntry/${id}`, { ...data, id });
        },
        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({ queryKey: ['stockEntries'] });
            queryClient.invalidateQueries({ queryKey: ['stockEntry', variables.id] });
        },
    });
};

// 5. Delete Stock Entry
export const useDeleteStockEntry = () => {
    const queryClient = useQueryClient();

    return useMutation<void, Error, number>({
        mutationFn: async (id) => {
            await api.delete(`/StockEntry/${id}`);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['stockEntries'] });
        },
    });
};

// 6. Import with Summary
export type StockImportStatus = 'Valid' | 'Warning' | 'Invalid' | 'Duplicate';

export interface StockImportIssue {
    column?: string | null;
    severity: 'Error' | 'Duplicate' | 'Warning';
    message: string;
}

export interface StockImportRow {
    rowNumber: number;
    status: StockImportStatus;
    values: Record<string, string>;
    issues: StockImportIssue[];
}

export interface StockImportPreview {
    fileName: string;
    fileHash: string;
    totals: {
        total: number;
        valid: number;
        warning: number;
        invalid: number;
        duplicate: number;
        importable: number;
        toWebsite: number;
    };
    fileWarnings: string[];
    rows: StockImportRow[];
}

export interface StockImportCommitResult {
    status: 'Completed' | 'CompletedWithExclusions';
    totalRows: number;
    importedRows: number;
    excludedRows: number;
    imported: {
        rowNumber: number;
        itemId: number;
        tagNumber: string;
        stockEntryId: string;
        isBulkItem: boolean;
        showOnWebsite: boolean;
    }[];
    excluded: StockImportRow[];
}

// Reads and checks an Excel file; nothing is saved.
export const useStockImportPreview = () => {
    return useMutation<StockImportPreview, unknown, File>({
        mutationFn: async (file) => {
            const formData = new FormData();
            formData.append('file', file);
            const { data } = await api.post<StockImportPreview>('/StockEntry/import/preview', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            return data;
        },
    });
};

// Imports the previewed file. The server re-checks it and answers 409 (with a fresh preview) if anything changed.
export const useStockImportCommit = () => {
    const queryClient = useQueryClient();

    return useMutation<StockImportCommitResult, unknown, { file: File; fileHash: string; rowNumbers: number[] }>({
        mutationFn: async ({ file, fileHash, rowNumbers }) => {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('fileHash', fileHash);
            formData.append('confirmedRowNumbers', rowNumbers.join(','));
            const { data } = await api.post<StockImportCommitResult>('/StockEntry/import/commit', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['stockEntries'] });
            queryClient.invalidateQueries({ queryKey: ['stockNotInAvailability'] });
        },
    });
};

export interface PendingStockDeleteRow {
    id: string;
    itemId: number;
    tagNumber: string;
    showOnWebsite: boolean;
    voidedBatches: number;
    reasons: string[];
}

export interface PendingStockDeleteResult {
    deleted: PendingStockDeleteRow[];
    blocked: PendingStockDeleteRow[];
}

// Deletes stock entries still pending Sale Approval; rows that are not safe to delete come back in `blocked`.
export const useDeletePendingStock = () => {
    const queryClient = useQueryClient();

    return useMutation<PendingStockDeleteResult, unknown, string[]>({
        mutationFn: async (ids) => {
            const { data } = await api.post<PendingStockDeleteResult>('/StockEntry/pending/delete', { ids });
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['stockNotInAvailability'] });
            queryClient.invalidateQueries({ queryKey: ['stockEntries'] });
        },
    });
};

// 7. Export (returns blob URL)
/** What the export lists: `view` "item" = One row per item (every page), "all" = All rows; the rest are the screen's filters. */
export interface StockExportParams extends Omit<StockItemsPageParams, 'page' | 'pageSize'> {
    view: 'item' | 'all';
}

export const useStockEntryExport = () => {
    return useMutation<string, Error, StockExportParams>({
        mutationFn: async (params) => {
            const { data } = await api.get('/StockEntry/export', { params, responseType: 'blob' });
            const url = URL.createObjectURL(data);
            return url;
        },
    });
};

// 8. Template (returns blob URL)
export const useStockEntryTemplate = () => {
    return useMutation<string, Error, void>({
        mutationFn: async () => {
            const { data } = await api.get('/StockEntry/template', { responseType: 'blob' });
            const url = URL.createObjectURL(data);
            return url;
        },
    });
};

// 9. Calculate Sale Price
export const useCalculateSalePrice = () => {
    return useMutation<
        CalculateSalePriceResponse,
        Error,
        CalculateSalePricePayload
    >({
        mutationFn: async (payload) => {
            const { data } = await api.post<CalculateSalePriceResponse>(
                '/CalculateSalePrice',
                payload
            );
            return data;
        },
    });
};

// 10. Add Batch to Existing Bulk Item
export const useAddBatchStockEntry = () => {
    const queryClient = useQueryClient();

    return useMutation<
        StockEntry,
        Error,
        { itemId: number; payload: AddBatchStockEntryData }
    >({
        mutationFn: async ({ itemId, payload }) => {
            const { data } = await api.post<StockEntry>(
                `/StockEntry/${itemId}/batch`,
                payload
            );
            return data;
        },
        onSuccess: (_data, { itemId }) => {
            queryClient.invalidateQueries({ queryKey: ['stockEntries'] });
            queryClient.invalidateQueries({ queryKey: ['stockEntry', itemId] });
        },
    });
};

// 11. Get only bulk stock entries
export const useBulkStockEntries = () => {
    return useQuery<StockEntry[]>({
        queryKey: ['stockEntries', 'bulk-only'],
        queryFn: async () => {
            const { data } = await api.get<StockEntry[]>('/StockEntry', {
                params: { isBulkItem: true },
            });
            return data;
        },
    });
};