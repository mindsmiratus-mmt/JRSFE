// Stock → Purchase Receipts: read-only list (docs/Stock/PURCHASE_RECEIVING_DISCOVERY.md §0.4.5).
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { Eye, FileText, PackagePlus, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/DatePicker";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { PageHeader } from "@/components/ui/PageHeader";
import { CommonTable, type Column } from "@/components/ui/table";
import { useAllVendors } from "@/hooks/useVendor";
import { useShops } from "@/hooks/useShop";
import { usePurchaseReceipts, type PurchaseReceiptFilters, type PurchaseReceiptListItem } from "@/hooks/usePurchaseReceipt";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (s: string) => (s ? format(new Date(s), "dd MMM yyyy") : "");

export const PurchaseReceipts = () => {
    const navigate = useNavigate();
    const { data: vendorsResponse = [] } = useAllVendors();
    const vendors = Array.isArray(vendorsResponse) ? vendorsResponse : [];
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];

    const [draft, setDraft] = useState<PurchaseReceiptFilters>({});
    const [filters, setFilters] = useState<PurchaseReceiptFilters>({});
    const { data = [], isLoading } = usePurchaseReceipts(filters);

    const columns: Column<PurchaseReceiptListItem>[] = [
        {
            key: "receiptNo", label: "Receipt",
            render: (r) => (
                <span className="font-medium">
                    {r.receiptNo}
                    {r.receiptStatus === "Open" && <span className="ml-2 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1">Open</span>}
                </span>
            ),
        },
        { key: "vendorName", label: "Vendor" },
        { key: "supplierInvoiceNo", label: "Invoice no" },
        { key: "supplierInvoiceDate", label: "Invoice date", render: (r) => day(r.supplierInvoiceDate) },
        { key: "shopName", label: "Shop" },
        { key: "receivedDate", label: "Received", render: (r) => day(r.receivedDate) },
        { key: "createdBy", label: "By" },
        // An open receipt has no totals yet: show its items so far.
        { key: "calcPieces", label: "Pieces", render: (r) => (r.receiptStatus === "Open" ? `${r.lineCount} item(s) so far` : r.calcPieces) },
        {
            key: "pendingCount", label: "Sale approval",
            render: (r) => r.receiptStatus === "Open"
                ? <span className="text-amber-700">Being received</span>
                : r.pendingCount > 0
                ? <span className="text-amber-700">{r.pendingCount} pending · {r.approvedCount} approved</span>
                : <span className="text-green-700">All {r.approvedCount} approved</span>,
        },
        { key: "calcAmount", label: "Amount", render: (r) => (r.receiptStatus === "Open" ? "–" : money(r.calcAmount)) },
        { key: "hasDifference", label: "Difference", render: (r) => (r.hasDifference ? <span className="text-red-700">⚠ yes</span> : "–") },
    ];

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader
                title="Purchase Receipts"
                icon={<FileText className="h-6 w-6" />}
                fullWidth
                rightActions={
                    <Button onClick={() => navigate("/admin/stock/receive")}>
                        <PackagePlus className="h-4 w-4 mr-2" /> Receive Stock
                    </Button>
                }
            />
            <div className="p-4 md:p-6 space-y-4">
                <div className="bg-white border rounded-md p-4 grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
                    <div className="space-y-1"><Label className="text-xs">Received from</Label>
                        <DateInput value={draft.from ?? null} onValueChange={(v) => setDraft((d) => ({ ...d, from: v }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">Received to</Label>
                        <DateInput value={draft.to ?? null} onValueChange={(v) => setDraft((d) => ({ ...d, to: v }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">Vendor</Label>
                        <SearchableSelect value={draft.vendorId ?? undefined} onChange={(v) => setDraft((d) => ({ ...d, vendorId: v ? Number(v) : null }))}
                            placeholder="All vendors" options={vendors.map((v) => ({ value: v.id, label: v.name }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">Shop</Label>
                        <SearchableSelect value={draft.shopId ?? undefined} onChange={(v) => setDraft((d) => ({ ...d, shopId: v ? Number(v) : null }))}
                            placeholder="All shops" options={shops.map((s) => ({ value: s.id, label: s.name }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">Invoice / receipt no</Label>
                        <Input value={draft.invoiceNo ?? ""} onChange={(e) => setDraft((d) => ({ ...d, invoiceNo: e.target.value }))}
                            onKeyDown={(e) => e.key === "Enter" && setFilters(draft)} /></div>
                    <div className="flex gap-2">
                        <Button onClick={() => setFilters(draft)}>Apply</Button>
                        <Button variant="outline" onClick={() => { setDraft({}); setFilters({}); }}>Reset</Button>
                    </div>
                </div>
                <div className="bg-white border rounded-md">
                    <CommonTable
                        columns={columns}
                        data={data}
                        loading={isLoading}
                        emptyMessage="No purchase receipts"
                        actions={[
                            {
                                label: "Continue receiving", icon: <Play />,
                                onClick: (r) => navigate(`/admin/stock/receive?receipt=${r.id}`),
                                hidden: (r) => r.receiptStatus !== "Open",
                            },
                            { label: "Open", icon: <Eye />, onClick:(r) => navigate(`/admin/purchase-receipts/${r.id}`) },
                        ]}
                    />
                </div>
                {data.length >= 500 && <p className="text-xs text-gray-500">Showing the latest 500; narrow the filters to see older receipts.</p>}
            </div>
        </div>
    );
};

export default PurchaseReceipts;
