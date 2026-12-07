import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, History, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import {
  billDateRate,
  earliestBillDay,
  fetchSuggestedRates,
  formatDay,
  hasGoldLine,
  isoDay,
  rateIdLabels,
  requiredRateIds,
  useSaveDayRates,
  useSetBillDate,
  type PosBillDate,
  type PosCartItem,
  type SuggestedRate,
} from "@/hooks/usePos";

interface Props {
  cartId: string;
  billDate: PosBillDate | null | undefined;
  items: PosCartItem[];
  disabled?: boolean;
}

/** Suggested rates as a rate map (only ids that have a rate), merged over the rates already on the bill. */
const mergeSuggestions = (current: Record<string, number> | undefined, suggestions: SuggestedRate[]) => {
  const rates: Record<string, number> = { ...(current ?? {}) };
  for (const s of suggestions) if (s.rate && s.rate > 0 && !billDateRate({ date: "", rates }, s.currentRateId)) rates[s.currentRateId] = s.rate;
  return rates;
};

const summarize = (suggestions: SuggestedRate[]) => {
  const missing = suggestions.filter((s) => !s.rate).map((s) => s.currentRateId);
  const found = suggestions.length - missing.length;
  if (suggestions.length === 0) return "Add items: their rates of that date will be filled in.";
  return missing.length === 0
    ? `${found} rate${found === 1 ? "" : "s"} of that date filled in — check them below.`
    : `Enter the ${missing.join(", ")} rate${missing.length === 1 ? "" : "s"} of that date below.`;
};

/**
 * Bill date (Admin / Store Manager / Manager), shown just before the scanner: today by default. An earlier date (up to 3 months back) makes
 * this a back-dated bill priced with the rates of that date — pre-filled from rate history or the last invoice.
 */
