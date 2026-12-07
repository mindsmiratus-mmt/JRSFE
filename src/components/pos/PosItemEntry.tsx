import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { Camera, Loader2, ScanBarcode, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BarcodeScanner } from "@/components/ui/BarcodeScanner";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import { lookupSaleItem, searchSaleItems, type AddPosItemPayload, type PosSaleItem } from "@/hooks/usePos";

export interface PosItemEntryHandle {
  focus: () => void;
}

interface Props {
  shopId: number;
  disabled?: boolean;
  /** Item ids already on the bill (single pieces cannot be added twice). */
  itemIdsOnBill: number[];
  adding: boolean;
  onAdd: (item: AddPosItemPayload, label: string) => Promise<boolean>;
  /** Shown before the scan box on the same line (the bill date, for back-date roles). */
  prefix?: ReactNode;
}

const emptyBulk = { gross: "", net: "", carat: "", stone: "" };

/** Scan or type a tag (Enter = exact tag), or search by tag / item name. A bulk item asks for the weighed piece first. */
export const PosItemEntry = forwardRef<PosItemEntryHandle, Props>(({ shopId, disabled, itemIdsOnBill, adding, onAdd, prefix }, ref) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [results, setResults] = useState<PosSaleItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [bulkItem, setBulkItem] = useState<PosSaleItem | null>(null);
  const [bulk, setBulk] = useState(emptyBulk);
  const searchSeq = useRef(0);

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }));

  useEffect(() => {
    if (!disabled) inputRef.current?.focus();
  }, [disabled]);

  // Search as the cashier types (≥ 2 characters), debounced; a scanner's Enter goes to the exact lookup instead.
  useEffect(() => {
    const q = text.trim();
    if (q.length < 2 || disabled) {
      setResults([]);
      return;
    }
    const seq = ++searchSeq.current;
    const t = window.setTimeout(async () => {
      setSearching(true);
      try {
        const rows = await searchSaleItems(q, shopId);
        if (seq === searchSeq.current) setResults(rows);
      } catch {
        if (seq === searchSeq.current) setResults([]);
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [text, shopId, disabled]);

  const reset = () => {
    searchSeq.current++;
    setText("");
    setResults([]);
    setError(null);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const choose = async (item: PosSaleItem) => {
    setError(null);
    if (item.isBulkItem) {
      setBulkItem(item);
      setBulk(emptyBulk);
      return;
    }
    if (itemIdsOnBill.includes(item.itemId)) {
      setError(`${item.tagNumber} is already on this bill.`);
      return;
    }
    const ok = await onAdd({ itemId: item.itemId, quantity: 1 }, `${item.tagNumber} ${item.itemName}`);
    if (ok) reset();
  };

  const lookupExact = async (raw: string) => {
    const tag = raw.trim();
    if (!tag) return;
    // The type-ahead list already has this exact tag: add it straight away (adding re-checks availability on the server).
    const known = results.find((r) => r.tagNumber.trim().toUpperCase() === tag.toUpperCase());
    searchSeq.current++; // a search still in flight must not reopen the list
    setSearching(false);
    if (known) {
      setLooking(true);
      try {
        await choose(known);
      } finally {
        setLooking(false);
      }
      return;
    }
    setLooking(true);
    setError(null);
    try {
      const item = await lookupSaleItem(tag, shopId);
      await choose(item);
    } catch (err) {
      setError(getApiErrorMessage(err, `Tag "${tag}" was not found.`));
    } finally {
      setLooking(false);
    }
  };

  const addBulk = async () => {
    if (!bulkItem) return;
    const gross = Number(bulk.gross);
    const net = Number(bulk.net);
    if (!(gross > 0) || !(net > 0) || net > gross) {
      toast.error("Enter the piece's gross and net weight (net cannot be more than gross).");
      return;
    }
    const ok = await onAdd(
      {
        itemId: bulkItem.itemId,
        quantity: 1,
        bulkGrossWeight: gross,
        bulkNetWeight: net,
        bulkDiamondCarat: Number(bulk.carat) || undefined,
        bulkStoneWeight: Number(bulk.stone) || undefined,
      },
      `${bulkItem.tagNumber} ${bulkItem.itemName}`
    );
    if (ok) {
      setBulkItem(null);
      reset();
    }
  };

  const busy = looking || adding;

  return (
    <div className="bg-white rounded-lg border shadow-sm p-3">
      <div className="flex gap-2">
        {prefix}
        <div className="relative flex-1">
          <ScanBarcode className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
          <Input
            ref={inputRef}
            value={text}
            disabled={disabled || busy}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                lookupExact(text);
              } else if (e.key === "Escape") {
                reset();
              }
            }}
            placeholder="Scan or type a tag and press Enter — or type to search by tag / item name"
            className="pl-10 h-11 text-base"
            autoComplete="off"
          />
          {(searching || busy) && (
            <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-gray-400" />
          )}
        </div>
        <Button type="button" variant="outline" className="h-11" disabled={disabled || busy} onClick={() => lookupExact(text)}>
          <Search /> Add
        </Button>
        <Button type="button" variant="outline" className="h-11" disabled={disabled || busy} onClick={() => setCameraOpen(true)} title="Scan with camera">
          <Camera />
        </Button>
      </div>

      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

      {results.length > 0 && (
        <ul className="mt-2 max-h-64 overflow-auto divide-y border rounded-md">
          {results.map((r) => {
            const onBill = !r.isBulkItem && itemIdsOnBill.includes(r.itemId);
            return (
              <li key={r.id}>
                <button
                  type="button"
                  disabled={busy || onBill}
                  onClick={() => choose(r)}
                  className="w-full text-left px-3 py-2 hover:bg-amber-50 disabled:opacity-50 flex items-center justify-between gap-3"
                >
                  <span>
                    <span className="font-mono font-semibold text-gray-900">{r.tagNumber}</span>
                    <span className="ml-2 text-gray-700">{r.itemName}</span>
                    {r.category && <span className="ml-2 text-xs text-gray-400">{r.category}</span>}
                  </span>
                  <span className="text-xs text-gray-500">
                    {onBill ? "On the bill" : r.isBulkItem ? `Bulk · ${r.remainingWeight ?? "-"} g left` : "Add"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <BarcodeScanner
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onScan={(code) => {
          setCameraOpen(false);
          setText(code);
          lookupExact(code);
        }}
      />

      <Dialog open={!!bulkItem} onOpenChange={(o) => !o && setBulkItem(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Weigh the piece — {bulkItem?.tagNumber} {bulkItem?.itemName}
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {([
              ["gross", "Gross weight (g) *"],
              ["net", "Net weight (g) *"],
              ["carat", "Diamond carat"],
              ["stone", "Stone weight (g)"],
            ] as const).map(([key, label]) => (
              <label key={key} className="text-sm text-gray-700 space-y-1">
                <span>{label}</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.001"
                  value={bulk[key]}
                  onChange={(e) => setBulk((b) => ({ ...b, [key]: e.target.value }))}
                  autoFocus={key === "gross"}
                />
              </label>
            ))}
          </div>
          {bulkItem?.remainingWeight != null && (
            <p className="text-xs text-gray-500">Remaining in stock: {bulkItem.remainingWeight} g</p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBulkItem(null)}>
              Cancel
            </Button>
            <Button onClick={addBulk} disabled={adding}>
              {adding && <Loader2 className="animate-spin" />} Add to bill
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
});
PosItemEntry.displayName = "PosItemEntry";
