import { CalendarClock, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inr } from "@/hooks/usePos";
import type { PaymentCheck } from "./posPayments";

interface Props {
  netPayable: number;
  check: PaymentCheck;
  /** Bill, customer and screen state allow a sale (payment is checked separately). */
  canComplete: boolean;
  blockedReason: string | null;
  completing: boolean;
  onComplete: () => void;
  onAdvance: () => void;
  disabled?: boolean;
  /** Back-dated bill: the original invoice number is typed here (saved as typed) and Advance Order is not offered. */
  backDated?: { label: string; invoiceNo: string; setInvoiceNo: (v: string) => void } | null;
}

/** Complete Sale / Advance Order, kept directly under the Bill Summary so the total and the button are always together. */
export const PosCompletePanel = ({ netPayable, check, canComplete, blockedReason, completing, onComplete, onAdvance, disabled, backDated }: Props) => {
  const ready = canComplete && !check.error && check.remaining === 0 && check.entries.length > 0;
  const message =
    check.error ??
    blockedReason ??
    (check.remaining > 0 ? `${inr(check.remaining)} still due — enter the payment below the items.` : null);

  return (
    <div className="bg-white rounded-lg border shadow-sm p-3 space-y-2 text-sm">
      {backDated && (
        <label className="block space-y-1">
          <span className="text-amber-900 font-medium">Invoice No. (original bill) *</span>
          <div className="flex h-10 items-stretch rounded-md border border-amber-400 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-[#9fd3c7]/50">
            <span className="flex items-center px-2.5 bg-amber-100 text-amber-900 text-xs border-r border-amber-300 whitespace-nowrap">{backDated.label}</span>
            <input
              className="min-w-0 flex-1 px-3 font-medium outline-none disabled:opacity-50"
              placeholder="e.g. GAL-1042"
              maxLength={50}
              value={backDated.invoiceNo}
              disabled={disabled || completing}
              onChange={(e) => backDated.setInvoiceNo(e.target.value)}
              aria-label="Invoice number of the back-dated bill"
            />
          </div>
        </label>
      )}
      {check.change > 0 && !check.error && (
        <div className="flex justify-between text-blue-700">
          <span>Change to return (cash)</span>
          <b>{inr(check.change)}</b>
        </div>
      )}
      {message && <p className={check.error ? "text-red-700" : "text-amber-700"}>{message}</p>}
      <Button className="w-full h-12 text-base" disabled={!ready || completing || disabled} onClick={onComplete}>
        {completing ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Complete Sale {inr(netPayable, 0)}
      </Button>
      {!backDated && (
        <Button variant="secondary" className="w-full" disabled={!canComplete || completing || disabled} onClick={onAdvance}>
          <CalendarClock /> Advance Order instead
        </Button>
      )}
    </div>
  );
};
