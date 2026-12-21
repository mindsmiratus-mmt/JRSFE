// Supplier purchase receipts (Stock → Receive Stock). API: JRS PurchaseReceiptController.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/axios";

export interface PurchaseReceiptLineRequest {
    category: string;
    itemName: string;
    metal: string;
    caratOrKT?: string;
    huid?: string;
    grossWeight: number;
    stoneWeight: number;
    diamondCarat: number;
    dPurityId?: string;
    clarity?: string;
    color?: string;
    cut?: string;
    shape?: string;
    stoneName?: string;
    stonePrice?: number;
    purchaseGoldRate?: number;
    purchaseMakingCharge?: number;
    purchaseMakingChargeType?: string;
    purchaseDiamondRate?: number;
    purchaseStonePrice?: number;
    pricingModel?: string;
    salePrice?: number;
    saleMakingCharge?: number | null;
    saleMakingChargeType?: string | null;
    saleDiscountOnMaking?: number | null;
    saleDiscountType?: string | null;
    brand?: string;
    hsnCode?: string;
    remarks?: string;
    showOnWebsite: boolean;
    isBulkItem: boolean;
    quantity: number;
}

export interface CreatePurchaseReceiptRequest {
    clientRequestId: string;
    vendorId: number;
    shopId: number;
    supplierInvoiceNo: string;
    supplierInvoiceDate: string;
    /** yyyy-MM-dd of an older receipt entered late; omit for today (the server stamps the save time). */
    receivedDate?: string;
    invoicePieces?: number | null;
    invoiceGrossWeight?: number | null;
    invoiceNetWeight?: number | null;
    invoiceDiamondCarat?: number | null;
    /** Entered from the supplier invoice. Taxable amount and invoice total are calculated by the server. */
    invoiceTaxAmount?: number | null;
    differenceReason?: string;
    remarks?: string;
    lines: PurchaseReceiptLineRequest[];
}

export interface PurchaseReceiptSavedLine {
    line: number;
    stockEntryId: string;
    itemId: number;
    tagNumber: string;
    netWeight: number;
    pureWeight: number;
    purchaseAmount: number | null;
    salePrice: number | null;
}

export interface PurchaseReceiptSaveResult {
    id: number;
    receiptNo: string;
    alreadySaved: boolean;
    calcPieces: number;
    calcAmount: number;
    lines: PurchaseReceiptSavedLine[];
}

export interface PurchaseReceiptLineError {
    line: number;
    message: string;
}

export interface PurchaseReceiptListItem {
    id: number;
    receiptNo: string;
    vendorId: number;
    vendorName: string | null;
    supplierInvoiceNo: string;
    supplierInvoiceDate: string;
    shopId: number;
    shopName: string | null;
    receivedDate: string;
    createdBy: string;
    calcPieces: number;
    calcAmount: number;
    lineCount: number;
    pendingCount: number;
    approvedCount: number;
    hasDifference: boolean;
    /** "Open" (still being received item by item) or "Completed". */
    receiptStatus: ReceiptStatus;
}

export type ReceiptStatus = "Open" | "Completed";

export interface PurchaseReceiptDetailLine {
    stockEntryId: string;
    itemId: number;
    tagNumber: string;
    category: string;
    itemName: string;
    metal: string;
    caratOrKT: string;
    huid: string | null;
    quantity: number;
    isBulkItem: boolean;
    grossWeight: number;
    stoneWeight: number;
    diamondCarat: number;
    netWeight: number;
    pureWeight: number;
    purchaseGoldRate: number | null;
    purchaseMakingCharge: number | null;
    purchaseMakingChargeType: string | null;
    purchaseDiamondRate: number | null;
    purchaseDiamondRateUnit: string | null;
    purchaseStonePrice: number | null;
    purchaseAmount: number | null;
    pricingModel: string | null;
    salePrice: number | null;
    status: string;
    currentShopId: number;
    currentShopName: string | null;
    // The rest of the entered values (to load a line of an open receipt back into the entry panel).
    dPurityId: string | null;
    clarity: string | null;
    color: string | null;
    cut: string | null;
    shape: string | null;
    stoneName: string | null;
    stonePrice: number | null;
    saleMakingCharge: number | null;
    saleMakingChargeType: string | null;
    saleDiscountOnMaking: number | null;
    saleDiscountType: string | null;
    brand: string | null;
    hsnCode: string | null;
    remarks: string | null;
    showOnWebsite: boolean;
    updateDate: string | null;
}