export const PosBillDateInput = ({ cartId, billDate, items, disabled }: Props) => {
  const setBillDate = useSetBillDate();
  const [loading, setLoading] = useState(false);
  const today = isoDay(new Date());
  const value = billDate?.date ? billDate.date.slice(0, 10) : today;
  const backDated = !!billDate;

  const change = async (day: string) => {
    if (!day || day === value) return;
    setLoading(true);
    try {
      if (day >= today) {
        await setBillDate.mutateAsync({ cartId, date: null });
        toast.success("Bill date is today: live rates.");
        return;
      }
      // Rates of the new date replace the old date's: start from the suggestions only.
      const suggestions = items.length > 0 ? await fetchSuggestedRates(cartId, day) : [];
      await setBillDate.mutateAsync({ cartId, date: day, rates: mergeSuggestions({}, suggestions) });
      toast.info(`Back-dated bill: ${formatDay(day)}. ${summarize(suggestions)}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "The bill date could not be set."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <label
      className={`flex h-11 items-stretch rounded-md border overflow-hidden shrink-0 focus-within:ring-2 focus-within:ring-[#9fd3c7]/50 ${
        backDated ? "border-amber-400 bg-amber-50" : "border-gray-300 bg-white"
      }`}
      title="Bill date: pick an earlier date, up to 3 months back, to key in an old bill"
    >
      <span className={`flex items-center px-2.5 border-r ${backDated ? "bg-amber-100 text-amber-800 border-amber-300" : "bg-gray-100 text-gray-600 border-gray-300"}`}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />}
      </span>
      <input
        type="date"
        className="px-2 text-sm bg-transparent outline-none w-[9.5rem] disabled:opacity-50"
        value={value}
        min={earliestBillDay()}
        max={today}
        disabled={disabled || loading}
        aria-label="Bill date"
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
};

/**
 * Back-dated bill banner + the rate of that date for each metal/diamond purity on the bill. A purity added later is
 * filled in from rate history / the last invoice when possible; the user can correct any rate and Update.
 */
export const PosBillDateRates = ({ cartId, billDate, items, disabled }: Props) => {
  const setBillDate = useSetBillDate();
  const saveDayRates = useSaveDayRates();
  const ids = useMemo(() => requiredRateIds(items), [items]);
  const labels = useMemo(() => rateIdLabels(items), [items]);
  const showGold24K = useMemo(() => hasGoldLine(items), [items]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [rate24K, setRate24K] = useState("");
  const [sources, setSources] = useState<Record<string, string>>({});
  const [sourcesVersion, setSourcesVersion] = useState(0);
  const tried = useRef<Set<string>>(new Set());
  const busy = setBillDate.isPending || saveDayRates.isPending;

  const day = billDate?.date?.slice(0, 10) ?? "";
  const missing = ids.filter((id) => !billDateRate(billDate, id));

  // A purity without a rate (e.g. an item added after the date was set): fetch its suggestion once and save it.
  useEffect(() => {
    if (!billDate || disabled) return;
    const todo = missing.filter((id) => !tried.current.has(`${day}|${id.toUpperCase()}`));
    if (todo.length === 0) return;
    todo.forEach((id) => tried.current.add(`${day}|${id.toUpperCase()}`));
    let cancelled = false;
    (async () => {
      try {
        const suggestions = await fetchSuggestedRates(cartId, day);
        if (cancelled) return;
        setSources((s) => ({ ...s, ...Object.fromEntries(suggestions.map((x) => [x.currentRateId.toUpperCase(), x.sourceDetail ?? ""])) }));
        const useful = suggestions.filter((x) => x.rate && todo.some((id) => id.toUpperCase() === x.currentRateId.toUpperCase()));
        if (useful.length > 0) await setBillDate.mutateAsync({ cartId, date: day, rates: mergeSuggestions(billDate.rates, useful) });
      } catch {
        // The user types the rate instead.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [billDate, day, missing.join("|"), cartId, disabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sources of the rates filled in when the date was picked.
  useEffect(() => {
    if (!day || ids.length === 0) return;
    let cancelled = false;
    fetchSuggestedRates(cartId, day)
      .then((list) => {
        if (!cancelled) setSources(Object.fromEntries(list.map((x) => [x.currentRateId.toUpperCase(), x.sourceDetail ?? ""])));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cartId, day, ids.join("|"), sourcesVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!billDate) return null;

  const label = (id: string) => labels[id.toUpperCase()] ?? id;
  const dirty = Object.entries(edits).some(([id, v]) => v.trim() !== "" && Number(v) !== (billDateRate(billDate, id) ?? 0));

  // Typed rates are saved as day rates of that date for this shop (current rates unchanged) and the bill is repriced.
  const save = async () => {
    const rates: Record<string, number> = {};
    for (const [id, v] of Object.entries(edits)) {
      const n = Number(v);
      if (v.trim() === "" || n === (billDateRate(billDate, id) ?? 0)) continue;
      if (!(n > 0)) {
        toast.error(`Enter a valid ${label(id)} rate.`);
        return;
      }
      rates[id] = n;
    }
    try {
      await saveDayRates.mutateAsync({ cartId, rates });
      setEdits({});
      setSourcesVersion((v) => v + 1);
      toast.success(`Rates saved for ${formatDay(day)} (current rates unchanged).`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "The rates could not be updated."));
    }
  };

  // One 24K rate of that date → every gold purity of that date for this shop (current rates unchanged).
  const save24K = async () => {
    const n = Number(rate24K);
    if (!(n > 0)) {
      toast.error("Enter a valid 24K rate.");
      return;
    }
    try {
      await saveDayRates.mutateAsync({ cartId, rate24K: n });
      setRate24K("");
      setEdits({});
      setSourcesVersion((v) => v + 1);
      toast.success(`24K rate saved for ${formatDay(day)}: all gold purities of that date filled in (current rates unchanged).`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "The 24K rate could not be saved."));
    }
  };
  const clear = async () => {
    try {
      await setBillDate.mutateAsync({ cartId, date: null });
      setEdits({});
      toast.success("Bill date is today: live rates.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "The bill date could not be cleared."));
    }
  };

  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-amber-900">
          <History className="h-4 w-4" />
          <span>
            <b>Back-dated bill · {formatDay(day)}</b> — priced with the rates of that date (making charge as today; Edit Cost can change it).
            Type the original invoice number before completing.
          </span>
        </div>
        <Button type="button" size="sm" variant="outline" className="border-amber-400 bg-white" disabled={disabled || busy} onClick={clear}>
          <RotateCcw /> Back to today
        </Button>
      </div>

      {ids.length === 0 ? (
        <p className="text-amber-800">Add items: the rate of that date is filled in for each purity.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          {showGold24K && (
            <div className="space-y-0.5 pr-3 mr-1 border-r border-amber-300">
              <div className="flex items-stretch gap-2">
                <div className="flex h-9 items-stretch rounded-md border border-amber-400 overflow-hidden bg-white focus-within:ring-2 focus-within:ring-[#9fd3c7]/50">
                  <span className="flex items-center px-2.5 bg-amber-100 text-amber-900 font-semibold border-r border-amber-300">Gold 24K</span>
                  <span className="flex items-center px-2 text-gray-500">₹</span>
                  <input
                    className="w-28 pr-2 text-right bg-transparent outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    placeholder="24K rate"
                    aria-label={`24K gold rate on ${day}`}
                    value={rate24K}
                    disabled={disabled}
                    onChange={(e) => setRate24K(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void save24K();
                      }
                    }}
                  />
                </div>
                <Button type="button" size="sm" className="h-9" disabled={!rate24K.trim() || disabled || busy} onClick={save24K}>
                  {saveDayRates.isPending && <Loader2 className="animate-spin" />} Save for {formatDay(day)}
                </Button>
              </div>
              <p className="text-[11px] text-amber-800/80">Fills every gold purity of that date · current rates unchanged</p>
            </div>
          )}
          {ids.map((id) => {
            const saved = billDateRate(billDate, id);
            const text = edits[id] ?? (saved != null ? String(saved) : "");
            const isMissing = saved == null;
            return (
              <div key={id} className="space-y-0.5">
                <div
                  className={`flex h-9 items-stretch rounded-md border overflow-hidden bg-white focus-within:ring-2 focus-within:ring-[#9fd3c7]/50 ${
                    isMissing ? "border-red-400" : "border-gray-300"
                  }`}
                >
                  <span className="flex items-center px-2.5 bg-gray-100 text-gray-700 font-semibold border-r border-gray-300">{label(id)}</span>
                  <span className="flex items-center px-2 text-gray-500">₹</span>
                  <input
                    className="w-28 pr-2 text-right bg-transparent outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    placeholder="Rate"
                    aria-label={`${label(id)} rate on ${day}`}
                    value={text}
                    disabled={disabled}
                    onChange={(e) => setEdits((x) => ({ ...x, [id]: e.target.value }))}
                  />
                </div>
                <p className={`text-[11px] max-w-[16rem] truncate ${isMissing ? "text-red-600" : "text-amber-800/80"}`} title={sources[id.toUpperCase()] ?? ""}>
                  {isMissing ? "Enter the rate of that date" : sources[id.toUpperCase()] || "Rate of that date"}
                </p>
              </div>
            );
          })}
          <Button
            type="button"
            size="sm"
            className="h-9 mb-4"
            title="Saves the typed rates for that date (this shop) and reprices the bill; current rates are unchanged"
            disabled={!dirty || disabled || busy}
            onClick={save}
          >
            {saveDayRates.isPending && <Loader2 className="animate-spin" />} Update rates
          </Button>
        </div>
      )}
    </div>
  );
};
