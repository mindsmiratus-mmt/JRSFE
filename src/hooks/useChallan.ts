// Stock → Challans: challans IN / OUT and the common register (JRS docs/Challan/P1_PLAN.md, P1a).
// API: JRS ChallanController (api/Challan). Numbers, dates, users and the shop are set by the server.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/axios";

/** Same module as the stock transfer pages (owner decision 5: no new role setup). */
export const CHALLAN_MODULE = "Stock Transfer";

export type ChallanDirection = "OUT" | "IN";

export interface ChallanPurpose {
    code: string;
    name: string;
    direction: ChallanDirection;
    lineKind: "StoreItem" | "CustomerGoods";
    partyType: "Customer" | "Vendor" | "Staff" | "Other";
    partyLabel: string;
    defaultReturnDays: number | null;
    adminDispatchOnly: boolean;
    reasonRequired: boolean;
    placeRequired: boolean;
    staffCreatable: boolean;
    /** false: goods are given away permanently at dispatch (gift, owner use, sample / donation). */
    returnable: boolean;
}

export interface ChallanItemLookup {
    itemId: number;
    stockEntryId: string;
    tagNumber: string;
    itemName: string;
    metal: string;
    purity: string;
    category: string;
    isBulk: boolean;
    shopId: number;
    grossWeight: number;
    netWeight: number;
    status: string | null;
    availableQuantity: number;
    availableWeight: number | null;
    canIssue: boolean;
    reason: string | null;
    openOutMovementId: number | null;
    openOutMovementNo: string | null;
    openOutLineId: number | null;
}

export interface ChallanOutLineRequest {
    itemId: number;
    quantity: number;
    grossWeight?: number | null;
}

export interface CreateChallanOutRequest {
    clientRequestId: string;
    purpose: string;
    shopId?: number | null;
    customerId?: number | null;
    vendorId?: number | null;
    partyUserName?: string | null;
    partyName?: string | null;
    partyPhone?: string | null;
    partyPlace?: string | null;
    porterId?: number | null;
    /** yyyy-MM-dd; null = today. An earlier day needs Admin / Store Manager / Manager (at most 3 months). */
    challanDate?: string | null;
    expectedReturnDate?: string | null;
    reason?: string | null;
    remarks?: string | null;
    lines: ChallanOutLineRequest[];
}

export interface CustomerGoodsLineRequest {
    description: string;
    metalType?: string | null;
    purity?: string | null;
    quantity: number;
    grossWeight: number;
    stoneWeight: number;
    conditionNotes?: string | null;
}

export interface CreateCustomerInRequest {
    clientRequestId: string;
    purpose: string;
    shopId?: number | null;
    customerId: number;
    expectedReturnDate?: string | null;
    remarks?: string | null;
    lines: CustomerGoodsLineRequest[];
}

export interface ChallanReturnLineRequest {
    outLineId: number;
    quantity: number;
    grossWeight?: number | null;
    condition?: "Good" | "Damaged";
    conditionNotes?: string | null;
    weightReason?: string | null;
}

export interface ChallanReturnRequest {
    clientRequestId: string;
    remarks?: string | null;
    lines: ChallanReturnLineRequest[];
}

export interface ReturnToCustomerRequest {
    clientRequestId: string;
    lineIds: number[];
    collectedBy?: string | null;
    collectedPhone?: string | null;
    remarks?: string | null;
}

export interface ChallanSaveResult {
    id: number;
    movementNo: string;
    status: string;
}

export interface ChallanRegisterFilters {
    page?: number;
    pageSize?: number;
    direction?: string | null;
    group?: string | null;
    purpose?: string | null;
    shopId?: number | null;
    fromDate?: string | null;
    toDate?: string | null;
    search?: string | null;
}

export interface ChallanRegisterRow {
    kind: "Challan" | "Transfer";
    id: number;
    number: string;
    transferNumber: string | null;
    date: string;
    direction: "OUT" | "IN" | "TRANSFER";
    purpose: string;
    purposeName: string;
    status: string;
    shopId: number;
    shopName: string | null;
    otherShopId: number | null;
    otherShopName: string | null;
    partyName: string | null;
    partyPhone: string | null;
    createdBy: string | null;
    expectedReturnDate: string | null;
    lineCount: number;
    quantity: number;
    grossWeight: number;
    outstandingQuantity: number;
    onHoldCount: number;
    isOverdue: boolean;
    linkedMovementId: number | null;
    linkedNumber: string | null;
}

export interface ChallanRegisterResult {
    data: ChallanRegisterRow[];
    totalCount: number;
    page: number;
    pageSize: number;
}