export interface PurchaseReceiptDetail {
    id: number;
    receiptStatus: ReceiptStatus;
    receiptNo: string;
    vendorId: number;
    vendorName: string | null;
    shopId: number;
    shopName: string | null;
    supplierInvoiceNo: string;
    supplierInvoiceDate: string;
    receivedDate: string;
    invoicePieces: number | null;
    invoiceGrossWeight: number | null;
    invoiceNetWeight: number | null;
    invoiceDiamondCarat: number | null;
    invoiceTaxableAmount: number | null;
    invoiceTaxAmount: number | null;
    invoiceTotalAmount: number | null;
    calcPieces: number;
    calcGrossWeight: number;
    calcNetWeight: number;
    calcPureWeight: number;
    calcDiamondCarat: number;
    calcAmount: number;
    hasDifference: boolean;
    differenceReason: string | null;
    remarks: string | null;
    createDate: string;
    createdBy: string;
    currentPieces: number;
    /** OM3: set when this receipt moves a customer's old-metal purchase into stock (Stock → Old Metal → Move to stock). */
    oldMetal?: PurchaseReceiptOldMetal | null;
    lines: PurchaseReceiptDetailLine[];
}

export interface PurchaseReceiptOldMetal {
    purchaseId: number;
    purchaseNo: string;
    customerName: string | null;
    metalType: string;
    purity: string | null;
    grossWeight: number;
    fineWeight: number;
    totalCost: number;
    remainingGrossWeight: number;
    remainingFineWeight: number;
    status: string;
    /** Purchase value per gram of gross weight: the suggested purchase rate of each piece (editable). */
    suggestedRatePerGram: number;
}

/** OM3: the system vendor of "Move to stock" receipts; never offered in the vendor list. */
export const OLD_METAL_VENDOR_NAME = "Old metal (customer purchase)";

export interface PurchaseReceiptFilters {
    from?: string | null;
    to?: string | null;
    vendorId?: number | null;
    shopId?: number | null;
    invoiceNo?: string;
}

export const useCreatePurchaseReceipt = () => {
    const queryClient = useQueryClient();
    return useMutation<PurchaseReceiptSaveResult, unknown, CreatePurchaseReceiptRequest>({
        mutationFn: async (payload) => {
            const { data } = await api.post<PurchaseReceiptSaveResult>("/PurchaseReceipt", payload);
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["purchaseReceipts"] });
            // The new pieces are pending Sale Approval.
            queryClient.invalidateQueries({ queryKey: ["stockNotInAvailability"] });
            // New item names typed on this receipt appear in the item lists.
            queryClient.invalidateQueries({ queryKey: ["stock-items"] });
        },
    });
};

export const usePurchaseReceipts = (filters: PurchaseReceiptFilters) =>
    useQuery<PurchaseReceiptListItem[]>({
        queryKey: ["purchaseReceipts", filters],
        queryFn: async () => {
            const params: Record<string, string> = {};
            if (filters.from) params.from = filters.from;
            if (filters.to) params.to = filters.to;
            if (filters.vendorId) params.vendorId = String(filters.vendorId);
            if (filters.shopId) params.shopId = String(filters.shopId);
            if (filters.invoiceNo?.trim()) params.invoiceNo = filters.invoiceNo.trim();
            const { data } = await api.get<PurchaseReceiptListItem[]>("/PurchaseReceipt", { params });
            return data;
        },
    });

export const usePurchaseReceipt = (id: number | null) =>
    useQuery<PurchaseReceiptDetail>({
        queryKey: ["purchaseReceipt", id],
        queryFn: async () => {
            const { data } = await api.get<PurchaseReceiptDetail>(`/PurchaseReceipt/${id}`);
            return data;
        },
        enabled: !!id,
    });

export const usePurchaseReceiptInvoiceCheck = (vendorId: number | null, invoiceNo: string) =>
    useQuery<{ exists: boolean; receiptId: number | null; receiptNo: string | null; receiptStatus: ReceiptStatus | null }>({
        queryKey: ["purchaseReceiptInvoiceCheck", vendorId, invoiceNo.trim()],
        queryFn: async () => {
            const { data } = await api.get("/PurchaseReceipt/invoice-check", {
                params: { vendorId, invoiceNo: invoiceNo.trim() },
            });
            return data;
        },
        enabled: !!vendorId && invoiceNo.trim().length > 0,
        staleTime: 10_000,
    });

// ── Open receipt: received item by item; each item is saved with its tag at once (JRS docs §0.12) ─────────────

export interface OpenPurchaseReceiptRequest {
    clientRequestId: string;
    vendorId: number;
    shopId: number;
    supplierInvoiceNo: string;
    supplierInvoiceDate: string;
    /** yyyy-MM-dd of an older receipt entered late; omit for today. */
    receivedDate?: string;
    remarks?: string;
}

