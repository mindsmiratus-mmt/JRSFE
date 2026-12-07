import { useEffect, useState } from "react";
import { Loader2, UserPlus, UserRound, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import api from "@/lib/axios";
import { useCreateCustomer, useCustomers, type Customer, type PaginatedResponse } from "@/hooks/useCustomer";
import { useWalletByCustomerId } from "@/hooks/useWallet";
import { isCashCustomer } from "./posPayments";
import { inr } from "@/hooks/usePos";

const httpStatus = (err: unknown) => (err as { response?: { status?: number } } | null)?.response?.status;

export interface PosCustomer {
  id: number;
  name: string;
  phone: string;
}

interface Props {
  customer: PosCustomer | null;
  onChange: (c: PosCustomer | null) => void;
  disabled?: boolean;
  /** Cash Customer bill: optional buyer name (printed on the invoice). */
  buyerName: string;
  onBuyerNameChange: (v: string) => void;
}

const useDebounced = (value: string, ms: number) => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
};

/** Customer for the bill: search by name / mobile (server side), quick add, or Cash Customer for an anonymous sale. */
export const PosCustomerPanel = ({ customer, onChange, disabled, buyerName, onBuyerNameChange }: Props) => {
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  const keyword = useDebounced(query.trim(), 300);
  const search = useCustomers({ keyword, page: 1, pageSize: 8 });
  const results: Customer[] = keyword.length >= 2 ? search.data?.data ?? [] : [];
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const create = useCreateCustomer();
  const wallet = useWalletByCustomerId(customer?.id ?? null);
  const [findingCash, setFindingCash] = useState(false);

  const pick = (c: Customer) => {
    onChange({ id: c.id, name: c.name, phone: c.phone });
    setQuery("");
    setAdding(false);
  };

  const pickCashCustomer = async () => {
    setFindingCash(true);
    try {
      const data = await qc.fetchQuery<PaginatedResponse<Customer>>({
        queryKey: ["customers", { page: 1, pageSize: 10, keyword: "Cash Customer", fromDate: null, toDate: null }],
        queryFn: async () =>
          (await api.get<PaginatedResponse<Customer>>("/Customer", { params: { page: 1, pageSize: 10, keyword: "Cash Customer" } })).data,
      });
      const match = (data?.data ?? []).find((c) => c.name?.trim().toLowerCase() === "cash customer");
      if (match) pick(match);
      else toast.error("No customer named \"Cash Customer\" was found. Add one, or select the buyer.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Customers could not be searched."));
    } finally {
      setFindingCash(false);
    }
  };

  const addCustomer = () => {
    const name = newName.trim();
    const phone = newPhone.trim();
    if (!name || !/^\d{10}$/.test(phone)) {
      toast.error("Enter the customer's name and a 10-digit mobile number.");
      return;
    }
    create.mutate({ name, phone, isActive: true } as unknown as Parameters<typeof create.mutate>[0], {
      onSuccess: (data) => {
        toast.success(data.referralCode ? `Customer added. Referral code: ${data.referralCode}` : "Customer added.");
        onChange({ id: data.id, name, phone });
        setAdding(false);
        setNewName("");
        setNewPhone("");
      },
      onError: (err) => {
        if (httpStatus(err) === 409) {
          toast.warning("This mobile number is already registered. Search for it above and select that customer.");
          setQuery(phone);
          setAdding(false);
          return;
        }
        toast.error(getApiErrorMessage(err, "The customer could not be added."));
      },
    });
  };

  if (customer) {
    const w = wallet.data;
    return (
      <div className="bg-white rounded-lg border shadow-sm p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserRound className="h-5 w-5 text-[#3d5f55]" />
            <div>
              <div className="font-semibold text-gray-900">{customer.name}</div>
              <div className="text-sm text-gray-500">{customer.phone}</div>
            </div>
          </div>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(null)} title="Change customer">
            <X />
          </Button>
        </div>
        {w && ((w.rewardBalance ?? 0) > 0 || (w.returnBalance ?? 0) > 0) && (
          <div className="mt-2 text-xs text-gray-600 flex gap-4">
            {(w.rewardBalance ?? 0) > 0 && <span>Reward: {inr(w.rewardBalance)}</span>}
            {(w.returnBalance ?? 0) > 0 && <span>Return balance: {inr(w.returnBalance)}</span>}
          </div>
        )}
        {isCashCustomer(customer.name) && (
          <label className="mt-2 block">
            <span className="text-xs text-gray-600">Buyer name (optional — printed on the bill)</span>
            <Input className="mt-1" placeholder="e.g. Ramesh Kumar" maxLength={100} value={buyerName} disabled={disabled}
              onChange={(e) => onBuyerNameChange(e.target.value)} />
          </label>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg border shadow-sm p-3 space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-800">Customer</h3>
        <div className="flex gap-1">
          <Button size="sm" variant="outline" className="bg-white" disabled={disabled || findingCash} onClick={pickCashCustomer}>
            {findingCash ? <Loader2 className="animate-spin" /> : <UserRound />} Cash Customer
          </Button>
          <Button size="sm" variant="outline" className="bg-white" disabled={disabled} onClick={() => setAdding((a) => !a)}>
            <UserPlus /> New
          </Button>
        </div>
      </div>
      {adding ? (
        <div className="space-y-2">
          <Input placeholder="Name *" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
          <Input
            placeholder="Mobile (10 digits) *"
            inputMode="numeric"
            maxLength={10}
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value.replace(/\D/g, ""))}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={addCustomer} disabled={create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" />} Add customer
            </Button>
          </div>
          <p className="text-xs text-gray-400">Address, PAN and other details can be added later in Customers.</p>
        </div>
      ) : (
        <>
          <Input
            placeholder="Search name or mobile"
            value={query}
            disabled={disabled}
            onChange={(e) => setQuery(e.target.value)}
          />
          {keyword.length >= 2 && (
            <ul className="max-h-48 overflow-auto divide-y border rounded-md">
              {search.isFetching && results.length === 0 && <li className="px-3 py-2 text-sm text-gray-500">Searching…</li>}
              {!search.isFetching && results.length === 0 && <li className="px-3 py-2 text-sm text-gray-500">No customer found.</li>}
              {results.map((c) => (
                <li key={c.id}>
                  <button type="button" className="w-full text-left px-3 py-2 hover:bg-amber-50" onClick={() => pick(c)}>
                    <span className="font-medium">{c.name}</span>
                    <span className="ml-2 text-sm text-gray-500">{c.phone}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};
