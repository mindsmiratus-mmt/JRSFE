// Fine metal from melting, on Stock → Old Metal (JRS docs/OldMetal/MELTING_PLAN.md, ML2): grams per shop, with
// "Take out" (karigar, dealer, other) and the Admin's "Correct weight" and "Add opening weight". One small form opens under the cards.
// The server decides what is allowed (never more than is in the shop).
import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/contexts/AuthContext";
import { grams, oldMetalError } from "@/hooks/useOldMetal";
import { canManageOldMetal, useAddFineMetalOpening, useCorrectFineMetal, useTakeOutFineMetal, type FineMetalRow, type FineMetalUse } from "@/hooks/useOldMetalBatch";

const uid = () => crypto.randomUUID();
/** Digits and one point, at most 3 decimals. */
const isWeight = (s: string) => /^\d*\.?\d{0,3}$/.test(s);
const round3 = (n: number) => Math.round(n * 1000) / 1000;

const USES: [FineMetalUse, string][] = [["Karigar", "Karigar"], ["Dealer", "Sold to dealer"], ["Other", "Other"]];

const FormShell = ({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => (
    <div className="mt-3 bg-white border-2 border-yellow-300 rounded-md p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">{title}</span>
            <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></Button>
        </div>
        {children}
    </div>
);

const NewTotal = ({ from, to }: { from: number; to: number | null }) => (
    <p className="text-sm text-gray-700">
        In shop: <b>{grams(from)}</b>
        {to != null && to >= 0 && <> → <b>{grams(to)}</b></>}
        {to != null && to < 0 && <span className="text-red-600"> · only {grams(from)} is in the shop</span>}
    </p>
);

const TakeOutForm = ({ row, onClose }: { row: FineMetalRow; onClose: () => void }) => {
    // One id per opened form: pressing Save twice takes the metal out once.
    const [requestId] = useState(uid);
    const [use, setUse] = useState<FineMetalUse>("Karigar");
    const [weight, setWeight] = useState("");
    const [person, setPerson] = useState("");
    const [note, setNote] = useState("");
    const save = useTakeOutFineMetal();
    const value = Number(weight) || 0;
    const left = value > 0 ? round3(row.weight - value) : null;
    const ready = value > 0 && left != null && left >= 0 && (use === "Other" ? !!note.trim() : !!person.trim());

    const submit = () => {
        if (!ready || save.isPending) return;
        save.mutate(
            { clientRequestId: requestId, shopId: row.shopId, metalType: row.metalType, use, weight: value, personName: person.trim() || null, note: note.trim() || null },
            {
                onSuccess: (r) => { toast.success(r.message); onClose(); },
                onError: (e) => toast.error(oldMetalError(e)),
            });
    };

    return (
        <FormShell title={`Take out Fine ${row.metalType} · ${row.shopName ?? ""}`} onClose={onClose}>
            <div className="flex rounded-md border overflow-hidden max-w-md" role="radiogroup" aria-label="What is it for">
                {USES.map(([key, label]) => (
                    <button key={key} type="button" role="radio" aria-checked={use === key} onClick={() => setUse(key)}
                        className={`flex-1 px-3 py-2 text-sm ${use === key ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-50"}`}>{label}</button>
                ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1"><Label htmlFor="fine-weight" className="text-xs">Weight (g) *</Label>
                    <Input id="fine-weight" autoFocus inputMode="decimal" value={weight} onChange={(e) => isWeight(e.target.value) && setWeight(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && submit()} /></div>
                <div className="space-y-1"><Label htmlFor="fine-person" className="text-xs">{use === "Karigar" ? "Karigar name *" : use === "Dealer" ? "Dealer name *" : "Name (optional)"}</Label>
                    <Input id="fine-person" value={person} maxLength={150} onChange={(e) => setPerson(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} /></div>
                <div className="space-y-1"><Label htmlFor="fine-note" className="text-xs">{use === "Other" ? "Used for *" : "Note (optional)"}</Label>
                    <Input id="fine-note" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} /></div>
            </div>
            <NewTotal from={row.weight} to={left} />
            <Button onClick={submit} disabled={!ready || save.isPending}>{save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save</Button>
        </FormShell>
    );
};

const CorrectForm = ({ row, onClose }: { row: FineMetalRow; onClose: () => void }) => {
    const [requestId] = useState(uid);
    // The weight on screen when the form opened: the server refuses when it changed meanwhile.
    const [seen] = useState(row.weight);
    const [weight, setWeight] = useState("");
    const [reason, setReason] = useState("");
    const save = useCorrectFineMetal();
    const value = /\d/.test(weight) ? Number(weight) : null;
    const ready = value != null && value !== seen && !!reason.trim();

    const submit = () => {
        if (!ready || value == null || save.isPending) return;
        save.mutate(
            { clientRequestId: requestId, shopId: row.shopId, metalType: row.metalType, currentWeight: seen, newWeight: value, reason: reason.trim() },
            {
                onSuccess: (r) => { toast.success(r.message); onClose(); },
                onError: (e) => toast.error(oldMetalError(e)),
            });
    };

    return (
        <FormShell title={`Correct Fine ${row.metalType} · ${row.shopName ?? ""}`} onClose={onClose}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1"><Label htmlFor="fine-right" className="text-xs">Right weight in shop (g) *</Label>
                    <Input id="fine-right" autoFocus inputMode="decimal" value={weight} onChange={(e) => isWeight(e.target.value) && setWeight(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && submit()} /></div>
                <div className="space-y-1 sm:col-span-2"><Label htmlFor="fine-reason" className="text-xs">Reason *</Label>
                    <Input id="fine-reason" value={reason} maxLength={120} placeholder="For example: typed wrong in OMB-…" onChange={(e) => setReason(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && submit()} /></div>
            </div>
            <NewTotal from={seen} to={value} />
            <Button onClick={submit} disabled={!ready || save.isPending}>{save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save</Button>
        </FormShell>
    );
};

const METALS = ["Gold", "Silver", "Platinum"];
const selectClass = "h-10 w-full rounded-md border border-input bg-white px-3 text-sm";
interface ShopOption { id: number; name: string }

/** Fine metal the shop had before melting was tracked. The server allows it once per shop and metal. */
const OpeningForm = ({ rows, shops, firstShopId, onClose }: { rows: FineMetalRow[]; shops: ShopOption[]; firstShopId?: number | null; onClose: () => void }) => {
    const [requestId] = useState(uid);
    const [shopId, setShopId] = useState(firstShopId ? String(firstShopId) : shops.length === 1 ? String(shops[0].id) : "");
    const [metal, setMetal] = useState(METALS[0]);
    const [weight, setWeight] = useState("");
    const [note, setNote] = useState("");
    const save = useAddFineMetalOpening();
    const value = Number(weight) || 0;
    const ready = !!shopId && value > 0;
    const inShop = rows.find((r) => String(r.shopId) === shopId && r.metalType === metal)?.weight ?? 0;

    const submit = () => {
        if (!ready || save.isPending) return;
        save.mutate(
            { clientRequestId: requestId, shopId: Number(shopId), metalType: metal, weight: value, note: note.trim() || null },
            {
                onSuccess: (r) => { toast.success(r.message); onClose(); },
                onError: (e) => toast.error(oldMetalError(e)),
            });
    };

    return (
        <FormShell title="Add opening weight" onClose={onClose}>
            <p className="text-sm text-gray-600">Fine metal the shop already has that is not from a melting batch. You can add it once per shop and metal.</p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div className="space-y-1"><Label htmlFor="open-shop" className="text-xs">Shop *</Label>
                    <select id="open-shop" className={selectClass} value={shopId} onChange={(e) => setShopId(e.target.value)}>
                        <option value="">Select shop</option>
                        {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select></div>
                <div className="space-y-1"><Label htmlFor="open-metal" className="text-xs">Metal *</Label>
                    <select id="open-metal" className={selectClass} value={metal} onChange={(e) => setMetal(e.target.value)}>
                        {METALS.map((m) => <option key={m} value={m}>Fine {m}</option>)}
                    </select></div>
                <div className="space-y-1"><Label htmlFor="open-weight" className="text-xs">Weight (g) *</Label>
                    <Input id="open-weight" inputMode="decimal" value={weight} onChange={(e) => isWeight(e.target.value) && setWeight(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && submit()} /></div>
                <div className="space-y-1"><Label htmlFor="open-note" className="text-xs">Note (optional)</Label>
                    <Input id="open-note" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} /></div>
            </div>
            {shopId && <NewTotal from={inShop} to={value > 0 ? round3(inShop + value) : null} />}
            <Button onClick={submit} disabled={!ready || save.isPending}>{save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save</Button>
        </FormShell>
    );
};

export const FineMetalCards = ({ rows, shops, shopId, onHistory }: { rows: FineMetalRow[]; shops: ShopOption[]; shopId?: number | null; onHistory: (itemId: number) => void }) => {
    const { user } = useAuth();
    const roles = (user?.userRoles ?? []).map((ur) => ur.role?.name).filter((n): n is string => !!n);
    const [form, setForm] = useState<{ itemId: number; kind: "take" | "correct" } | null>(null);
    const row = form && rows.find((r) => r.itemId === form.itemId);
    const [opening, setOpening] = useState(false);
    const close = () => setForm(null);
    const isAdmin = roles.includes("Admin");
    if (rows.length === 0 && !isAdmin) return null;
    // One total per metal over the shops shown: with "All shops" that is everything the user may see.
    const totals = [...new Set(rows.map((r) => r.metalType))].map((metal) => {
        const shops = rows.filter((r) => r.metalType === metal);
        return { metal, shops: shops.length, weight: round3(shops.reduce((sum, r) => sum + r.weight, 0)) };
    }).filter((t) => t.shops > 1);

    return (
        <div>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 mb-2">
                <span className="text-sm font-semibold text-gray-700">Fine metal in shop now</span>
                {totals.map((t) => (
                    <span key={t.metal}>Total Fine {t.metal}: <b className="text-lg">{grams(t.weight)}</b> <span className="text-sm text-gray-600">in {t.shops} shops</span></span>
                ))}
                {isAdmin && !opening && (
                    <button type="button" className="text-sm text-blue-700 hover:underline" onClick={() => { close(); setOpening(true); }}>Add opening weight</button>
                )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {rows.map((f) => (
                    <div key={f.itemId} className="bg-yellow-50 border border-yellow-300 rounded-md p-3">
                        <div className="flex items-baseline justify-between gap-2">
                            <span className="font-semibold">Fine {f.metalType}</span>
                            <span className="text-xs text-gray-600">{f.shopName}</span>
                        </div>
                        <div className="text-2xl font-bold mt-1">{grams(f.weight)}</div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-sm">
                            {canManageOldMetal(roles) && f.weight > 0 && (
                                <Button size="sm" onClick={() => { setOpening(false); setForm({ itemId: f.itemId, kind: "take" }); }}>Take out</Button>
                            )}
                            <button type="button" className="text-blue-700 hover:underline" onClick={() => onHistory(f.itemId)}>See history</button>
                            {isAdmin && (
                                <button type="button" className="text-blue-700 hover:underline" onClick={() => { setOpening(false); setForm({ itemId: f.itemId, kind: "correct" }); }}>Correct weight</button>
                            )}
                        </div>
                    </div>
                ))}
            </div>
            {opening && isAdmin && <OpeningForm rows={rows} shops={shops} firstShopId={shopId} onClose={() => setOpening(false)} />}
            {row && form.kind === "take" && <TakeOutForm key={`t${row.itemId}`} row={row} onClose={close} />}
            {row && form.kind === "correct" && <CorrectForm key={`c${row.itemId}`} row={row} onClose={close} />}
        </div>
    );
};
