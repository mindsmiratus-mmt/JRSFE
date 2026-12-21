// Stock → Challans: one register for Challan OUT, Challan IN and (read-only) stock transfers (JRS docs/Challan/P1_PLAN.md §2).
// Transfers open their existing transfer page; nothing about transfers is changed here.
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { ArrowDownToLine, ArrowUpFromLine, ClipboardCheck, Eye, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/DatePicker";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { PageHeader } from "@/components/ui/PageHeader";
import { CommonTable, type Column } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { useShops } from "@/hooks/useShop";
import { useAuth } from "@/contexts/AuthContext";
import { getModulePermissions } from "@/utils/permission";
import {
    CHALLAN_MODULE, STATUS_CLASS, STATUS_LABEL, challanError, openChallanPrint, useChallanPurposes, useChallanRegister,
    type ChallanRegisterFilters, type ChallanRegisterRow,
} from "@/hooks/useChallan";

const day = (s: string | null) => (s ? format(new Date(s), "dd MMM yyyy") : "");

const GROUPS = [
    { value: "all", label: "All" },
    { value: "open", label: "Open" },
    { value: "pending", label: "Pending dispatch / approval" },
    { value: "partly", label: "Partly returned" },
    { value: "overdue", label: "Overdue" },
    { value: "closed", label: "Closed" },
    { value: "cancelled", label: "Cancelled / rejected" },
];

const DIRECTIONS = [
    { value: "all", label: "All" },
    { value: "OUT", label: "Challan OUT" },
    { value: "IN", label: "Challan IN" },
    { value: "TRANSFER", label: "Stock transfers" },
];

/** Table row: `id` is unique across challans and transfers (they can share a number id); `docId` is the document id. */
type Row = Omit<ChallanRegisterRow, "id"> & { id: string; docId: number };

export const ChallanRegister = () => {
    const navigate = useNavigate();
    const { permissions, user } = useAuth();
    const canCreate = getModulePermissions(permissions, user, CHALLAN_MODULE).hasCreate;
    const { data: purposes = [] } = useChallanPurposes();
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];

    const [draft, setDraft] = useState<ChallanRegisterFilters>({ group: "open", direction: "all" });
    const [filters, setFilters] = useState<ChallanRegisterFilters>({ group: "open", direction: "all", page: 1, pageSize: 25 });
    const { data, isLoading, isError, error } = useChallanRegister(filters);
    // A challan and a transfer can share an id: the table needs a unique key per row.
    const rows: Row[] = useMemo(() => (data?.data ?? []).map((r) => ({ ...r, id: `${r.kind}-${r.id}`, docId: r.id })), [data]);
    const apply = (next: ChallanRegisterFilters) => setFilters({ ...next, page: 1, pageSize: filters.pageSize ?? 25 });

    const open = (r: Row) => (r.kind === "Transfer" ? navigate(`/admin/stock-transfer/view/${r.docId}`) : navigate(`/admin/challan/${r.docId}`));

    const columns: Column<Row>[] = [
        {
            key: "number", label: "Number",
            render: (r) => (
                <button className="text-left font-medium text-blue-700 hover:underline" onClick={() => open(r)}>
                    {r.number}
                    {r.kind === "Transfer" && r.transferNumber && <div className="text-xs text-gray-500">{r.transferNumber}</div>}
                    {r.linkedNumber && <div className="text-xs text-gray-500">against {r.linkedNumber}</div>}
                </button>
            ),
        },
        { key: "date", label: "Date", render: (r) => day(r.date) },
        {
            key: "direction", label: "Type",
            // A stock transfer always says so (also with a shop filter, where it is OUT for the source and IN for the destination).
            render: (r) => r.kind === "Transfer"
                ? (
                    <span className="text-xs border rounded px-1.5 py-0.5 bg-blue-50 text-blue-700 border-blue-200 whitespace-nowrap">
                        Stock transfer{r.direction === "OUT" ? " · out" : r.direction === "IN" ? " · in" : ""}
                    </span>
                )
                : (
                    <span className={r.direction === "IN" ? "text-sky-700" : "text-violet-700"}>
                        Challan {r.direction}
                    </span>
                ),
        },
        { key: "purposeName", label: "Purpose" },
        {
            key: "partyName", label: "From / To",
            render: (r) => r.kind === "Transfer"
                ? <span>{r.shopName} → {r.otherShopName}</span>
                : <span>{r.partyName}{r.partyPhone && <div className="text-xs text-gray-500">{r.partyPhone}</div>}<div className="text-xs text-gray-500">{r.shopName}</div></span>,
        },
        {
            key: "quantity", label: "Items / pcs / g",
            render: (r) => (
                <span className="whitespace-nowrap">
                    {r.lineCount} / {r.quantity} / {r.grossWeight.toFixed(3)}
                    {r.outstandingQuantity > 0 && r.kind === "Challan" && <div className="text-xs text-orange-700">{r.outstandingQuantity} pcs outstanding</div>}
                    {r.onHoldCount > 0 && <div className="text-xs text-red-700">{r.onHoldCount} on hold</div>}
                </span>
            ),
        },
        {
            key: "status", label: "Status",
            render: (r) => (
                <span className="space-x-1">
                    <span className={`text-xs border rounded px-1.5 py-0.5 ${STATUS_CLASS[r.status] ?? "bg-gray-50 text-gray-600 border-gray-200"}`}>
                        {STATUS_LABEL[r.status] ?? r.status}
                    </span>
                    {r.isOverdue && <span className="text-xs border rounded px-1.5 py-0.5 bg-red-50 text-red-700 border-red-200">Overdue</span>}
                </span>
            ),
        },
        { key: "expectedReturnDate", label: "Return by", render: (r) => day(r.expectedReturnDate) },
        { key: "createdBy", label: "By" },
    ];

    const total = data?.totalCount ?? 0;
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 25;

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader
                title="Challans"
                icon={<ClipboardCheck className="h-6 w-6" />}
                fullWidth
                rightActions={canCreate ? (
                    <div className="flex gap-2">
                        <Button onClick={() => navigate("/admin/challan/out/new")}>
                            <ArrowUpFromLine className="h-4 w-4 mr-2" /> New Challan OUT
                        </Button>
                        <Button variant="outline" onClick={() => navigate("/admin/challan/in/new")}>
                            <ArrowDownToLine className="h-4 w-4 mr-2" /> Customer goods IN
                        </Button>
                    </div>
                ) : undefined}
            />
            <div className="p-4 md:p-6 space-y-4">
                <div className="bg-white border rounded-md p-4 grid grid-cols-1 md:grid-cols-8 gap-3 items-end">
                    <div className="space-y-1 md:col-span-2"><Label className="text-xs">Search: number, party, phone or exact tag</Label>
                        <Input value={draft.search ?? ""} onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))}
                            onKeyDown={(e) => e.key === "Enter" && apply(draft)} placeholder="CO-2627-00012, Anita, 98…, tag" /></div>
                    <div className="space-y-1"><Label className="text-xs">Show</Label>
                        <SearchableSelect value={draft.group ?? "all"} onChange={(v) => setDraft((d) => ({ ...d, group: v ? String(v) : "all" }))} options={GROUPS} /></div>
                    <div className="space-y-1"><Label className="text-xs">Type</Label>
                        <SearchableSelect value={draft.direction ?? "all"} onChange={(v) => setDraft((d) => ({ ...d, direction: v ? String(v) : "all" }))} options={DIRECTIONS} /></div>
                    <div className="space-y-1"><Label className="text-xs">Purpose</Label>
                        <SearchableSelect value={draft.purpose ?? undefined} placeholder="All purposes"
                            onChange={(v) => setDraft((d) => ({ ...d, purpose: v ? String(v) : null }))}
                            options={purposes.map((p) => ({ value: p.code, label: p.name }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">Shop</Label>
                        <SearchableSelect value={draft.shopId ?? undefined} placeholder="My shops"
                            onChange={(v) => setDraft((d) => ({ ...d, shopId: v ? Number(v) : null }))}
                            options={shops.map((s) => ({ value: s.id, label: s.name }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">From</Label>
                        <DateInput value={draft.fromDate ?? null} onValueChange={(v) => setDraft((d) => ({ ...d, fromDate: v }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">To</Label>
                        <DateInput value={draft.toDate ?? null} onValueChange={(v) => setDraft((d) => ({ ...d, toDate: v }))} /></div>
                    <div className="flex gap-2 md:col-span-8 justify-end">
                        <Button onClick={() => apply(draft)}>Apply</Button>
                        <Button variant="outline" onClick={() => { const reset = { group: "all", direction: "all" }; setDraft(reset); apply(reset); }}>Reset</Button>
                    </div>
                </div>
                {isError && <p className="text-sm text-red-600">{challanError(error, "The register could not be loaded.")}</p>}
                <div className="bg-white border rounded-md">
                    <CommonTable
                        columns={columns}
                        data={rows}
                        loading={isLoading}
                        emptyMessage="No challans or transfers match these filters"
                        pagination={{
                            page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)),
                            onPageChange: (p) => setFilters((f) => ({ ...f, page: p })),
                            onPageSizeChange: (s) => setFilters((f) => ({ ...f, pageSize: s, page: 1 })),
                        }}
                        actions={[
                            { label: "Open", icon: <Eye />, onClick: (r) => open(r) },
                            {
                                label: "Print", icon: <Printer />, hidden: (r) => r.kind !== "Challan",
                                onClick: (r) => { if (!openChallanPrint(r.docId)) toast.error("Allow pop-ups for this site to open the print page."); },
                            },
                        ]}
                    />
                </div>
            </div>
        </div>
    );
};

export default ChallanRegister;
