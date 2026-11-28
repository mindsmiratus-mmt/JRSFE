// Sale Approval: stock waiting to become Available for sale (Stock → New, Excel import, legacy import, and any older
// receipt item that is still pending). Receive Stock approves its own items when the receipt is saved.
//
// Every pending row is loaded once (one fast server query) and filtered, sorted and selected in the browser; no paging.
// Approve sends only stock-entry ids: the server reads quantity, tag and weight from the stock rows, approves each item
// once and returns anything it skipped with the reason.
import { useState, useMemo, useRef, useDeferredValue, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { isAxiosError } from "axios";
import { CheckCircle, FileText, Loader2, RotateCcw, Search, Trash2, ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { formatWeight } from "@/utils/number";
import { getModulePermissions } from "@/utils/permission";
import { useAllCategory, getCategoryFilterNames } from "@/hooks/useCategory";
import { DateInput } from "@/components/ui/DatePicker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  useStockNotInAvailability,
  useApproveSaleItems,
  SALE_APPROVAL_MODULE,
  type PendingSaleApprovalItem,
  type SaleApprovalResult,
} from "@/hooks/useSaleItemAvailability";
import { useAuth } from "@/contexts/AuthContext";
import { useDeletePendingStock, type PendingStockDeleteResult } from "@/hooks/useStockEntry";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const ALL = "all";
/** Rows drawn at a time; "Show more" adds the next batch. Filtering, totals and Select all cover every row. */
const CHUNK = 500;

const errorMessage = (error: unknown, fallback: string) =>
  (isAxiosError(error) ? (error.response?.data as { message?: string } | undefined)?.message : undefined) || fallback;

export const SaleItemAvailability = () => {
  const { permissions, user } = useAuth();
  // Same module as the sidebar entry, so the menu and the page always agree.
  const { hasRead, hasUpdate, hasDelete } = getModulePermissions(permissions, user, SALE_APPROVAL_MODULE);
  const canSelect = hasUpdate || hasDelete;

  const { data: items = [], isLoading, isError } = useStockNotInAvailability();
  const { data: categories = [] } = useAllCategory();
  const approveMutation = useApproveSaleItems();
  const deletePendingMutation = useDeletePendingStock();

  // Filters apply as you type or pick; the search is deferred so typing stays smooth on long lists.
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [category, setCategory] = useState("");
  const [vendor, setVendor] = useState("");
  const [metal, setMetal] = useState("");
  const [mode, setMode] = useState("");
  const [fromDate, setFromDate] = useState<string | null>(null);
  const [toDate, setToDate] = useState<string | null>(null);
  const [newestFirst, setNewestFirst] = useState(true);
  const [shown, setShown] = useState(CHUNK);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [approvingIds, setApprovingIds] = useState<Set<string>>(new Set());
  const [approveResult, setApproveResult] = useState<SaleApprovalResult | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteResult, setDeleteResult] = useState<PendingStockDeleteResult | null>(null);
  // Synchronous guard: the confirm button stays clickable while the dialog animates closed.
  const deleteInFlightRef = useRef(false);

  // Receipt filter: opened from a purchase receipt as ?receipt=<id>&receiptNo=<no>.
  const [searchParams, setSearchParams] = useSearchParams();
  const receiptFilter = Number(searchParams.get("receipt")) || null;
  const receiptFilterLabel = searchParams.get("receiptNo") || (receiptFilter ? `Receipt #${receiptFilter}` : "");
  const clearReceiptFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("receipt");
    next.delete("receiptNo");
    setSearchParams(next, { replace: true });
  };

  // Filter choices from the pending rows themselves, so every option has at least one item.
  const options = useMemo(() => {
    const vendors = new Map<string, string>();
    const metals = new Set<string>();
    const modes = new Set<string>();
    for (const i of items) {
      if (i.vendorId != null) vendors.set(String(i.vendorId), i.vendorName || `Vendor ${i.vendorId}`);
      if (i.metal) metals.add(i.metal);
      if (i.modeOfStock) modes.add(i.modeOfStock);
    }
    return {
      vendors: [...vendors].sort((a, b) => a[1].localeCompare(b[1])),
      metals: [...metals].sort(),
      modes: [...modes].sort(),
    };
  }, [items]);

  const categoryNames = useMemo(
    () => (category ? new Set(getCategoryFilterNames(categories, category)) : null),
    [category, categories]
  );

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const from = fromDate ? new Date(fromDate).getTime() : null;
    const to = toDate ? new Date(toDate).setHours(23, 59, 59, 999) : null;
    return items
      .filter((i) => {
        if (receiptFilter && i.purchaseReceiptId !== receiptFilter) return false;
        if (categoryNames && !categoryNames.has(i.category)) return false;
        if (vendor && String(i.vendorId ?? "") !== vendor) return false;
        if (metal && i.metal !== metal) return false;
        if (mode && i.modeOfStock !== mode) return false;
        const t = new Date(i.createDate).getTime();
        if (from != null && t < from) return false;
        if (to != null && t > to) return false;
        if (q) {
          const hay = `${i.tagNumber} ${i.itemId} ${i.itemName} ${i.category} ${i.brand ?? ""} ${i.huid ?? ""} ${i.receiptNo ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const d = new Date(a.createDate).getTime() - new Date(b.createDate).getTime();
        return newestFirst ? -d : d;
      });
  }, [items, receiptFilter, categoryNames, vendor, metal, mode, fromDate, toDate, deferredSearch, newestFirst]);

  const visible = useMemo(() => filtered.slice(0, shown), [filtered, shown]);

  const totals = useMemo(() => {
    const t = { qty: 0, gross: 0, net: 0, pure: 0, dia: 0 };
    for (const i of filtered) {
      t.qty += i.quantity || 0;
      t.gross += i.grossWeight || 0;
      t.net += i.netWeight || 0;
      t.pure += i.pureWeight || 0;
      t.dia += i.diamondCarat || 0;
    }
    return t;
  }, [filtered]);

  // Selection is kept only for rows that are still pending (approved or deleted rows drop out on refetch).
  const pendingIds = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  const selectedIds = useMemo(() => [...selected].filter((id) => pendingIds.has(id)), [selected, pendingIds]);
  const selectedRows = useMemo(() => items.filter((i) => selected.has(i.id)), [items, selected]);
  const allFilteredSelected = filtered.length > 0 && filtered.every((i) => selected.has(i.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAllFiltered = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) filtered.forEach((i) => next.delete(i.id));
      else filtered.forEach((i) => next.add(i.id));
      return next;
    });

  const hasFilters = !!(search || category || vendor || metal || mode || fromDate || toDate);
  const resetFilters = () => {
    setSearch("");
    setCategory("");
    setVendor("");
    setMetal("");
    setMode("");
    setFromDate(null);
    setToDate(null);
    setShown(CHUNK);
  };

  const approve = (ids: string[]) => {
    if (ids.length === 0) return;
    setApprovingIds((prev) => new Set([...prev, ...ids]));
    approveMutation.mutate(ids, {
      onSuccess: (result) => {
        setSelected((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        });
        const n = result.approved.length;
        if (result.skipped.length === 0) toast.success(`${n} item(s) approved for sale`);
        else setApproveResult(result);
      },
      onError: (error) => toast.error(errorMessage(error, "Failed to approve. Nothing was approved.")),
      onSettled: () =>
        setApprovingIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        }),
    });
  };

  const receiptPendingIds = useMemo(
    () => (receiptFilter ? items.filter((i) => i.purchaseReceiptId === receiptFilter).map((i) => i.id) : []),
    [items, receiptFilter]
  );

  const websiteSelectedCount = selectedRows.filter((i) => i.showOnWebsite).length;

  const handleDeleteConfirmed = () => {
    setDeleteConfirmOpen(false);
    if (deleteInFlightRef.current) return;
    deleteInFlightRef.current = true;
    deletePendingMutation.mutate(selectedIds, {
      onSuccess: (result) => {
        setSelected(new Set());
        setDeleteResult(result);
        if (result.blocked.length === 0) toast.success(`${result.deleted.length} pending item(s) deleted`);
      },
      onError: (error) => toast.error(errorMessage(error, "Failed to delete items. Nothing was deleted.")),
      onSettled: () => {
        deleteInFlightRef.current = false;
      },
    });
  };

  if (!hasRead) {
    return (
      <div className="flex h-[50vh] items-center justify-center p-6">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-800">Access Denied</h2>
          <p className="mt-2 text-gray-600">You do not have permission to view sale approvals.</p>
        </div>
      </div>
    );
  }

  const busy = approveMutation.isPending;

  return (
    <div className="space-y-3 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FileText className="w-6 h-6 text-[#b08d28]" />
            Sale Approval
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Items from Stock → New and Excel import wait here. Receive Stock approves its items when the receipt is saved.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasUpdate && (
            <Button
              size="sm"
              onClick={() => approve(selectedIds)}
              disabled={selectedIds.length === 0 || busy}
              className="bg-green-600 hover:bg-green-700"
            >
              {busy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <CheckCircle className="w-4 h-4 mr-1.5" />}
              Approve selected{selectedIds.length > 0 && ` (${selectedIds.length})`}
            </Button>
          )}
          {hasDelete && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setDeleteConfirmOpen(true)}
              disabled={selectedIds.length === 0 || deletePendingMutation.isPending}
            >
              {deletePendingMutation.isPending ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Trash2 className="w-4 h-4 mr-1.5" />}
              Delete{selectedIds.length > 0 && ` (${selectedIds.length})`}
            </Button>
          )}
        </div>
      </div>

      {/* Receipt filter: approve the whole receipt at once */}
      {receiptFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-yellow-200 bg-yellow-50 px-3 py-2 text-sm">
          <span>
            Showing pending items of <b>{receiptFilterLabel}</b> ({receiptPendingIds.length})
            <button type="button" onClick={clearReceiptFilter} className="ml-2 text-yellow-900 underline">
              show all
            </button>
          </span>
          {hasUpdate && receiptPendingIds.length > 0 && (
            <Button size="sm" className="bg-green-600 hover:bg-green-700" disabled={busy} onClick={() => approve(receiptPendingIds)}>
              <CheckCircle className="w-4 h-4 mr-1.5" />
              Approve all {receiptPendingIds.length} item(s) of {receiptFilterLabel}
            </Button>
          )}
        </div>
      )}

      {/* Filters: one compact row, applied instantly */}
      <div className="flex flex-wrap items-end gap-2 rounded-md border bg-white p-3">
        <div className="relative min-w-[200px] flex-[2]">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setShown(CHUNK);
            }}
            placeholder="Tag, item, HUID, receipt…"
            className="h-9 pl-8"
          />
        </div>
        <FilterSelect label="Category" value={category} onChange={setCategory} allLabel="All categories">
          {categories
            .filter((c) => c?.categoryName?.trim())
            .map((c) => (
              <SelectItem key={c.id} value={c.categoryName} className={c.parentId != null ? "pl-6" : undefined}>
                {c.categoryName}
              </SelectItem>
            ))}
        </FilterSelect>
        <FilterSelect label="Vendor" value={vendor} onChange={setVendor} allLabel="All vendors">
          {options.vendors.map(([id, name]) => (
            <SelectItem key={id} value={id}>{name}</SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect label="Metal" value={metal} onChange={setMetal} allLabel="All metals">
          {options.metals.map((m) => (
            <SelectItem key={m} value={m}>{m}</SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect label="Mode" value={mode} onChange={setMode} allLabel="All modes">
          {options.modes.map((m) => (
            <SelectItem key={m} value={m}>{m}</SelectItem>
          ))}
        </FilterSelect>
        <div className="min-w-[120px] flex-1 space-y-1">
          <label className="text-xs font-medium text-gray-600">From</label>
          <DateInput value={fromDate || ""} onValueChange={setFromDate} placeholder="Start" max={toDate || undefined} className="h-9 w-full" />
        </div>
        <div className="min-w-[120px] flex-1 space-y-1">
          <label className="text-xs font-medium text-gray-600">To</label>
          <DateInput value={toDate || ""} onValueChange={setToDate} placeholder="End" min={fromDate || undefined} className="h-9 w-full" />
        </div>
        <Button variant="outline" size="sm" className="h-9" onClick={resetFilters} disabled={!hasFilters}>
          <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
          Reset
        </Button>
      </div>

      {/* Totals of every filtered row */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-md border bg-white px-3 py-2 text-sm">
        <span>
          <b>{filtered.length}</b> {filtered.length === items.length ? "pending" : `of ${items.length} pending`}
        </span>
        <span>Qty <b>{totals.qty}</b></span>
        <span>Gross <b>{formatWeight(totals.gross)}</b> g</span>
        <span>Net <b>{formatWeight(totals.net)}</b> g</span>
        <span>Pure <b>{formatWeight(totals.pure)}</b> g</span>
        <span>Diamond <b>{formatWeight(totals.dia)}</b> ct</span>
        {selectedIds.length > 0 && (
          <span className="ml-auto text-green-700">
            {selectedIds.length} selected
            <button type="button" className="ml-2 underline" onClick={() => setSelected(new Set())}>clear</button>
          </span>
        )}
      </div>

      {/* Table */}
      <div className="overflow-auto rounded-md border bg-white max-h-[calc(100vh-300px)]">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-gray-50 text-left text-xs text-gray-600">
            <tr className="border-b">
              {canSelect && (
                <th className="w-8 px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label="Select all filtered items"
                    title="Select all filtered items"
                    checked={allFilteredSelected}
                    onChange={toggleAllFiltered}
                    disabled={filtered.length === 0}
                  />
                </th>
              )}
              <th className="px-2 py-2">Tag</th>
              <th className="px-2 py-2">Item</th>
              <th className="px-2 py-2">Metal / KT</th>
              <th className="px-2 py-2 text-right">Qty</th>
              <th className="px-2 py-2 text-right">Gross</th>
              <th className="px-2 py-2 text-right">Net</th>
              <th className="px-2 py-2 text-right">Pure</th>
              <th className="px-2 py-2 text-right">Dia ct</th>
              <th className="px-2 py-2">Mode</th>
              <th className="px-2 py-2">Shop</th>
              <th className="px-2 py-2">
                <button type="button" className="inline-flex items-center gap-1" onClick={() => setNewestFirst((v) => !v)}>
                  Added <ArrowUpDown className="h-3 w-3" />
                  <span className="font-normal">{newestFirst ? "(newest)" : "(oldest)"}</span>
                </button>
              </th>
              {hasUpdate && <th className="px-2 py-2" />}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={13} className="py-10 text-center text-gray-500">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td colSpan={13} className="py-10 text-center text-red-600">Could not load pending items.</td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={13} className="py-10 text-center text-gray-500">
                  {items.length === 0 ? "Nothing is waiting for approval." : "No items match the filters."}
                </td>
              </tr>
            ) : (
              visible.map((i: PendingSaleApprovalItem) => {
                const isSel = selected.has(i.id);
                const approving = approvingIds.has(i.id);
                return (
                  <tr
                    key={i.id}
                    className={`border-b last:border-0 ${isSel ? "bg-green-50" : "hover:bg-gray-50"} ${canSelect ? "cursor-pointer" : ""}`}
                    onClick={() => canSelect && toggle(i.id)}
                  >
                    {canSelect && (
                      <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${i.tagNumber}`} checked={isSel} onChange={() => toggle(i.id)} />
                      </td>
                    )}
                    <td className="px-2 py-1.5 font-medium whitespace-nowrap">
                      {i.tagNumber}
                      {i.isBulkItem && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">bulk</span>}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="leading-tight">{i.itemName}</div>
                      <div className="text-xs text-gray-500 leading-tight">
                        {[i.category, i.brand].filter(Boolean).join(" · ")}
                        {i.huid ? ` · HUID ${i.huid}` : ""}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {i.metal} {i.caratOrKT}
                    </td>
                    <td className="px-2 py-1.5 text-right">{i.quantity}</td>
                    <td className="px-2 py-1.5 text-right">{formatWeight(i.grossWeight)}</td>
                    <td className="px-2 py-1.5 text-right">{formatWeight(i.netWeight)}</td>
                    <td className="px-2 py-1.5 text-right">{formatWeight(i.pureWeight)}</td>
                    <td className="px-2 py-1.5 text-right">{i.diamondCarat > 0 ? formatWeight(i.diamondCarat) : "–"}</td>
                    <td className="px-2 py-1.5 text-xs">
                      {i.modeOfStock || "–"}
                      {i.receiptNo && <div className="text-gray-500">{i.receiptNo}</div>}
                    </td>
                    <td className="px-2 py-1.5 text-xs">{i.shopName ?? i.shopId}</td>
                    <td className="px-2 py-1.5 text-xs whitespace-nowrap">
                      {format(new Date(i.createDate), "dd MMM yyyy")}
                      {i.createdBy && <div className="text-gray-500">{i.createdBy}</div>}
                    </td>
                    {hasUpdate && (
                      <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs border-green-600 text-green-700 hover:bg-green-50"
                          disabled={approving || busy}
                          onClick={() => approve([i.id])}
                        >
                          {approving ? <Loader2 className="h-3 w-3 animate-spin" /> : "Approve"}
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        {filtered.length > visible.length && (
          <div className="flex items-center justify-center gap-3 border-t p-2 text-sm text-gray-600">
            Showing {visible.length} of {filtered.length}
            <Button size="sm" variant="outline" onClick={() => setShown((n) => n + CHUNK)}>
              Show {Math.min(CHUNK, filtered.length - visible.length)} more
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShown(filtered.length)}>
              Show all
            </Button>
          </div>
        )}
      </div>

      {/* Approve result: shown only when something was skipped */}
      <Dialog open={!!approveResult} onOpenChange={(open) => !open && setApproveResult(null)}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Approval result</DialogTitle>
            <DialogDescription>
              Approved {approveResult?.approved.length ?? 0} item(s); {approveResult?.skipped.length ?? 0} row(s) not approved.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-[60vh] overflow-y-auto space-y-1 text-sm">
            {approveResult?.skipped.map((s) => (
              <li key={s.id} className="text-red-700">
                <span className="font-medium">{s.tagNumber || s.itemId || s.id}:</span> {s.reason}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" onClick={() => setApproveResult(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteConfirmOpen}
        title={`Delete ${selectedIds.length} pending item(s)?`}
        message={
          "Only entries that are still pending approval and not used anywhere else are deleted; any others are skipped with the reason. " +
          "Purchase-batch history of bulk items is kept (marked void), not deleted." +
          (websiteSelectedCount > 0
            ? ` ${websiteSelectedCount} selected item(s) are marked Show on website and may already be published on VedaGold. ` +
              "Deleting them here does not remove them from the website — archive them in VedaGold Admin."
            : "")
        }
        confirmText="Delete"
        variant="destructive"
        onConfirm={handleDeleteConfirmed}
        onCancel={() => setDeleteConfirmOpen(false)}
      />

      <Dialog open={!!deleteResult} onOpenChange={(open) => !open && setDeleteResult(null)}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Delete result</DialogTitle>
            <DialogDescription>
              Deleted {deleteResult?.deleted.length ?? 0}, not deleted {deleteResult?.blocked.length ?? 0}.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto space-y-3 text-sm">
            {(deleteResult?.deleted.some((row) => row.showOnWebsite) ?? false) && (
              <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-800">
                Deleted item(s){" "}
                {deleteResult!.deleted.filter((row) => row.showOnWebsite).map((row) => row.tagNumber).join(", ")} were marked
                Show on website. If they were already synced, archive them in VedaGold Admin; deleting here does not remove them there.
              </p>
            )}
            {(deleteResult?.deleted.some((row) => row.voidedBatches > 0) ?? false) && (
              <p className="text-gray-600">Purchase-batch records of deleted bulk items were kept and marked void.</p>
            )}
            {(deleteResult?.blocked.length ?? 0) > 0 && (
              <div>
                <p className="font-medium text-gray-700 mb-1">Not deleted</p>
                <ul className="space-y-1">
                  {deleteResult!.blocked.map((row) => (
                    <li key={row.id} className="text-red-700">
                      <span className="font-medium">{row.tagNumber || row.itemId || row.id}:</span> {row.reasons.join(" ")}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => setDeleteResult(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/** A labelled filter dropdown where "" means all. */
const FilterSelect = ({
  label,
  value,
  onChange,
  allLabel,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  allLabel: string;
  children: ReactNode;
}) => (
  <div className="min-w-[130px] flex-1 space-y-1">
    <label className="text-xs font-medium text-gray-600">{label}</label>
    <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? "" : v)}>
      <SelectTrigger className="h-9 w-full">
        <SelectValue placeholder={allLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {children}
      </SelectContent>
    </Select>
  </div>
);
