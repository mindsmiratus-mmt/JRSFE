import { useState } from "react";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useStockItemHistory, type StockHistoryEntry } from "@/hooks/useStockEntry";
import { stockStateLabel } from "@/lib/stock/availabilityLabel";

const entryDot: Record<StockHistoryEntry["type"], string> = {
  StockAdded: "bg-emerald-500",
  TransferredOut: "bg-blue-500",
  TransferredIn: "bg-blue-500",
  Sold: "bg-red-500",
  Returned: "bg-amber-500",
  StockAdjusted: "bg-gray-500",
  Cancelled: "bg-gray-400",
};

/**
 * Read-only item history: the seven short entry types, derived from purchase, transfer, invoice and return documents
 * (docs/Stock/STOCK_IDENTITY_AND_LEDGER_AUDIT.md §5.4, §11). Shows the item's stored rows on request; changes nothing.
 */
export function StockItemHistoryDrawer({ itemId, onClose }: { itemId: number | null; onClose: () => void }) {
  const { data, isLoading, isError, error } = useStockItemHistory(itemId);
  const [showRows, setShowRows] = useState(false);
  const status = (error as { response?: { status?: number } } | null)?.response?.status;

  return (
    <Dialog open={itemId != null} onOpenChange={(open) => { if (!open) { setShowRows(false); onClose(); } }}>
      <DialogContent
        size="lg"
        className="left-auto right-0 top-0 h-full max-h-none translate-x-0 translate-y-0 rounded-none content-start overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>Item history</DialogTitle>
          <DialogDescription>
            {data ? `${data.itemName} · Tag ${data.tagNumber} · Item ${data.itemId}` : itemId != null ? `Item ${itemId}` : ""}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading history…</div>
        ) : isError || !data ? (
          <p className="text-sm text-red-700">
            {status === 404 ? "No stock entry found for this item." : `The history could not be loaded${status ? ` (server returned ${status})` : ""}.`}
          </p>
        ) : (
          <div className="space-y-4 text-sm">
            {/* Current state */}
            <div className="rounded-lg border bg-gray-50 p-3 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{stockStateLabel(data.stockState)}</span>
                {data.isBulkItem ? (
                  <span className="text-gray-600">· Bulk item · {data.availableQuantity ?? 0} pcs available</span>
                ) : (
                  <span className="text-gray-600">· {data.currentShopName ?? "—"}</span>
                )}
              </div>
              {data.needsReview && (
                <p className="text-amber-800">
                  <span className="mr-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold">Needs review</span>
                  {data.reviewReason}
                </p>
              )}
            </div>

            {/* History */}
            {data.entries.length === 0 ? (
              <p className="text-gray-500">No history recorded for this item.</p>
            ) : (
              <ol className="space-y-3">
                {data.entries.map((e, i) => (
                  <li key={i} className="flex gap-3">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${entryDot[e.type] ?? "bg-gray-400"}`} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold">{e.title}</span>
                        <span className="text-xs text-gray-500">{format(new Date(e.occurredAt), "dd MMM yyyy, hh:mm a")}</span>
                      </div>
                      <div className="text-gray-700">
                        {[e.shopName, e.documentNo, e.details].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}

            {data.notes.map((n, i) => (
              <p key={i} className="text-xs text-amber-800">{n}</p>
            ))}
            <p className="text-xs text-gray-500">Built from purchase, transfer, invoice and return records. Earlier changes made with Stock Edit are not recorded.</p>

            {/* Stored rows, as they are */}
            <div>
              <button type="button" className="text-xs font-medium underline" onClick={() => setShowRows((v) => !v)}>
                {showRows ? "Hide" : "Show"} stock rows ({data.rows.length})
              </button>
              {showRows && (
                <table className="mt-2 w-full text-xs">
                  <thead className="text-left text-gray-500">
                    <tr><th className="py-1 pr-2">Date</th><th className="pr-2">Row</th><th className="pr-2">Type / Mode</th><th className="pr-2">Shop</th><th>Qty</th></tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.id} className="border-t">
                        <td className="py-1 pr-2 whitespace-nowrap">{format(new Date(r.createDate), "dd MMM yyyy")}</td>
                        <td className="pr-2 whitespace-nowrap">{r.role}</td>
                        <td className="pr-2">{r.stockEntryType} / {r.modeOfStock}</td>
                        <td className="pr-2">{r.shopName ?? r.shopId}</td>
                        <td>{r.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