export interface ChallanDetailLine {
    id: number;
    lineKind: "StoreItem" | "CustomerGoods";
    linkedLineId: number | null;
    itemId: number | null;
    tagNumber: string | null;
    isBulk: boolean;
    itemName: string | null;
    metalType: string | null;
    purity: string | null;
    categoryName: string | null;
    description: string | null;
    quantity: number;
    grossWeight: number;
    netWeight: number;
    stoneWeight: number;
    condition: string | null;
    conditionNotes: string | null;
    returnedQuantity: number;
    returnedWeight: number;
    outstandingQuantity: number;
    outstandingWeight: number;
    lineState: string;
    currentStatus: string | null;
    canReverse: boolean;
    canRelease: boolean;
}

export interface ChallanLinkRef {
    id: number;
    movementNo: string;
    direction: ChallanDirection;
    purpose: string;
    status: string;
    date: string;
    createdBy: string | null;
}

export interface ChallanTimelineEntry {
    occurredAt: string;
    title: string;
    note: string | null;
    recordedBy: string | null;
    origin: "Challan" | "Item";
    tagNumber: string | null;
    itemId: number | null;
}

export interface ChallanDetail {
    id: number;
    movementNo: string;
    direction: ChallanDirection;
    purpose: string;
    purposeName: string;
    documentTitle: string;
    partyLabel: string;
    /** false: a non-returnable OUT (gift, owner use, sample): no return date, closed at dispatch. */
    returnable: boolean;
    status: string;
    shopId: number;
    shopName: string | null;
    /** Print header (as on invoices). */
    shopDisplayName: string | null;
    shopAddress: string | null;
    shopPhone: string | null;
    shopGstNo: string | null;
    partyType: string;
    customerId: number | null;
    vendorId: number | null;
    partyUserName: string | null;
    partyName: string;
    partyPhone: string | null;
    partyPlace: string | null;
    porterId: number | null;
    porterName: string | null;
    expectedReturnDate: string | null;
    isOverdue: boolean;
    reason: string | null;
    remarks: string | null;
    createDate: string;
    /** The challan (document) date; earlier than createDate for a back-dated challan. */
    challanDate: string;
    createdBy: string;
    dispatchedBy: string | null;
    dispatchedAt: string | null;
    closedAt: string | null;
    cancelledBy: string | null;
    cancelledAt: string | null;
    cancelReason: string | null;
    linkedMovementId: number | null;
    linked: ChallanLinkRef[];
    lines: ChallanDetailLine[];
    timeline: ChallanTimelineEntry[];
    canDispatch: boolean;
    dispatchNote: string | null;
    canCancel: boolean;
    canReceiveBack: boolean;
    canExtend: boolean;
    canReturnToCustomer: boolean;
}

/** The server's { message } (400/403/404), or a fallback. */
export const challanError = (error: unknown, fallback = "Something went wrong. Nothing was changed."): string => {
    const data = (error as { response?: { data?: unknown } })?.response?.data as { message?: string } | string | undefined;
    if (typeof data === "string" && data.trim()) return data;
    if (data && typeof data === "object" && typeof data.message === "string" && data.message.trim()) return data.message;
    return fallback;
};

export const newRequestId = (): string =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
            (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));

export const challanKeys = {
    all: ["challans"] as const,
    purposes: () => ["challans", "purposes"] as const,
    register: (f: ChallanRegisterFilters) => ["challans", "register", f] as const,
    detail: (id: number) => ["challans", "detail", id] as const,
};

export const STATUS_LABEL: Record<string, string> = {
    PendingDispatch: "Pending dispatch",
    Out: "Out",
    PartlyReturned: "Partly returned",
    Returned: "Returned",
    Received: "Received",
    Completed: "Completed",
    Issued: "Permanently issued",
    Cancelled: "Cancelled",
    PendingApproval: "Pending approval",
    InTransit: "In transit",
    PartlyReceived: "Partly received",
    Rejected: "Rejected",
};

export const STATUS_CLASS: Record<string, string> = {
    PendingDispatch: "bg-amber-50 text-amber-800 border-amber-200",
    PendingApproval: "bg-amber-50 text-amber-800 border-amber-200",
    Out: "bg-violet-50 text-violet-700 border-violet-200",
    InTransit: "bg-blue-50 text-blue-700 border-blue-200",
    PartlyReturned: "bg-orange-50 text-orange-700 border-orange-200",
    PartlyReceived: "bg-orange-50 text-orange-700 border-orange-200",
    Received: "bg-sky-50 text-sky-700 border-sky-200",
    Returned: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Issued: "bg-gray-100 text-gray-700 border-gray-200",
    Cancelled: "bg-gray-100 text-gray-600 border-gray-200",
    Rejected: "bg-gray-100 text-gray-600 border-gray-200",
};

