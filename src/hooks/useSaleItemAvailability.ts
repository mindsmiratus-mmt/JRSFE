// hooks/useSaleItemAvailability.ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/axios';
import { useAuth } from '@/contexts/AuthContext'; // Adjust path if needed

// ========================
// Types
// ========================
export interface SaleItemAvailability {
  id: string;
  itemId: number;
  tagNumber: string;
  metal: string;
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
  netWeight: number;
  pureWeight: number;
  totalWeight?: number;
  remainingWeight?: number;
  remarks: string;
  stockEntryType: string;
  purchaseMakingCharge: number;
  purchaseMakingChargeType: string;
  pricingModel: string;
  salePrice: number;
  hsnCode: string;
  isBulkItem: boolean;
  purchaseGoldRate: number;
  purchaseDiamondRate: number;
  purchaseStonePrice: number;
  brand: string;
  shopId: number;
  vendorId: number;
  status?: string;
  createDate: string;
  createdBy: string;
  updateDate?: string;
  updatedBy?: string;
}

/** Permission module of Sale Approval: one name for the sidebar and the page. */
export const SALE_APPROVAL_MODULE = 'Sale Item Availability';

/** One pending stock row (GET SaleItemAvailability/stock/not-in-availability). `id` is the stock-entry id. */
export interface PendingSaleApprovalItem {
  id: string;
  itemId: number;
  tagNumber: string;
  huid?: string | null;
  itemName: string;
  category: string;
  brand?: string | null;
  metal: string;
  caratOrKT: string;
  purityPercent?: string | null;
  quantity: number;
  isBulkItem: boolean;
  grossWeight: number;
  stoneWeight: number;
  diamondWeight: number;
  diamondCarat: number;
  netWeight: number;
  pureWeight: number;
  /** ManualEntry, ExcelImport, PurchaseIn, … */
  modeOfStock: string;
  showOnWebsite: boolean;
  shopId: number;
  shopName?: string | null;
  vendorId?: number | null;
  vendorName?: string | null;
  purchaseReceiptId?: number | null;
  receiptNo?: string | null;
  createDate: string;
  createdBy: string;
}

export interface SaleApprovalResult {
  approved: { itemId: number; tagNumber: string; quantity: number; isBulkItem: boolean; stockEntryIds: string[] }[];
  skipped: { id: string; itemId: number; tagNumber: string; reason: string }[];
}

export interface ApproveSaleItemData {
  createDate?: string;
  createdBy?: string;
  updateDate?: string;
  updatedBy?: string;
  id: string;
  itemId: number;
  tagNumber: string;
  quantity: number;
  status: string;
}

export interface UpdateSaleItemData {
  createDate?: string;
  createdBy?: string;
  updateDate?: string;
  updatedBy?: string;
  id: string;
  itemId: number;
  tagNumber: string;
  quantity: number;
  status: string;
}

// ========================
// Hooks
// ========================

// 1. Get Stock Items Not In Availability
export const useStockNotInAvailability = (overrideShopId?: number | string | null) => {
  const { selectedShop } = useAuth();
  const shopId = overrideShopId !== undefined
    ? (overrideShopId ? String(overrideShopId) : undefined)
    : (selectedShop?.id ? String(selectedShop.id) : undefined);

  return useQuery<PendingSaleApprovalItem[]>({
    queryKey: ['stockNotInAvailability', shopId],
    queryFn: async () => {
      // The server returns every pending row of every shop (shopId is not applied there); callers filter.
      const { data } = await api.get<PendingSaleApprovalItem[]>(
        '/SaleItemAvailability/stock/not-in-availability',
        {
          params: { shopId },
        }
      );
      return data;
    },
  });
};

// 2. Get Sale Items by Status
// Automatically fetches using the selectedShop ID or passed overrideShopId
export const useSaleItemsByStatus = (status: string, overrideShopId?: number | string | null) => {
  const { selectedShop } = useAuth();
  const shopId = overrideShopId !== undefined
    ? (overrideShopId ? String(overrideShopId) : undefined)
    : (selectedShop?.id ? String(selectedShop.id) : undefined);

  return useQuery<SaleItemAvailability[]>({
    queryKey: ['saleItems', status, shopId],
    queryFn: async () => {
      const { data } = await api.get<SaleItemAvailability[]>(
        `/SaleItemAvailability/status/${status}`,
        {
          params: { shopId }, // Passed as query parameter ?shopId=...
        }
      );
      return data;
    },
    enabled: !!status, 
  });
};

// 3. Approve pending stock rows (POST). Only the stock-entry ids are sent; the server reads quantity, tag and
// weight from the stock rows, approves each item once and reports what it skipped.
export const useApproveSaleItems = () => {
  const queryClient = useQueryClient();

  return useMutation<SaleApprovalResult, Error, string[]>({
    mutationFn: async (stockEntryIds) => {
      const { data } = await api.post<SaleApprovalResult>(
        '/SaleItemAvailability/approve',
        stockEntryIds.map((id) => ({ id }))
      );
      return data;
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['stockNotInAvailability'] });
      queryClient.invalidateQueries({ queryKey: ['saleItems'] });
      queryClient.invalidateQueries({ queryKey: ['purchaseReceipt'] });
      queryClient.invalidateQueries({ queryKey: ['purchaseReceipts'] });
    },
  });
};

// 4. Update Single Sale Item (PUT)
export const useUpdateSaleItem = () => {
  const queryClient = useQueryClient();

  return useMutation<
    SaleItemAvailability,
    Error,
    { id: string; data: UpdateSaleItemData }
  >({
    mutationFn: async ({ id, data }) => {
      const { data: response } = await api.put<SaleItemAvailability>(
        `/SaleItemAvailability/${id}`,
        data
      );
      return response;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['stockNotInAvailability'] });
      queryClient.invalidateQueries({ queryKey: ['saleItems'] });
      queryClient.invalidateQueries({ queryKey: ['saleItem', data.id] });
    },
  });
};