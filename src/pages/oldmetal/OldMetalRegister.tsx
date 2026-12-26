// Stock → Old Metal (JRS docs/OldMetal/OLD_METAL_PLAN.md, OM1): every old-metal purchase across customers and shops, with
// filters and totals, and the metal in the shop now. A new purchase is still recorded on the customer's wallet page
// (same form and API as before): "New purchase" only finds the customer and opens it there.
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { format, startOfMonth } from "date-fns";
import { Coins, Eye, Plus, Printer, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/DatePicker";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { PageHeader } from "@/components/ui/PageHeader";
import { CommonTable, type Column } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { useShops } from "@/hooks/useShop";
import { useCustomers } from "@/hooks/useCustomer";
import {
    OLD_METAL_STATUS_CLASS, OLD_METAL_STATUS_LABEL, grams, oldMetalError, openOldMetalPrint, rupees, useOldMetalOnHand,
    useOldMetalRegister, type OldMetalRegisterFilters, type OldMetalRow,
} from "@/hooks/useOldMetal";
import { StockItemHistoryDrawer } from "@/components/stock/StockItemHistoryDrawer";
import { useFineMetal } from "@/hooks/useOldMetalBatch";
import { FineMetalCards } from "@/pages/oldmetal/FineMetalCards";
import { OldMetalBatchList } from "./OldMetalBatches";

const day = (s: string) => format(new Date(s), "dd MMM yyyy");

const STATUS_OPTIONS = [
    { value: "all", label: "All" },
    { value: "onhand", label: "In shop now (In store + Partly used)" },
    { value: "InStore", label: "In store" },
    { value: "PartlyUsed", label: "Partly used" },
    { value: "Used", label: "Used" },
    { value: "Cancelled", label: "Cancelled" },
    { value: "BeforeTracking", label: "Before tracking" },
];

const firstFilters = (): OldMetalRegisterFilters => ({
    status: "all",
    fromDate: format(startOfMonth(new Date()), "yyyy-MM-dd"),
    toDate: null,
});

export const StatusChip = ({ status }: { status: string }) => (
    <span className={`text-xs border rounded px-1.5 py-0.5 whitespace-nowrap ${OLD_METAL_STATUS_CLASS[status] ?? "bg-gray-50 text-gray-600 border-gray-200"}`}>
        {OLD_METAL_STATUS_LABEL[status] ?? status}
    </span>
);

/** Finds a customer by name or phone and opens their wallet page on the Old Metal Purchase tab. */
const NewPurchasePicker = ({ onClose }: { onClose: () => void }) => {
    const navigate = useNavigate();
    const [keyword, setKeyword] = useState("");
    const { data, isFetching } = useCustomers({ keyword, pageSize: 8 });
    const customers = keyword.trim().length >= 2 ? data?.data ?? [] : [];
    return (
        <div className="bg-white border rounded-md p-4 space-y-3">
            <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-gray-400" />
                <Input autoFocus value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Customer name or phone (2+ letters)" />
                <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></Button>
            </div>
            {isFetching && <p className="text-xs text-gray-500">Searching…</p>}
            {customers.length > 0 && (
                <ul className="divide-y border rounded">
                    {customers.map((c) => (
                        <li key={c.id}>
                            <button className="w-full text-left px-3 py-2 hover:bg-gray-50"
                                onClick={() => navigate(`/admin/ledger/${c.id}?tab=purchase`)}>
                                <span className="font-medium">{c.name}</span> <span className="text-sm text-gray-500">{c.phone}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {keyword.trim().length >= 2 && !isFetching && customers.length === 0 && (
                <p className="text-sm text-gray-500">No customer found. Add the customer first (Customer menu).</p>
            )}
        </div>
    );
};

export const OldMetalRegister = () => {
    const navigate = useNavigate();
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];
    const [picking, setPicking] = useState(false);
    // OM4: Purchases | Batches (the tab is in the URL so Back returns to it).
    const [searchParams, setSearchParams] = useSearchParams();
    const tab = searchParams.get("tab") === "batches" ? "batches" : "purchases";

    const [draft, setDraft] = useState<OldMetalRegisterFilters>(firstFilters);
    const [filters, setFilters] = useState<OldMetalRegisterFilters>({ ...firstFilters(), page: 1, pageSize: 25 });
    const { data, isLoading, isError, error } = useOldMetalRegister(filters);
    const { data: onHand = [] } = useOldMetalOnHand(filters.shopId);
    // Fine metal received from melting.
    const { data: fineMetal = [] } = useFineMetal(filters.shopId);
    const [historyItemId, setHistoryItemId] = useState<number | null>(null);
    const apply = (next: OldMetalRegisterFilters) => setFilters({ ...next, page: 1, pageSize: filters.pageSize ?? 25 });

    const rows = data?.data ?? [];
    const totals = data?.totals;
    const metals = useMemo(() => (data?.metals ?? []).map((m) => ({ value: m, label: m })), [data?.metals]);
    const open = (r: OldMetalRow) => navigate(`/admin/old-metal/${r.id}`);
    const print = (id: number) => { if (!openOldMetalPrint(id)) toast.error("Allow pop-ups for this site to open the print page."); };

    const columns: Column<OldMetalRow>[] = [
        {
            key: "purchaseNo", label: "Number",
            render: (r) => (
                <button className="text-left font-medium text-blue-700 hover:underline whitespace-nowrap" onClick={() => open(r)}>
                    {r.purchaseNo}
                    <div className="text-xs text-gray-500 font-normal">{day(r.purchaseDate)}</div>
                </button>
            ),
        },
        {
            key: "customerName", label: "Customer",
            render: (r) => <span>{r.customerName ?? `#${r.customerId}`}{r.customerPhone && <div className="text-xs text-gray-500">{r.customerPhone}</div>}</span>,
        },
        { key: "shopName", label: "Shop", render: (r) => r.shopName ?? "–" },
        { key: "metalType", label: "Metal", render: (r) => <span className="whitespace-nowrap">{r.metalType}{r.purity ? ` · ${r.purity}` : ""}</span> },
        { key: "grossWeight", label: "Gross", render: (r) => <span className="whitespace-nowrap">{grams(r.grossWeight)}</span> },
        { key: "fineWeight", label: "Fine wt", render: (r) => <span className="whitespace-nowrap">{grams(r.fineWeight)}</span> },
        { key: "totalCost", label: "Amount", render: (r) => <span className="whitespace-nowrap font-medium">{rupees(r.totalCost)}</span> },
        {
            key: "status", label: "Status",
            render: (r) => (
                <span>
                    <StatusChip status={r.status} />
                    {r.status === "PartlyUsed" && <div className="text-xs text-gray-500 mt-0.5">{grams(r.remainingGrossWeight)} left</div>}
                    {r.linkedInvoiceNo && <div className="text-xs text-gray-600 mt-0.5 whitespace-nowrap">Paid on bill {r.linkedInvoiceNo}</div>}
                </span>
            ),
        },
    ];

    const total = data?.totalCount ?? 0;
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 25;

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader
                title="Old Metal"
                icon={<Coins className="h-6 w-6" />}
                fullWidth
                rightActions={<Button onClick={() => setPicking((p) => !p)}><Plus className="h-4 w-4 mr-2" /> New purchase</Button>}
            />
            <div className="p-4 md:p-6 space-y-4">
                {picking && <NewPurchasePicker onClose={() => setPicking(false)} />}

                <div className="flex rounded-md border overflow-hidden w-fit bg-white" role="tablist">
                    {([["purchases", "Purchases"], ["batches", "Melting"]] as const).map(([key, label]) => (
                        <button key={key} type="button" role="tab" aria-selected={tab === key}
                            onClick={() => setSearchParams(key === "batches" ? { tab: "batches" } : {}, { replace: true })}
                            className={`px-4 py-2 text-sm ${tab === key ? "bg-gray-900 text-white" : "hover:bg-gray-50"}`}>{label}</button>
                    ))}
                </div>

                <FineMetalCards rows={fineMetal} shops={shops} shopId={filters.shopId} onHistory={setHistoryItemId} />

                {/* Metal in the shop now (selected shop, or all shops this user can see). */}
                <div>
                    <div className="text-sm font-semibold text-gray-700 mb-2">
                        Customer old metal in shop now{filters.shopId ? ` · ${shops.find((s) => s.id === filters.shopId)?.name ?? ""}` : ""}
                    </div>
                    {onHand.length === 0
                        ? <p className="text-sm text-gray-500 bg-white border rounded-md p-3">No old metal in the shop.</p>
                        : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                {onHand.map((m) => (
                                    <div key={m.metalType} className="bg-white border rounded-md p-3">
                                        <div className="flex items-baseline justify-between">
                                            <span className="font-semibold">{m.metalType}</span>
                                            <span className="text-xs text-gray-500">{m.purchases} purchase{m.purchases === 1 ? "" : "s"}</span>
                                        </div>
                                        <div className="text-2xl font-bold mt-1">{grams(m.fineWeight)} <span className="text-xs font-normal text-gray-500">fine</span></div>
                                        <div className="text-xs text-gray-600">Gross {grams(m.grossWeight)} · Cost {rupees(m.cost)}</div>
                                    </div>
                                ))}
                            </div>
                        )}
                </div>

                {tab === "batches" ? <OldMetalBatchList /> : (<>
                <div className="bg-white border rounded-md p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-3 items-end">
                    <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Search: number, bill, customer or phone</Label>
                        <Input value={draft.search ?? ""} onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))}
                            onKeyDown={(e) => e.key === "Enter" && apply(draft)} placeholder="OMP-…, bill no, name, 98…" /></div>
                    <div className="space-y-1"><Label className="text-xs">Status</Label>
                        <SearchableSelect value={draft.status ?? "all"} onChange={(v) => setDraft((d) => ({ ...d, status: v ? String(v) : "all" }))} options={STATUS_OPTIONS} /></div>
                    <div className="space-y-1"><Label className="text-xs">Metal</Label>
                        <SearchableSelect value={draft.metalType ?? undefined} placeholder="All metals"
                            onChange={(v) => setDraft((d) => ({ ...d, metalType: v ? String(v) : null }))} options={metals} /></div>
                    <div className="space-y-1"><Label className="text-xs">Shop</Label>
                        <SearchableSelect value={draft.shopId ?? undefined} placeholder="My shops"
                            onChange={(v) => setDraft((d) => ({ ...d, shopId: v ? Number(v) : null }))}
                            options={shops.map((s) => ({ value: s.id, label: s.name }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">From</Label>
                        <DateInput value={draft.fromDate ?? null} onValueChange={(v) => setDraft((d) => ({ ...d, fromDate: v }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">To</Label>
                        <DateInput value={draft.toDate ?? null} onValueChange={(v) => setDraft((d) => ({ ...d, toDate: v }))} /></div>
                    <div className="flex gap-2 sm:col-span-2 md:col-span-5 justify-end">
                        <Button onClick={() => apply(draft)}>Apply</Button>
                        <Button variant="outline" onClick={() => { const reset = { status: "all" }; setDraft(reset); apply(reset); }}>All dates</Button>
                    </div>
                </div>

                {isError && <p className="text-sm text-red-600">{oldMetalError(error, "The register could not be loaded.")}</p>}

                {totals && (
                    <div className="bg-white border rounded-md px-4 py-2 text-sm flex flex-wrap gap-x-6 gap-y-1">
                        <span><span className="text-gray-500">Purchases</span> <b>{totals.count}</b></span>
                        <span><span className="text-gray-500">Gross</span> <b>{grams(totals.grossWeight)}</b></span>
                        <span><span className="text-gray-500">Fine</span> <b>{grams(totals.fineWeight)}</b></span>
                        <span><span className="text-gray-500">Amount</span> <b>{rupees(totals.amount)}</b></span>
                    </div>
                )}

                <div className="bg-white border rounded-md overflow-x-auto">
                    <CommonTable
                        columns={columns}
                        data={rows}
                        loading={isLoading}
                        emptyMessage="No old metal purchases match these filters"
                        pagination={{
                            page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)),
                            onPageChange: (p) => setFilters((f) => ({ ...f, page: p })),
                            onPageSizeChange: (s) => setFilters((f) => ({ ...f, pageSize: s, page: 1 })),
                        }}
                        actions={[
                            { label: "Open", icon: <Eye />, onClick: (r) => open(r) },
                            { label: "Print voucher", icon: <Printer />, onClick: (r) => print(r.id) },
                        ]}
                    />
                </div>
                </>)}
            </div>
            <StockItemHistoryDrawer itemId={historyItemId} onClose={() => setHistoryItemId(null)} />
        </div>
    );
};

export default OldMetalRegister;
