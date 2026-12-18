// Purchase receipt detail (read-only, docs/Stock/PURCHASE_RECEIVING_DISCOVERY.md §0.4.5). Shows the stored snapshot;
// no recalculation. Items are Available from the moment the receipt is saved (§0.10.12), so corrections go through
// the existing Stock Edit; Sale Approval's pending delete no longer applies to receipt items.
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import { CheckCircle, FileText, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/toast";
import { printTags, usePurchaseReceipt } from "@/hooks/usePurchaseReceipt";
import { SALE_APPROVAL_MODULE, useApproveSaleItems } from "@/hooks/useSaleItemAvailability";
import { useAuth } from "@/contexts/AuthContext";
import { getModulePermissions } from "@/utils/permission";

const money = (n: number | null | undefined) =>
    n == null ? "–" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const w = (n: number | null | undefined) => (n == null ? "–" : n.toFixed(3));
const day = (s: string) => (s ? format(new Date(s), "dd MMM yyyy") : "");

/** "3 Available, 1 Sold" from the lines' availability statuses. */
const statusSummary = (lines: { status: string }[]) => {
    const counts = new Map<string, number>();
    for (const l of lines) counts.set(l.status, (counts.get(l.status) ?? 0) + 1);
    return [...counts].map(([s, n]) => `${n} ${s}`).join(", ");
};

const Row = ({ label, stated, calc }: { label: string; stated: string; calc: string }) => {
    const differs = stated !== "–" && stated !== calc;
    return (
        <tr className="border-b">
            <td className="py-1 pr-4 text-gray-600">{label}</td>
            <td className="pr-4 text-right">{stated}</td>
            <td className="pr-4 text-right">{calc}</td>
            <td className={differs ? "text-red-700" : "text-green-700"}>{stated === "–" ? "" : differs ? "⚠" : "✓"}</td>
        </tr>
    );
};

export const PurchaseReceiptDetail = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const receiptId = Number(id) || null;
    const { data: r, isLoading, isError } = usePurchaseReceipt(receiptId);
    const [printing, setPrinting] = useState(false);
    const { permissions, user } = useAuth();
    const canApprove = getModulePermissions(permissions, user, SALE_APPROVAL_MODULE).hasUpdate;
    const approveMutation = useApproveSaleItems();

    if (isLoading) return <div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
    if (isError || !r) return <div className="p-6 text-sm text-red-600">Purchase receipt not found.</div>;

    const isOpen = r.receiptStatus === "Open";
    // Items of an open receipt become Available when it is finished, not through Sale Approval.
    const pendingIds = isOpen ? [] : r.lines.filter((l) => l.status === "Pending").map((l) => l.stockEntryId);
    const pending = pendingIds.length;
    // Receipts saved before receiving = approval may still have pending items: approve them all here in one step.
    const onApproveAll = () =>
        approveMutation.mutate(pendingIds, {
            onSuccess: (res) => {
                if (res.skipped.length === 0) toast.success(`${res.approved.length} item(s) approved for sale`);
                else toast.error(`${res.approved.length} approved, ${res.skipped.length} not approved: ${res.skipped.map((s) => `${s.tagNumber} (${s.reason})`).join("; ")}`);
            },
            onError: () => toast.error("Failed to approve. Nothing was approved."),
        });
    // Receive Stock calculates the invoice summary from the items; stated values exist only if a client sent them.
    const statedAny = r.invoicePieces != null || r.invoiceGrossWeight != null || r.invoiceNetWeight != null || r.invoiceDiamondCarat != null;
    const onPrint = async () => {
        setPrinting(true);
        try {
            const { printed, failed, blocked } = await printTags(r.lines.map((l) => l.itemId));
            if (blocked) toast.error("Popup blocked. Please allow popups for this site.");
            else if (failed > 0) toast.error(`${failed} tag(s) could not be loaded; ${printed} sent to print`);
        } finally {
            setPrinting(false);
        }
    };

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader
                title={r.receiptNo}
                subtitle={`${r.vendorName ?? "Vendor"} · invoice ${r.supplierInvoiceNo}`}
                icon={<FileText className="h-6 w-6" />}
                backUrl="/admin/purchase-receipts"
                fullWidth
                rightActions={
                    <div className="flex gap-2">
                        {isOpen && (
                            <Button onClick={() => navigate(`/admin/stock/receive?receipt=${r.id}`)}>Continue receiving</Button>
                        )}
                        <Button variant="outline" onClick={onPrint} disabled={printing || r.lines.length === 0}>
                            {printing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Printer className="h-4 w-4 mr-2" />}Print tags
                        </Button>
                        {pending > 0 && canApprove && (
                            <Button className="bg-green-600 hover:bg-green-700" onClick={onApproveAll} disabled={approveMutation.isPending}>
                                {approveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle className="h-4 w-4 mr-2" />}
                                Approve all pending ({pending})
                            </Button>
                        )}
                        {pending > 0 && (
                            <Button variant="outline" onClick={() => navigate(`/admin/sale-item-availability?receipt=${r.id}&receiptNo=${encodeURIComponent(r.receiptNo)}`)}>
                                Open in Sale Approval ({pending})
                            </Button>
                        )}
                    </div>
                }
            />
            <div className="p-4 md:p-6 space-y-4">
                {/* Receiving = approval (§0.10.12): items become Available when the receipt is saved. Later sales show as Sold. */}
                {isOpen && (
                    <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-md px-4 py-2 text-sm">
                        <b>Still being received.</b> {r.lines.length} item(s) saved and tagged so far. They become Available for sale when
                        the receipt is finished; the totals below are filled in then.
                    </div>
                )}
                {!isOpen && r.lines.length > 0 && (pending === 0 ? (
                    <div className="bg-green-50 border border-green-200 text-green-800 rounded-md px-4 py-2 text-sm">
                        <b>Available for sale.</b> All {r.lines.length} item(s) were approved when the receipt was saved
                        {statusSummary(r.lines) && <> · now: {statusSummary(r.lines)}</>}.
                    </div>
                ) : (
                    <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-md px-4 py-2 text-sm">
                        {pending} of {r.lines.length} item(s) are not in Sale Item Availability.
                    </div>
                ))}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-white border rounded-md p-4 text-sm space-y-1">
                        <div>Vendor: <b>{r.vendorName}</b></div>
                        <div>Supplier invoice: <b>{r.supplierInvoiceNo}</b> dated {day(r.supplierInvoiceDate)}</div>
                        <div>Receiving shop: <b>{r.shopName}</b></div>
                        <div>Received: {day(r.receivedDate)} by {r.createdBy}</div>
                        {r.remarks && <div>Remarks: {r.remarks}</div>}
                        <div className="pt-2 border-t mt-2">
                            Taxable amount <b>{money(r.invoiceTaxableAmount ?? r.calcAmount)}</b> · Tax (entered) <b>{money(r.invoiceTaxAmount ?? 0)}</b> ·
                            Invoice total <b>{money(r.invoiceTotalAmount ?? r.calcAmount + (r.invoiceTaxAmount ?? 0))}</b>
                        </div>
                    </div>
                    <div className="bg-white border rounded-md p-4 text-sm">
                        <table className="w-full">
                            <thead className="text-xs text-gray-500 border-b">
                                <tr><th className="text-left py-1">Totals</th><th className="text-right pr-4">{statedAny ? "Invoice" : ""}</th><th className="text-right pr-4">Calculated</th><th></th></tr>
                            </thead>
                            <tbody>
                                <Row label="Pieces" stated={r.invoicePieces == null ? "–" : String(r.invoicePieces)} calc={String(r.calcPieces)} />
                                <Row label="Gross (g)" stated={r.invoiceGrossWeight == null ? "–" : w(r.invoiceGrossWeight)} calc={w(r.calcGrossWeight)} />
                                <Row label="Net (g)" stated={r.invoiceNetWeight == null ? "–" : w(r.invoiceNetWeight)} calc={w(r.calcNetWeight)} />
                                <Row label="Pure (g)" stated="–" calc={w(r.calcPureWeight)} />
                                <Row label="Diamond ct" stated={r.invoiceDiamondCarat == null ? "–" : w(r.invoiceDiamondCarat)} calc={w(r.calcDiamondCarat)} />
                                {/* No stored receipt total for stone: the sum of the lines' saved stone weights (current stock rows). */}
                                <Row label="Stone (g)" stated="–" calc={w(Number(r.lines.reduce((s, l) => s + l.stoneWeight, 0).toFixed(3)))} />
                                <Row label="Amount (before tax)" stated="–" calc={money(r.calcAmount)} />
                            </tbody>
                        </table>
                        {r.differenceReason && <p className="mt-2 text-red-700">Difference reason: {r.differenceReason}</p>}
                        {r.currentPieces !== r.calcPieces && (
                            <p className="mt-2 text-amber-700">
                                The receipt's stock rows now hold {r.currentPieces} piece(s); {r.calcPieces} were received
                                (a line was deleted while pending, or its quantity was edited).
                            </p>
                        )}
                    </div>
                </div>

                <div className="bg-white border rounded-md p-4 overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="text-left text-xs text-gray-500 border-b">
                            <tr>
                                <th className="py-1 pr-2">Tag</th><th className="pr-2">Category</th><th className="pr-2">Item</th><th className="pr-2">Metal/KT</th>
                                <th className="pr-2 text-right">Qty</th><th className="pr-2 text-right">Gross</th><th className="pr-2 text-right">Net</th>
                                <th className="pr-2 text-right">Pure</th><th className="pr-2 text-right">Dia ct</th><th className="pr-2 text-right">Stone (g)</th><th className="pr-2">HUID</th>
                                <th className="pr-2 text-right">Purchase</th><th className="pr-2 text-right">Tag price</th>
                                <th className="pr-2">Status</th><th className="pr-2">Current shop</th>
                            </tr>
                        </thead>
                        <tbody>
                            {r.lines.map((l) => (
                                <tr key={l.stockEntryId} className="border-b">
                                    <td className="py-1 pr-2 font-medium">{l.tagNumber}</td>
                                    <td className="pr-2">{l.category}</td>
                                    <td className="pr-2">{l.itemName}</td>
                                    <td className="pr-2">{l.metal} {l.caratOrKT}</td>
                                    <td className="pr-2 text-right">{l.quantity}{l.isBulkItem ? " (bulk)" : ""}</td>
                                    <td className="pr-2 text-right">{w(l.grossWeight)}</td>
                                    <td className="pr-2 text-right">{w(l.netWeight)}</td>
                                    <td className="pr-2 text-right">{w(l.pureWeight)}</td>
                                    <td className="pr-2 text-right">{l.diamondCarat > 0 ? w(l.diamondCarat) : "–"}</td>
                                    <td className="pr-2 text-right">{l.stoneWeight > 0 ? w(l.stoneWeight) : "–"}</td>
                                    <td className="pr-2">{l.huid || "–"}</td>
                                    <td className="pr-2 text-right" title={`Rate ${l.purchaseGoldRate ?? 0} · making ${l.purchaseMakingCharge ?? 0} ${l.purchaseMakingChargeType ?? ""} · diamond ${l.purchaseDiamondRate ?? 0} ${l.purchaseDiamondRateUnit ?? ""} · stone ${l.purchaseStonePrice ?? 0}`}>
                                        {money(l.purchaseAmount)}
                                    </td>
                                    <td className="pr-2 text-right">{money(l.salePrice)}</td>
                                    <td className="pr-2">
                                        <span className={l.status === "Pending" ? "text-amber-700" : "text-green-700"}>{l.status}</span>
                                    </td>
                                    <td className="pr-2">{l.currentShopName ?? l.currentShopId}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default PurchaseReceiptDetail;
