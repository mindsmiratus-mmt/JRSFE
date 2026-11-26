/**
 * Staff labels for a line's stock state (same wording as Stock Available). The states come from the API and are the
 * existing availability statuses, plus PendingSaleApproval (stock-in, quantity above 0, not yet approved) and NotInStore
 * (quantity 0, made to order). Nothing here re-interprets a status (In Transit is not Available).
 */
export const STOCK_STATE_ORDER = [
  "Available",
  "TransferReserved",
  "InTransit",
  "Reserved",
  "PendingSaleApproval",
  "NotInStore",
  "Sold",
] as const;

export function stockStateLabel(state?: string | null): string {
  switch (state) {
    case "Available": return "Available";
    case "TransferReserved": return "Reserved for Transfer";
    case "InTransit": return "In Transit";
    case "Reserved": return "In Transit (legacy)";
    case "Sold": return "Sold";
    case "PendingSaleApproval": return "Pending Sale Approval";
    case "NotInStore": return "Not in store (qty 0)";
    case null:
    case undefined:
    case "": return "—";
    default: return state;
  }
}

export function stockStateClass(state?: string | null): string {
  switch (state) {
    case "Available": return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "TransferReserved":
    case "InTransit":
    case "Reserved": return "bg-blue-50 text-blue-700 border-blue-200";
    case "PendingSaleApproval": return "bg-amber-50 text-amber-800 border-amber-200";
    case "Sold": return "bg-gray-100 text-gray-700 border-gray-200";
    default: return "bg-gray-50 text-gray-600 border-gray-200";
  }
}
