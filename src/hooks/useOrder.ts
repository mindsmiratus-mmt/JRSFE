import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/axios";

const API_BASE = "/Order";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface OrderListRequest {
  userId?: number;
  shopId?: number;
  page?: number;
  pageSize?: number;
}

export interface Payment {
  method: number;
  amount: number;
  machineOrBank?: string;
  reference?: string;
  note?: string;
}

export interface ExchangeItem {
  amount: number;
  note?: string;
}

export interface PaymentDetail {
  payments: Payment[];
  exchangeItems?: ExchangeItem[];
  adjustAmount?: number;
  /** Required by the server when the unpaid part (adjustAmount > 0) is more than the ₹1 round-off. */
  writeOffReason?: string;
}

export interface FinalizePaymentPayload {
  walletRedeemAmount: number;
  paymentDetail: PaymentDetail;
}

export interface CheckoutAdvancePayload {
  cartId: string;
  customerId: number;
  deliveryDate: string;
  advanceAmount: number;
  paymentDetails: PaymentDetail;
  note?: string;
}

export interface CompleteAdvancePayload {
  walletRedeemAmount: number;
  paymentDetail: PaymentDetail;
}

export interface AdvanceOrderEditItem {
  goldMakingCharge?: number;
  goldMakingChargeType?: string;
  goldDiscount?: number;
  goldDiscountType?: string;
  diamondMakingCharge?: number;
  diamondMakingChargeType?: string;
  diamondDiscount?: number;
  diamondDiscountType?: string;
  stoneDiscount?: number;
  stoneDiscountType?: string;
  grossWeight?: number;
  netWeight?: number;
  diamondWeight?: number;
  diamondCarat?: number;
  stoneWeight?: number;
}

export interface EditAdvancePayload {
  orderId: number;
  edits: Record<string, AdvanceOrderEditItem>;
}

// ─── Hooks ────────────────────────────────────────────────────────────────────

export const useOrder = (id: number | null) => {
  return useQuery({
    queryKey: ["order", id],
    queryFn: async () => {
      if (!id) return null;
      const { data } = await api.get(`${API_BASE}/${id}`);
      return data;
    },
    enabled: !!id,
  });
};

export const useOrderList = (body: OrderListRequest) => {
  return useQuery({
    queryKey: ["orderList", body],
    queryFn: async () => {
      const { data } = await api.post(`${API_BASE}/list`, body);
      return data;
    },
  });
};

export const useReprintInvoice = () => {
  return useMutation({
    mutationFn: async (id: number) => {
      const { data } = await api.get(`${API_BASE}/${id}/reprint-invoice`);
      return data;
    },
  });
};

export const useFinalizePayment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: number;
      payload: FinalizePaymentPayload;
    }) => {
      const { data } = await api.post(
        `${API_BASE}/${id}/finalize-payment`,
        payload
      );
      return data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["order", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["orderList"] });
    },
  });
};

export const useCancelOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      const { data } = await api.post(`${API_BASE}/${id}/cancel`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["orderList"] });
    },
  });
};

export const usePaymentWebhook = () => {
  return useMutation({
    mutationFn: async (payload: string) => {
      const { data } = await api.post(`${API_BASE}/webhook/payment`, payload, {
        headers: { "Content-Type": "application/json" },
      });
      return data;
    },
  });
};

export const useCheckoutAdvance = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: CheckoutAdvancePayload) => {
      const { data } = await api.post(`${API_BASE}/checkout-advance`, payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["orderList"] });
    },
  });
};

export const useCompleteAdvance = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: number;
      payload: CompleteAdvancePayload;
    }) => {
      const { data } = await api.post(
        `${API_BASE}/${id}/complete-advance`,
        payload
      );
      return data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["order", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["orderList"] });
    },
  });
};

/** Shop 7 advance order: confirm the order (preparation starts) — status → Confirmed. No invoice, no payment. */
export const useConfirmAdvanceOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      const { data } = await api.post(`${API_BASE}/${id}/confirm-order`);
      return data;
    },
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ["order", id] });
      queryClient.invalidateQueries({ queryKey: ["orderList"] });
    },
  });
};

/** Shop 7 confirmed advance order, reviewed: generate the final invoice from the advance already paid (no new payment). */
export const useGenerateAdvanceInvoice = () => {
  const queryClient = useQueryClient();

  return useMutation({
    // payload (the Pay Balance form) only when the final amount exceeds the advance paid.
    mutationFn: async ({ id, payload }: { id: number; payload?: CompleteAdvancePayload }) => {
      const { data } = await api.post<{ invoiceId: number }>(`${API_BASE}/${id}/generate-invoice`, payload);
      return data;
    },
    onSuccess: async (_data, { id }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["order", id] }),
        queryClient.invalidateQueries({ queryKey: ["orderList"] }),
        queryClient.invalidateQueries({ queryKey: ["wallet"] }),
      ]);
    },
  });
};

/** One line of GET Order/{id}/dispatch-check: where the piece is now and whether its stock can be claimed. */
export interface DispatchLineStatus {
  itemId: number;
  tagNumber: string;
  itemName: string;
  quantity: number;
  isBulkItem: boolean;
  shopId?: number | null;
  shopName?: string | null;
  /** Availability status; null = no sale-ready stock row (Sale Approval pending, or made to order). */
  status?: string | null;
  availableQuantity: number;
  canDispatch: boolean;
  reason?: string | null;
}

export interface DispatchCheck {
  orderId: number;
  orderNo: string;
  status: string;
  /** Website order: stock was not deducted at order placement and is claimed at dispatch. */
  stockDeferredToDispatch: boolean;
  dispatched: boolean;
  invoiceId?: number | null;
  challanNumber: string;
  canDispatch: boolean;
  lines: DispatchLineStatus[];
}

/** Website (Shop 7) order awaiting dispatch: the live stock state of each line. Read-only; nothing is claimed. */
export const useDispatchCheck = (id: number | null, enabled: boolean) => {
  return useQuery({
    queryKey: ["dispatchCheck", id],
    queryFn: async () => {
      const { data } = await api.get<DispatchCheck>(`${API_BASE}/${id}/dispatch-check`);
      return data;
    },
    enabled: !!id && enabled,
    // Stock can change at the counter while the order is open; re-check whenever staff return to the page.
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
};

export const useEditAdvanceOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: number;
      payload: EditAdvancePayload;
    }) => {
      const { data } = await api.post(
        `${API_BASE}/${id}/edit-advance`,
        payload
      );
      return data;
    },
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["order", variables.id] }),
        queryClient.invalidateQueries({ queryKey: ["orderList"] }),
      ]);
    },
  });
};

export const useAdvanceReceiptPdf = () => {
  return useMutation({
    mutationFn: async (id: number) => {
      const response = await api.get(`${API_BASE}/${id}/advance-receipt-pdf`, {
        responseType: "blob",
      });
      return response.data;
    },
  });
};