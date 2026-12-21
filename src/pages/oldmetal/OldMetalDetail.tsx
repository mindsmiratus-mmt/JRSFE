// One old-metal purchase (JRS docs/OldMetal/OLD_METAL_PLAN.md, OM1): facts, what is left in the shop, the wallet credit
// (and its reversal), and the Admin actions. The server decides which actions are allowed (canCancel / canMarkInStore).
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import { ArrowLeft, Ban, Coins, Loader2, PackageCheck, PackagePlus, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/toast";
import {
    grams, oldMetalError, openOldMetalPrint, rupees, useCancelOldMetalPurchase, useMarkOldMetalInStore,
    useMoveOldMetalToStock, useOldMetalPurchaseDetail,
} from "@/hooks/useOldMetal";
import { StatusChip } from "./OldMetalRegister";

const when = (s: string | null | undefined) => (s ? format(new Date(s), "dd MMM yyyy, hh:mm a") : "");

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div><div className="text-xs text-gray-500">{label}</div><div className="font-medium">{children}</div></div>
);

export const OldMetalDetailPage = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const purchaseId = Number(id) || null;
    const { data: d, isLoading, error } = useOldMetalPurchaseDetail(purchaseId);
    const cancel = useCancelOldMetalPurchase();
    const markInStore = useMarkOldMetalInStore();
    const toStock = useMoveOldMetalToStock();
    const [cancelling, setCancelling] = useState(false);
    const [reason, setReason] = useState("");

    if (isLoading) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
    if (error || !d) return <div className="p-10 text-center text-red-600">{oldMetalError(error, "Purchase not found.")}</div>;

    const print = () => { if (!openOldMetalPrint(d.id)) toast.error("Allow pop-ups for this site to open the print page."); };
    const confirmCancel = () =>
        cancel.mutate({ id: d.id, reason: reason.trim() }, {
            onSuccess: (r) => { toast.success(r.message); setCancelling(false); setReason(""); },
            onError: (e) => toast.error(oldMetalError(e)),
        });
    const doMarkInStore = () =>
        markInStore.mutate(d.id, {
            onSuccess: (r) => toast.success(r.message),
            onError: (e) => toast.error(oldMetalError(e)),
        });
    const moveToStock = () =>
        toStock.mutate(d.id, {
            onSuccess: (r) => navigate(`/admin/stock/receive?receipt=${r.receiptId}`),
            onError: (e) => toast.error(oldMetalError(e)),
        });
    const showRemaining =d.status === "InStore" || d.status === "PartlyUsed" || d.status === "Used";

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader
                title={d.purchaseNo}
                icon={<Coins className="h-6 w-6" />}
                fullWidth
                rightActions={(
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => navigate("/admin/old-metal")}><ArrowLeft className="h-4 w-4 mr-2" /> Old Metal</Button>
                        <Button onClick={print}><Printer className="h-4 w-4 mr-2" /> Print voucher</Button>
                    </div>
                )}
            />
            <div className="p-4 md:p-6 space-y-4 max-w-5xl">
                <div className="bg-white border rounded-md p-4 space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <StatusChip status={d.status} />
                        <span className="text-sm text-gray-600">{when(d.purchaseDate)} · {d.shopName ?? "No shop"} · by {d.createdBy || "–"}</span>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <Fact label="Customer">
                            <Link className="text-blue-700 hover:underline" to={`/admin/ledger/${d.customerId}?tab=purchase`}>{d.customerName ?? `#${d.customerId}`}</Link>
                            {d.customerPhone && <div className="text-xs text-gray-500 font-normal">{d.customerPhone}</div>}
                        </Fact>
                        <Fact label="Metal">{d.metalType}{d.purity ? ` · ${d.purity}` : ""}{d.purityPercent ? ` (${d.purityPercent}%)` : ""}</Fact>
                        <Fact label="Gross weight">{grams(d.grossWeight)}</Fact>
                        <Fact label="Fine weight">{grams(d.fineWeight)}</Fact>
                        <Fact label="Rate">{d.rate > 0 ? `${rupees(d.rate)} / g` : "–"}</Fact>
                        <Fact label="Amount (credited)">{rupees(d.totalCost)}</Fact>
                        {d.linkedInvoiceNo && (
                            <Fact label="Used as payment on bill">
                                {d.linkedInvoiceNo}
                                {d.linkedAmount != null && <div className="text-xs text-gray-500 font-normal">{rupees(d.linkedAmount)} of {rupees(d.totalCost)}</div>}
                            </Fact>
                        )}
                        {showRemaining && <Fact label="Still in shop">{grams(d.remainingGrossWeight)} gross · {grams(d.remainingFineWeight)} fine</Fact>}
                    </div>
                    {d.remarks && <p className="text-sm"><span className="text-gray-500">Remarks:</span> {d.remarks}</p>}
                    {d.status === "BeforeTracking" && (
                        <p className="text-sm text-gray-600 bg-gray-50 border rounded p-2">
                            Bought before old-metal tracking started, so it is not counted as metal in the shop.
                            If this metal is still in the shop, an Admin can mark it In store.
                        </p>
                    )}
                    {d.status === "Cancelled" && (
                        <p className="text-sm text-gray-700 bg-gray-50 border rounded p-2">
                            Cancelled {when(d.cancelledAt)} by {d.cancelledBy}: {d.cancelReason}
                        </p>
                    )}
                </div>

                <div className="bg-white border rounded-md p-4">
                    <div className="font-semibold mb-2">Wallet</div>
                    {d.walletEntries.length === 0
                        ? <p className="text-sm text-gray-500">No wallet entry found for this purchase.</p>
                        : (
                            <ul className="divide-y text-sm">
                                {d.walletEntries.map((e, i) => (
                                    <li key={i} className="py-2 flex flex-wrap justify-between gap-2">
                                        <span>
                                            <span className={e.transactionType === "Debit" ? "text-red-700" : "text-emerald-700"}>
                                                {e.transactionType === "Debit" ? "−" : "+"}{rupees(e.amount)}
                                            </span>{" "}
                                            {e.transactionType === "Debit" ? "taken back (cancelled)" : "credited to Return Balance"}
                                            <div className="text-xs text-gray-500">{when(e.createdAt)}</div>
                                        </span>
                                        <span className="text-xs text-gray-500">Return Balance after: {rupees(e.returnBalanceAfter)}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    {d.customerReturnBalance != null && (
                        <p className="text-xs text-gray-600 mt-2">Customer's Return Balance now: <b>{rupees(d.customerReturnBalance)}</b></p>
                    )}
                </div>

                {(d.stockReceiptId || d.canMoveToStock || d.moveToStockBlockedReason) && (
                    <div className="bg-white border rounded-md p-4 space-y-3">
                        <div className="font-semibold">Resale stock</div>
                        {d.stockReceiptId && (
                            <p className="text-sm">
                                {d.stockReceiptStatus === "Open" ? "Being received on " : "Moved to stock on "}
                                <Link className="text-blue-700 hover:underline" to={`/admin/purchase-receipts/${d.stockReceiptId}`}>{d.stockReceiptNo}</Link>
                                {d.stockReceiptStatus === "Open" && " (not finished: nothing is taken off this purchase until it is finished)"}
                            </p>
                        )}
                        {d.stockPieces.length > 0 && (
                            <ul className="divide-y text-sm border rounded">
                                {d.stockPieces.map((p) => (
                                    <li key={p.itemId} className="px-3 py-2 flex flex-wrap justify-between gap-2">
                                        <span><b>{p.tagNumber}</b> · {p.itemName}</span>
                                        <span className="text-gray-600">{grams(p.grossWeight)} gross · {grams(p.pureWeight)} fine</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {d.canMoveToStock && (
                            <div className="space-y-1">
                                <Button disabled={toStock.isPending} onClick={moveToStock}>
                                    {toStock.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <PackagePlus className="h-4 w-4 mr-2" />}
                                    {d.stockReceiptStatus === "Open" ? "Continue receiving in stock" : "Move to stock"}
                                </Button>
                                <p className="text-xs text-gray-500">
                                    For a piece good enough to sell again. Opens Receive Stock for this purchase: tag and price each piece like any
                                    new item, then finish. One receipt per purchase; what is left can later be melted or sold.
                                </p>
                            </div>
                        )}
                        {!d.canMoveToStock && d.moveToStockBlockedReason && !d.stockReceiptId && (
                            <p className="text-xs text-gray-500">Move to stock not available: {d.moveToStockBlockedReason}</p>
                        )}
                    </div>
                )}

                {d.batches.length > 0 && (
                    <div className="bg-white border rounded-md p-4">
                        <div className="font-semibold mb-2">Melt / sell batches</div>
                        <ul className="divide-y text-sm border rounded">
                            {d.batches.map((b) => (
                                <li key={b.batchId} className="px-3 py-2 flex flex-wrap justify-between gap-2">
                                    <span>
                                        <Link className="text-blue-700 hover:underline font-medium" to={`/admin/old-metal/batches/${b.batchId}`}>{b.batchNo}</Link>
                                        {" "}· {b.kind === "Refine" ? "refining" : "sale"} to {b.partyName} · {when(b.sentDate)}
                                    </span>
                                    <span className={b.status === "Cancelled" ? "text-gray-400 line-through" : "text-gray-700"}>
                                        {grams(b.grossWeight)} gross · {grams(b.fineWeight)} fine · {b.status}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {(d.canCancel || d.canMarkInStore || (d.cancelBlockedReason && d.status !== "BeforeTracking")) && (
                    <div className="bg-white border rounded-md p-4 space-y-3">
                        <div className="font-semibold">Actions</div>
                        {d.canMarkInStore && (
                            <Button variant="outline" disabled={markInStore.isPending} onClick={doMarkInStore}>
                                <PackageCheck className="h-4 w-4 mr-2" /> Metal is still in the shop: mark In store
                            </Button>
                        )}
                        {d.canCancel && !cancelling && (
                            <Button variant="outline" className="text-red-700 border-red-200" onClick={() => setCancelling(true)}>
                                <Ban className="h-4 w-4 mr-2" /> Cancel purchase
                            </Button>
                        )}
                        {d.canCancel && cancelling && (
                            <div className="space-y-2 border border-red-200 rounded p-3 bg-red-50/40">
                                <p className="text-sm">
                                    Cancelling takes {rupees(d.totalCost)} back from the customer's Return Balance. The purchase stays listed as Cancelled.
                                </p>
                                <Label className="text-xs">Reason</Label>
                                <textarea className="w-full border rounded p-2 text-sm" rows={2} maxLength={500} value={reason}
                                    onChange={(e) => setReason(e.target.value)} placeholder="e.g. wrong customer, wrong weight" />
                                <div className="flex gap-2">
                                    <Button variant="destructive" disabled={!reason.trim() || cancel.isPending} onClick={confirmCancel}>
                                        {cancel.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Cancel purchase
                                    </Button>
                                    <Button variant="outline" onClick={() => { setCancelling(false); setReason(""); }}>Keep it</Button>
                                </div>
                            </div>
                        )}
                        {!d.canCancel && d.cancelBlockedReason && d.status !== "BeforeTracking" && (
                            <p className="text-xs text-gray-500">Cancel not available: {d.cancelBlockedReason}</p>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default OldMetalDetailPage;
