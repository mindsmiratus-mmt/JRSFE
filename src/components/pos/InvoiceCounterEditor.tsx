import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import { useSetInvoiceCounter, type InvoiceCounterView } from "@/hooks/usePos";

interface Props {
  view: InvoiceCounterView;
  onDone: () => void;
}

/**
 * Admin: move a shop's invoice counter forward (never back) with a reason. Used on the Counter POS invoice box and on the
 * Admin → Invoice Counter page (same API: PUT InvoiceCounter/{shopId}). The skipped numbers stay free for old bills.
 */
export const InvoiceCounterEditor = ({ view, onDone }: Props) => {
  const setCounter = useSetInvoiceCounter();
  const [next, setNext] = useState(String(view.nextNumber));
  const [reason, setReason] = useState("");

  const save = () => {
    const value = Number(next);
    if (!Number.isInteger(value) || value <= 0) {
      toast.error("Enter the next bill number as a whole number.");
      return;
    }
    setCounter.mutate(
      { shopId: view.shopId, nextNumber: value, reason: reason.trim() },
      {
        onSuccess: (v) => {
          toast.success(`The next bill is now ${v.nextInvoiceNo}.`);
          onDone();
        },
        onError: (err) => toast.error(getApiErrorMessage(err, "The counter could not be changed.")),
      }
    );
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-600">
        FY {view.financialYear} counter (each financial year has its own, starting at 1 on 1 April). Move it forward (never
        back); the numbers you skip stay free for old bills — enter them with a past bill date.
      </p>
      <label className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-gray-600">Next bill no.</span>
        <span className="text-gray-500">{view.shopCode}-</span>
        <input type="number" min={view.nextNumber} step={1} value={next} onChange={(e) => setNext(e.target.value)}
          className="h-8 w-28 rounded-md border px-2" aria-label="Next bill number" />
      </label>
      <label className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-gray-600">Reason *</span>
        <input value={reason} maxLength={150} onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. paper bills 10–23 Nov" className="h-8 min-w-0 flex-1 rounded-md border px-2" aria-label="Reason" />
      </label>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDone} disabled={setCounter.isPending}>Cancel</Button>
        <Button size="sm" onClick={save} disabled={setCounter.isPending || !reason.trim()}>
          {setCounter.isPending && <Loader2 className="animate-spin" />} Save
        </Button>
      </div>
    </div>
  );
};
