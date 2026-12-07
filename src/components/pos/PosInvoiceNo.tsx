import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Hash, Loader2, Pencil, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import { checkInvoiceNo, formatDay, useInvoiceCounter, type InvoiceNoCheck } from "@/hooks/usePos";
import { InvoiceCounterEditor } from "./InvoiceCounterEditor";

interface Props {
  shopId: number;
  isAdmin: boolean;
  disabled?: boolean;
  /** Back-dated bill: the number of the original bill is typed (checked as you type). Null = today's bill (automatic number). */
  backDated: { date: string; label: string; invoiceNo: string; setInvoiceNo: (v: string) => void } | null;
  /** The reason the typed number cannot be saved (null when it can, or while not checked yet). */
  onTypedError: (error: string | null) => void;
}

/**
 * Invoice number on the Counter POS, just above Complete Sale.
 * Today's bill: the next automatic number (given out only when the sale is saved; another counter may take it first).
 * Admin: move the counter forward so the skipped numbers stay free for old bills entered later.
 * Back-dated bill: the typed number is checked as you type, with a suggested free number.
 */
export const PosInvoiceNo = ({ shopId, isAdmin, disabled, backDated, onTypedError }: Props) => {
  const counter = useInvoiceCounter(shopId);
  const [editing, setEditing] = useState(false);

  const [check, setCheck] = useState<InvoiceNoCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const seq = useRef(0);
  const typed = backDated?.invoiceNo.trim() ?? "";
  const day = backDated?.date.slice(0, 10) ?? "";

  // Debounced check of the typed number (and the suggestion for that day). Older answers are ignored.
  useEffect(() => {
    if (!backDated) return;
    const id = ++seq.current;
    const timer = window.setTimeout(async () => {
      setChecking(true);
      try {
        const result = await checkInvoiceNo(shopId, typed, day);
        if (id !== seq.current) return;
        setCheck(result);
        onTypedError(typed && !result.available ? result.message ?? "This invoice number cannot be used." : null);
      } catch (err) {
        if (id !== seq.current) return;
        setCheck(null);
        onTypedError(null); // the server checks again on save
        toast.error(getApiErrorMessage(err, "The invoice number could not be checked."));
      } finally {
        if (id === seq.current) setChecking(false);
      }
    }, typed ? 400 : 0);
    return () => window.clearTimeout(timer);
  }, [shopId, typed, day, !!backDated]); // eslint-disable-line react-hooks/exhaustive-deps

  if (backDated) {
    const status = !typed ? null : checking ? "checking" : check?.available ? "ok" : check ? "bad" : null;
    return (
      <div className="space-y-1">
        <span className="block text-amber-900 font-medium">Invoice No. (original bill) *</span>
        <div className="flex h-10 items-stretch rounded-md border border-amber-400 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-[#9fd3c7]/50">
          <span className="flex items-center px-2.5 bg-amber-100 text-amber-900 text-xs border-r border-amber-300 whitespace-nowrap">{backDated.label}</span>
          <input
            className="min-w-0 flex-1 px-3 font-medium outline-none disabled:opacity-50"
            placeholder={check?.suggestion ? `e.g. ${check.suggestion}` : "e.g. GAL-1042"}
            maxLength={50}
            value={backDated.invoiceNo}
            disabled={disabled}
            onChange={(e) => backDated.setInvoiceNo(e.target.value)}
            aria-label="Invoice number of the back-dated bill"
          />
          {status && (
            <span className="flex items-center px-2">
              {status === "checking" ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                : status === "ok" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                : <XCircle className="h-4 w-4 text-red-600" />}
            </span>
          )}
        </div>
        {status === "bad" && check?.message && <p className="text-xs text-red-700">{check.message}</p>}
        {status === "ok" && <p className="text-xs text-emerald-700">Available.</p>}
        {check?.suggestion && check.suggestion.toLowerCase() !== typed.toLowerCase() && (
          <p className="text-xs text-gray-600">
            Free number after the bills of {backDated.label}:{" "}
            <button type="button" className="font-semibold text-emerald-700 underline disabled:opacity-50" disabled={disabled}
              onClick={() => backDated.setInvoiceNo(check.suggestion!)}>
              Use {check.suggestion}
            </button>
          </p>
        )}
      </div>
    );
  }

  const view = counter.data;
  return (
    <div className="rounded-md border bg-gray-50 px-3 py-2 space-y-1">
      <div className="flex items-start gap-2">
        <Hash className="mt-1 h-4 w-4 shrink-0 text-gray-500" />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-gray-600 whitespace-nowrap">Invoice No. · FY {view?.financialYear ?? "…"}</div>
          <div className="text-lg font-bold leading-tight whitespace-nowrap">{view?.nextInvoiceNo ?? (counter.isLoading ? "…" : "—")}</div>
          <div className="text-xs text-gray-500">Given when the sale is saved</div>
        </div>
        {isAdmin && view && !editing && (
          <Button size="sm" variant="outline" className="shrink-0 bg-white" disabled={disabled}
            onClick={() => setEditing(true)} title="Admin: move the invoice counter forward">
            <Pencil /> Set next no.
          </Button>
        )}
      </div>
      {counter.isError && <p className="text-xs text-amber-700">{getApiErrorMessage(counter.error, "The next invoice number could not be read; it is still given on save.")}</p>}
      {editing && view && (
        <div className="pt-2 border-t">
          <InvoiceCounterEditor view={view} onDone={() => setEditing(false)} />
        </div>
      )}
      {isAdmin && view?.note && view.updatedBy !== "System" && (
        <p className="text-xs text-gray-500">
          {view.note} · {view.updatedBy}{view.updatedAt ? `, ${formatDay(view.updatedAt)}` : ""}
        </p>
      )}
    </div>
  );
};