export const LINE_STATE_LABEL: Record<string, string> = {
    Reserved: "Reserved",
    Out: "Out",
    PartlyReturned: "Partly back",
    Returned: "Back",
    Issued: "Given (permanent)",
    Reversed: "Issue reversed",
    Cancelled: "Cancelled",
    Received: "Received",
    OnHold: "On hold (damaged)",
    Released: "Released for sale",
    ReturnedToCustomer: "Returned to customer",
    Delivered: "Delivered",
};

export const useChallanPurposes = () =>
    useQuery<ChallanPurpose[]>({
        queryKey: challanKeys.purposes(),
        queryFn: async () => (await api.get<ChallanPurpose[]>("/Challan/purposes")).data,
        staleTime: 60 * 60 * 1000,
    });

export const useChallanRegister = (filters: ChallanRegisterFilters) =>
    useQuery<ChallanRegisterResult>({
        queryKey: challanKeys.register(filters),
        queryFn: async () => (await api.post<ChallanRegisterResult>("/Challan/register", filters)).data,
        placeholderData: keepPreviousData,
    });

export const useChallan = (id: number | null) =>
    useQuery<ChallanDetail>({
        queryKey: challanKeys.detail(id ?? 0),
        queryFn: async () => (await api.get<ChallanDetail>(`/Challan/${id}`)).data,
        enabled: !!id,
    });

export const lookupChallanItem = async (tag: string, shopId?: number | null): Promise<ChallanItemLookup> =>
    (await api.get<ChallanItemLookup>("/Challan/lookup-item", { params: { tag, shopId: shopId ?? undefined } })).data;

/** Every change refreshes the register, the challan and the stock screens (availability moved). */
const useChallanMutation = <TVars,>(fn: (vars: TVars) => Promise<ChallanSaveResult>) => {
    const queryClient = useQueryClient();
    return useMutation<ChallanSaveResult, unknown, TVars>({
        mutationFn: fn,
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: challanKeys.all }),
                queryClient.invalidateQueries({ queryKey: ["stock-entries"] }),
            ]);
        },
    });
};

export const useCreateChallanOut = () =>
    useChallanMutation(async (req: CreateChallanOutRequest) => (await api.post<ChallanSaveResult>("/Challan/out", req)).data);

export const useCreateCustomerIn = () =>
    useChallanMutation(async (req: CreateCustomerInRequest) => (await api.post<ChallanSaveResult>("/Challan/in", req)).data);

export const useDispatchChallan = () =>
    useChallanMutation(async (id: number) => (await api.post<ChallanSaveResult>(`/Challan/${id}/dispatch`)).data);

export const useCancelChallan = () =>
    useChallanMutation(async ({ id, reason }: { id: number; reason: string }) =>
        (await api.post<ChallanSaveResult>(`/Challan/${id}/cancel`, { reason })).data);

export const useReceiveBack = () =>
    useChallanMutation(async ({ id, request }: { id: number; request: ChallanReturnRequest }) =>
        (await api.post<ChallanSaveResult>(`/Challan/${id}/return`, request)).data);

export const useExtendChallan = () =>
    useChallanMutation(async ({ id, expectedReturnDate, reason }: { id: number; expectedReturnDate: string; reason: string }) =>
        (await api.post<ChallanSaveResult>(`/Challan/${id}/extend`, { expectedReturnDate, reason })).data);

export const useReverseIssue = () =>
    useChallanMutation(async ({ id, lineId, reason }: { id: number; lineId: number; reason: string }) =>
        (await api.post<ChallanSaveResult>(`/Challan/${id}/lines/${lineId}/reverse-issue`, { reason })).data);

export const useReleaseChallanLine = () =>
    useChallanMutation(async ({ id, lineId }: { id: number; lineId: number }) =>
        (await api.post<ChallanSaveResult>(`/Challan/${id}/lines/${lineId}/release`)).data);

export const useReturnToCustomer = () =>
    useChallanMutation(async ({ id, request }: { id: number; request: ReturnToCustomerRequest }) =>
        (await api.post<ChallanSaveResult>(`/Challan/${id}/return-to-customer`, request)).data);

/** Opens the browser print page of a challan in a new tab (no PDF is built on the server). Returns false when pop-ups are blocked. */
export const openChallanPrint = (id: number) => !!window.open(`/print/challan/${id}`, "_blank");
