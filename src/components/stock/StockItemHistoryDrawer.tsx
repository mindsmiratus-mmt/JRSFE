import { useState } from "react";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UNRECORDED_STAFF, useStockItemHistory, type StockHistoryEntry } from "@/hooks/useStockEntry";
import { stockStateLabel } from "@/lib/stock/availabilityLabel";

const staffVerb: Record<StockHistoryEntry["type"], string> = {
  StockAdded: "Received by",
  TransferredOut: "Sent by",
  TransferredIn: "Received by",
  IssuedOut: "Dispatched by",
  ReturnedIn: "Received by",
  Sold: "Sold by",
  Returned: "Received by",
  Restocked: "Approved by",
  StockAdjusted: "By",
  Cancelled: "By",
  Other: "By",
};

/** Shop, other shop (transfers), reference, quantity, weight, party, availability and staff: only what is known, nothing invented. */
function entryFacts(e: StockHistoryEntry, isBulk: boolean): string[] {
  const shops = e.otherShopName
    ? e.type === "TransferredIn" ? `${e.shopName ?? "—"} ← ${e.otherShopName}` : `${e.shopName ?? "—"} → ${e.otherShopName}`
    : e.shopName;
  const qty = e.quantity != null && (isBulk || e.quantity !== 1) ? `${e.quantity} pcs` : null;
  const weight = e.grossWeight != null && e.grossWeight > 0 ? `${e.grossWeight.toFixed(3)} g` : null;
  // The server says who the party is (Supplier, Customer…); older APIs did not, so fall back to the old rule.
  const partyLabel = e.partyLabel ?? (e.type === "StockAdded" ? "Supplier" : "Customer");
  const party = e.partyName ? `${partyLabel}: ${e.partyName}` : null;
  const after = e.availabilityAfter ? `Status after: ${e.availabilityAfter}` : null;
  const staff = e.recordedBy && e.recordedBy !== UNRECORDED_STAFF
    ? `${staffVerb[e.type] ?? "By"} ${e.recordedBy}`
    : `Staff: ${UNRECORDED_STAFF}`;
  return [shops, e.documentNo, qty, weight, party, e.note, after, staff].filter((x): x is string => !!x);
}

function OriginBadge({ origin }: { origin: StockHistoryEntry["origin"] }) {
  return origin === "Recorded" ? (
    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800"
      title="Saved when this step happened (or by the reviewed historical backfill)">Recorded</span>
  ) : (
    <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-600"
      title="Rebuilt from the purchase, transfer, invoice or return documents; no staff or party details">From documents</span>
  );
}

function sourceFooter(entries: StockHistoryEntry[]): string {
  const recorded = entries.some((e) => e.origin === "Recorded");
  const derived = entries.some((e) => e.origin !== "Recorded");
  if (recorded && !derived) return "Recorded: each entry was saved when the step happened (or by the reviewed historical backfill).";
  if (recorded && derived) return "Recorded entries were saved when the step happened; From documents entries are rebuilt from purchase, transfer, invoice and return records. Earlier changes made with Stock Edit are not recorded.";
  return "From documents: rebuilt from purchase, transfer, invoice and return records. Earlier changes made with Stock Edit are not recorded.";
}

const entryDot: Record<StockHistoryEntry["type"], string> = {
  StockAdded: "bg-emerald-500",
  TransferredOut: "bg-blue-500",
  TransferredIn: "bg-blue-500",
  IssuedOut: "bg-violet-500",
  ReturnedIn: "bg-sky-500",
  Sold: "bg-red-500",
  Returned: "bg-amber-500",
  Restocked: "bg-emerald-500",
  StockAdjusted: "bg-gray-500",
  Cancelled: "bg-gray-400",
  Other: "bg-gray-300",
};

/**
 * Read-only item lifecycle, oldest first: stored lifecycle events (Recorded) merged with entries rebuilt from the
 * documents for steps without one (From documents), never both for the same step (the API merges them;
 * docs/Stock/STOCK_IDENTITY_AND_LEDGER_AUDIT.md §13–§14). Loaded only when the drawer opens. Changes nothing.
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
              <div className="rounded-lg border border-dashed p-4 text-gray-500">
                <p className="font-medium text-gray-700">No history for this item yet.</p>
                <p className="mt-1 text-xs">No purchase, transfer, sale or return is recorded or found in the documents. The stored stock rows are listed below.</p>
              </div>
            ) : (
              <ol className="space-y-3">
                {data.entries.map((e, i) => (
                  <li key={e.sourceKey ?? i} className="flex gap-3">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${entryDot[e.type] ?? "bg-gray-400"}`} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-semibold">{e.title}</span>
                        <span className="text-xs text-gray-500">{/* Exactly midnight = date only (e.g. an older purchase receipt entered late): no time of day is known. */}
                          {format(new Date(e.occurredAt), /T00:00:00(\.0+)?$/.test(e.occurredAt) ? "dd MMM yyyy" : "dd MMM yyyy, hh:mm a")}</span>
                        <OriginBadge origin={e.origin} />
                      </div>
                      <div className="text-gray-700">{entryFacts(e, data.isBulkItem).join(" · ")}</div>
                    </div>
                  </li>
                ))}
              </ol>
            )}

            {data.notes.map((n, i) => (
              <p key={i} className="text-xs text-amber-800">{n}</p>
            ))}
            {data.entries.length > 0 && <p className="text-xs text-gray-500">{sourceFooter(data.entries)}</p>}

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
