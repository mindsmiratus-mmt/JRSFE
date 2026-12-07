// pages/InvoiceCounter.tsx — Admin: each shop's automatic invoice number counter (one per financial year).
// Same API and rules as the "Set next no." button on the Counter POS: GET / PUT api/InvoiceCounter/{shopId}.
// Forward only, reason required; the skipped numbers stay free for old bills entered with a past bill date.
import { useState } from "react";
import { Hash, Loader2, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/PageHeader";
import { InvoiceCounterEditor } from "@/components/pos/InvoiceCounterEditor";
import { useAuth } from "@/contexts/AuthContext";
import { useAllShops, type Shop } from "@/hooks/useShop";
import { formatDay, useInvoiceCounter } from "@/hooks/usePos";
import { getApiErrorMessage } from "@/utils/formInput";
import { getModulePermissions } from "@/utils/permission";

export const InvoiceCounter = () => {
  const { permissions, user } = useAuth();
  const { isAdmin } = getModulePermissions(permissions, user, "Invoice Counter");
  const { data: shops = [], isLoading, isError } = useAllShops();

  if (!isAdmin) {
    return <div className="p-6 text-gray-600">The invoice counter can only be changed by an administrator.</div>;
  }

  return (
    <div className="min-h-full bg-gray-50">
      <PageHeader
        fullWidth
        title="Invoice Counter"
        subtitle="The next automatic invoice number of each shop. Move it forward to keep numbers free for paper bills entered later."
        icon={<Hash className="w-7 h-7 text-[#b08d28]" />}
      />
      <div className="w-full p-4 sm:p-6 space-y-3 max-w-4xl">
        {isLoading ? (
          <div className="flex items-center gap-2 text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading shops…</div>
        ) : isError ? (
          <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">Shops could not be loaded.</div>
        ) : shops.length === 0 ? (
          <div className="text-gray-600">No shops.</div>
        ) : (
          shops.map((s) => <ShopCounterRow key={s.id} shop={s} />)
        )}
        <p className="text-xs text-gray-500">
          Each financial year has its own counter, starting at 1 on 1 April. A number is given out only when a bill is saved;
          a deleted invoice never gives its number back.
        </p>
      </div>
    </div>
  );
};

const ShopCounterRow = ({ shop }: { shop: Shop }) => {
  const counter = useInvoiceCounter(shop.id);
  const [editing, setEditing] = useState(false);
  const view = counter.data;

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-[12rem] flex-1">
          <div className="font-semibold text-gray-900">{shop.name}</div>
          {view && <div className="text-xs text-gray-500">FY {view.financialYear} · last bill {view.lastNumber > 0 ? `${view.shopCode}-${view.lastNumber}` : "none yet"}</div>}
        </div>
        <div className="text-right">
          <div className="text-xs text-gray-500">Next invoice no.</div>
          <div className="text-lg font-bold">{view?.nextInvoiceNo ?? (counter.isLoading ? "…" : "—")}</div>
        </div>
        {view && !editing && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil /> Set next no.
          </Button>
        )}
      </div>
      {counter.isError && (
        <p className="text-xs text-amber-700">{getApiErrorMessage(counter.error, "The counter of this shop could not be read.")}</p>
      )}
      {view?.note && (
        <p className="text-xs text-gray-500">
          Last change: {view.note} · {view.updatedBy}{view.updatedAt ? `, ${formatDay(view.updatedAt)}` : ""}
        </p>
      )}
      {editing && view && (
        <div className="border-t pt-3">
          <InvoiceCounterEditor view={view} onDone={() => setEditing(false)} />
        </div>
      )}
    </div>
  );
};
