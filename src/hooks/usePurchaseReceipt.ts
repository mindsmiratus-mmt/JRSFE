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
}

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
}

export interface PurchaseReceiptDetail {
    id: number;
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
    lines: PurchaseReceiptDetailLine[];
}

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
    useQuery<{ exists: boolean; receiptId: number | null; receiptNo: string | null }>({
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

/** Tag printing moved to the shared helper (one print job, exact label size); re-exported for the receipt pages. */
export { printTags } from "@/lib/stock/tagPrint";
