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
  "ChallanReserved",
  "OutOnChallan",
  "OnHold",
  "PermanentlyIssued",
  "AtRefinery",
  "Melted",
  "FineMetal",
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
    case "ChallanReserved": return "Reserved for Challan";
    case "OutOnChallan": return "Out on Challan";
    case "OnHold": return "On Hold (damaged return)";
    case "PermanentlyIssued": return "Permanently issued (gift / own use)";
    case "AtRefinery": return "At refinery (melting)";
    case "Melted": return "Melted";
    case "FineMetal": return "Fine metal (by weight)";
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
    case "ChallanReserved":
    case "OutOnChallan": return "bg-violet-50 text-violet-700 border-violet-200";
    case "OnHold": return "bg-red-50 text-red-700 border-red-200";
    case "PendingSaleApproval": return "bg-amber-50 text-amber-800 border-amber-200";
    case "AtRefinery": return "bg-orange-50 text-orange-800 border-orange-200";
    case "FineMetal": return "bg-yellow-50 text-yellow-800 border-yellow-300";
    case "Melted":
    case "PermanentlyIssued":
    case "Sold": return "bg-gray-100 text-gray-700 border-gray-200";
    default: return "bg-gray-50 text-gray-600 border-gray-200";
  }
}
