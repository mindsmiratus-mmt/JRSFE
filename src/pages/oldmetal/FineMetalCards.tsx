// Fine metal from melting, on Stock → Old Metal (JRS docs/OldMetal/MELTING_PLAN.md, ML2): grams per shop, with
// "Take out" (karigar, dealer, other) and the Admin's "Correct weight". One small form opens under the cards.
// The server decides what is allowed (never more than is in the shop).
import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/contexts/AuthContext";
import { grams, oldMetalError } from "@/hooks/useOldMetal";
import { canManageOldMetal, useCorrectFineMetal, useTakeOutFineMetal, type FineMetalRow, type FineMetalUse } from "@/hooks/useOldMetalBatch";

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

export const FineMetalCards = ({ rows, onHistory }: { rows: FineMetalRow[]; onHistory: (itemId: number) => void }) => {
    const { user } = useAuth();
    const roles = (user?.userRoles ?? []).map((ur) => ur.role?.name).filter((n): n is string => !!n);
    const [form, setForm] = useState<{ itemId: number; kind: "take" | "correct" } | null>(null);
    const row = form && rows.find((r) => r.itemId === form.itemId);
    const close = () => setForm(null);
    if (rows.length === 0) return null;

    return (
        <div>
            <div className="text-sm font-semibold text-gray-700 mb-2">Fine metal from melting</div>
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
                                <Button size="sm" onClick={() => setForm({ itemId: f.itemId, kind: "take" })}>Take out</Button>
                            )}
                            <button type="button" className="text-blue-700 hover:underline" onClick={() => onHistory(f.itemId)}>See history</button>
                            {roles.includes("Admin") && (
                                <button type="button" className="text-blue-700 hover:underline" onClick={() => setForm({ itemId: f.itemId, kind: "correct" })}>Correct weight</button>
                            )}
                        </div>
                    </div>
                ))}
            </div>
            {row && form.kind === "take" && <TakeOutForm key={`t${row.itemId}`} row={row} onClose={close} />}
            {row && form.kind === "correct" && <CorrectForm key={`c${row.itemId}`} row={row} onClose={close} />}
        </div>
    );
};