export interface PurchaseReceiptLineSaveResult {
    receiptId: number;
    receiptNo: string;
    /** The same Add click (line key) had already been saved. */
    alreadySaved: boolean;
    line: PurchaseReceiptDetailLine;
}

const useReceiptInvalidation = () => {
    const queryClient = useQueryClient();
    return (receiptId: number) => {
        queryClient.invalidateQueries({ queryKey: ["purchaseReceipt", receiptId] });
        queryClient.invalidateQueries({ queryKey: ["purchaseReceipts"] });
        // OM3: a "Move to stock" receipt changes its old-metal purchase (pieces, and the weight left when finished).
        queryClient.invalidateQueries({ queryKey: ["old-metal"] });
    };
};

export const useOpenPurchaseReceipt = () => {
    const queryClient = useQueryClient();
    return useMutation<PurchaseReceiptDetail, unknown, OpenPurchaseReceiptRequest>({
        mutationFn: async (payload) => (await api.post<PurchaseReceiptDetail>("/PurchaseReceipt/open", payload)).data,
        onSuccess: (detail) => {
            queryClient.setQueryData(["purchaseReceipt", detail.id], detail);
            queryClient.invalidateQueries({ queryKey: ["purchaseReceipts"] });
        },
    });
};

export const useUpdatePurchaseReceiptHeader = () => {
    const invalidate = useReceiptInvalidation();
    return useMutation<PurchaseReceiptDetail, unknown, { receiptId: number; supplierInvoiceNo: string; supplierInvoiceDate: string; remarks?: string }>({
        mutationFn: async ({ receiptId, ...body }) => (await api.put<PurchaseReceiptDetail>(`/PurchaseReceipt/${receiptId}/header`, body)).data,
        onSuccess: (d) => invalidate(d.id),
    });
};

export const useAddPurchaseReceiptLine = () => {
    const queryClient = useQueryClient();
    const invalidate = useReceiptInvalidation();
    return useMutation<PurchaseReceiptLineSaveResult, unknown, { receiptId: number; lineKey: string; line: PurchaseReceiptLineRequest }>({
        mutationFn: async ({ receiptId, lineKey, line }) =>
            (await api.post<PurchaseReceiptLineSaveResult>(`/PurchaseReceipt/${receiptId}/lines`, { ...line, lineKey })).data,
        onSuccess: (r) => {
            invalidate(r.receiptId);
            queryClient.invalidateQueries({ queryKey: ["stock-items"] });
        },
    });
};

export const useUpdatePurchaseReceiptLine = () => {
    const invalidate = useReceiptInvalidation();
    return useMutation<PurchaseReceiptLineSaveResult, unknown, { receiptId: number; stockEntryId: string; line: PurchaseReceiptLineRequest }>({
        mutationFn: async ({ receiptId, stockEntryId, line }) =>
            (await api.put<PurchaseReceiptLineSaveResult>(`/PurchaseReceipt/${receiptId}/lines/${stockEntryId}`, line)).data,
        onSuccess: (r) => invalidate(r.receiptId),
    });
};

export const useDeletePurchaseReceiptLine = () => {
    const invalidate = useReceiptInvalidation();
    return useMutation<unknown, unknown, { receiptId: number; stockEntryId: string }>({
        mutationFn: async ({ receiptId, stockEntryId }) => (await api.delete(`/PurchaseReceipt/${receiptId}/lines/${stockEntryId}`)).data,
        onSuccess: (_d, v) => invalidate(v.receiptId),
    });
};

export const useCompletePurchaseReceipt = () => {
    const queryClient = useQueryClient();
    const invalidate = useReceiptInvalidation();
    return useMutation<PurchaseReceiptSaveResult, unknown, { receiptId: number; invoiceTaxAmount?: number | null; differenceReason?: string; remarks?: string }>({
        mutationFn: async ({ receiptId, ...body }) =>
            (await api.post<PurchaseReceiptSaveResult>(`/PurchaseReceipt/${receiptId}/complete`, body)).data,
        onSuccess: (r) => {
            invalidate(r.id);
            // The items are now Available for sale.
            queryClient.invalidateQueries({ queryKey: ["stockNotInAvailability"] });
        },
    });
};

export const useDiscardPurchaseReceipt = () => {
    const invalidate = useReceiptInvalidation();
    return useMutation<unknown, unknown, number>({
        mutationFn: async (receiptId) => (await api.delete(`/PurchaseReceipt/${receiptId}`)).data,
        onSuccess: (_d, id) => invalidate(id),
    });
};

/** Tag printing moved to the shared helper (one print job, exact label size); re-exported for the receipt pages. */
export { printTags, openTagPrintWindow, printTagsInWindow } from "@/lib/stock/tagPrint";
