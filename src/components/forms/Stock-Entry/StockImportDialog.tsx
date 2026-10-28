import { useEffect, useMemo, useState } from "react";
import { isAxiosError } from "axios";
import { AlertTriangle, CheckCircle2, Download, Loader2, XCircle } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
    useStockImportCommit,
    useStockImportPreview,
    type StockImportCommitResult,
    type StockImportPreview,
    type StockImportRow,
    type StockImportStatus,
} from "@/hooks/useStockEntry";

interface StockImportDialogProps {
    file: File;
    onClose: () => void;
}

type Filter = "All" | StockImportStatus;

const STATUS_STYLES: Record<StockImportStatus, string> = {
    Valid: "bg-green-100 text-green-800 border-green-200",
    Warning: "bg-amber-100 text-amber-800 border-amber-200",
    Invalid: "bg-red-100 text-red-800 border-red-200",
    Duplicate: "bg-purple-100 text-purple-800 border-purple-200",
};

// Columns shown in the preview grid; every uploaded value is kept in the error report.
const PREVIEW_COLUMNS: { key: string; label: string }[] = [
    { key: "ItemId", label: "ItemId" },
    { key: "TagNumber", label: "Tag" },
    { key: "ItemName", label: "Item" },
    { key: "Category", label: "Category" },
    { key: "Metal", label: "Metal" },
    { key: "ModeOfStock", label: "Mode" },
    { key: "Quantity", label: "Qty" },
    { key: "GrossWeight", label: "Gross Wt" },
    { key: "ShopId", label: "Shop" },
    { key: "IsBulkItem", label: "Bulk" },
    { key: "ShowOnWebsite", label: "Website" },
];

// Header names in the file are matched case-insensitively by the server, so look them up the same way.
const cellValue = (row: StockImportRow, key: string) => {
    const match = Object.keys(row.values).find((k) => k.toLowerCase() === key.toLowerCase());
    return match ? row.values[match] : "";
};

const errorPayload = (error: unknown): { code?: string; message?: string; preview?: StockImportPreview; detail?: string } => {
    if (isAxiosError(error)) {
        const data = error.response?.data;
        if (data && typeof data === "object") return data;
        if (typeof data === "string" && data) return { message: data };
    }
    return { message: "Something went wrong. Please try again." };
};

const downloadErrorReport = (preview: StockImportPreview) => {
    const escape = (value: string | number) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const lines = [["Row", "Status", "Column", "Severity", "Message"].map(escape).join(",")];
    preview.rows
        .filter((row) => row.status !== "Valid")
        .forEach((row) =>
            row.issues.forEach((issue) =>
                lines.push([row.rowNumber, row.status, issue.column ?? "", issue.severity, issue.message].map(escape).join(","))
            )
        );
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${preview.fileName.replace(/\.xlsx$/i, "")}-import-issues.csv`;
    link.click();
    URL.revokeObjectURL(url);
};

export const StockImportDialog = ({ file, onClose }: StockImportDialogProps) => {
    const previewMutation = useStockImportPreview();
    const commitMutation = useStockImportCommit();

    const [preview, setPreview] = useState<StockImportPreview | null>(null);
    const [result, setResult] = useState<StockImportCommitResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>("All");

    const busy = previewMutation.isPending || commitMutation.isPending;

    // The parent mounts this dialog once per selected file, so state starts fresh and the preview runs once.
    useEffect(() => {
        previewMutation.mutate(file, {
            onSuccess: (data) => setPreview(data),
            onError: (err) => setError(errorPayload(err).message ?? "The file could not be previewed."),
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [file]);

    const visibleRows = useMemo(
        () => (preview ? preview.rows.filter((row) => filter === "All" || row.status === filter) : []),
        [preview, filter]
    );

    const importableRowNumbers = useMemo(
        () => (preview ? preview.rows.filter((r) => r.status === "Valid" || r.status === "Warning").map((r) => r.rowNumber) : []),
        [preview]
    );

    const handleConfirm = () => {
        if (!preview || busy) return;
        setError(null);
        setNotice(null);
        commitMutation.mutate(
            { file, fileHash: preview.fileHash, rowNumbers: importableRowNumbers },
            {
                onSuccess: (data) => setResult(data),
                onError: (err) => {
                    const payload = errorPayload(err);
                    if (payload.code === "PreviewOutdated" && payload.preview) {
                        setPreview(payload.preview);
                        setNotice(payload.message ?? "The preview was updated. Review it and confirm again.");
                    } else {
                        setError(payload.message ?? "The import failed. Nothing was imported.");
                    }
                },
            }
        );
    };

    const handleOpenChange = (open: boolean) => {
        // Closing mid-request would hide the outcome, so the dialog stays open until the server answers.
        if (!open && !busy) onClose();
    };

    const totals = preview?.totals;
    const excludedCount = totals ? totals.total - totals.importable : 0;

    return (
        <Dialog open onOpenChange={handleOpenChange}>
            <DialogContent size="2xl" className="max-w-6xl w-[calc(100%-2rem)] max-h-[90vh] flex flex-col overflow-hidden">
                <DialogHeader>
                    <DialogTitle>{result ? "Import result" : "Import stock entries"}</DialogTitle>
                    <DialogDescription className="break-all">
                        {file.name}
                        {!result && " — review the rows below. Nothing is saved until you confirm."}
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-4">
                    {previewMutation.isPending && (
                        <div className="flex items-center gap-2 py-10 justify-center text-gray-600">
                            <Loader2 className="w-5 h-5 animate-spin" /> Checking the file…
                        </div>
                    )}

                    {error && (
                        <div className="flex gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                            <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    {notice && (
                        <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                            <span>{notice}</span>
                        </div>
                    )}

                    {result && <ImportResult result={result} />}

                    {!result && preview && totals && (
                        <>
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                <SummaryTile label="Rows in file" value={totals.total} />
                                <SummaryTile label="Valid" value={totals.valid} tone="text-green-700" />
                                <SummaryTile label="Warnings" value={totals.warning} tone="text-amber-700" />
                                <SummaryTile label="Invalid" value={totals.invalid} tone="text-red-700" />
                                <SummaryTile label="Duplicate" value={totals.duplicate} tone="text-purple-700" />
                            </div>

                            {totals.toWebsite > 0 && (
                                <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                                    <span>
                                        {totals.toWebsite} row(s) set ShowOnWebsite to TRUE and will be published to the website on the
                                        next product sync. Rows with a blank ShowOnWebsite are imported hidden from the website.
                                    </span>
                                </div>
                            )}

                            {preview.fileWarnings.map((warning) => (
                                <p key={warning} className="text-sm text-amber-700">{warning}</p>
                            ))}

                            <div className="flex flex-wrap items-center gap-2">
                                {(["All", "Valid", "Warning", "Invalid", "Duplicate"] as Filter[]).map((option) => (
                                    <Button
                                        key={option}
                                        type="button"
                                        size="sm"
                                        variant={filter === option ? "default" : "outline"}
                                        onClick={() => setFilter(option)}
                                    >
                                        {option}
                                    </Button>
                                ))}
                                {preview.rows.some((r) => r.status !== "Valid") && (
                                    <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => downloadErrorReport(preview)}>
                                        <Download className="w-4 h-4 mr-2" /> Download issues
                                    </Button>
                                )}
                            </div>

                            <div className="overflow-x-auto rounded-md border">
                                <table className="w-full text-sm">
                                    <thead className="bg-gray-50 text-left text-gray-600">
                                        <tr>
                                            <th className="px-3 py-2 font-medium">Row</th>
                                            <th className="px-3 py-2 font-medium">Status</th>
                                            {PREVIEW_COLUMNS.map((c) => (
                                                <th key={c.key} className="px-3 py-2 font-medium whitespace-nowrap">{c.label}</th>
                                            ))}
                                            <th className="px-3 py-2 font-medium min-w-[16rem]">Issues</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {visibleRows.map((row) => {
                                            const issueColumns = new Set(row.issues.map((i) => (i.column ?? "").toLowerCase()));
                                            return (
                                                <tr key={row.rowNumber} className="border-t align-top">
                                                    <td className="px-3 py-2 text-gray-500">{row.rowNumber}</td>
                                                    <td className="px-3 py-2">
                                                        <Badge variant="outline" className={STATUS_STYLES[row.status]}>{row.status}</Badge>
                                                    </td>
                                                    {PREVIEW_COLUMNS.map((c) => (
                                                        <td
                                                            key={c.key}
                                                            className={cn(
                                                                "px-3 py-2 whitespace-nowrap",
                                                                issueColumns.has(c.key.toLowerCase()) && "bg-red-50 font-medium text-red-800"
                                                            )}
                                                        >
                                                            {cellValue(row, c.key) || <span className="text-gray-300">—</span>}
                                                        </td>
                                                    ))}
                                                    <td className="px-3 py-2">
                                                        <ul className="space-y-1">
                                                            {row.issues.map((issue, index) => (
                                                                <li
                                                                    key={index}
                                                                    className={issue.severity === "Warning" ? "text-amber-700" : "text-red-700"}
                                                                >
                                                                    {issue.column && <span className="font-medium">{issue.column}: </span>}
                                                                    {issue.message}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {visibleRows.length === 0 && (
                                            <tr>
                                                <td colSpan={PREVIEW_COLUMNS.length + 3} className="px-3 py-6 text-center text-gray-500">
                                                    No rows with this status.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </div>

                <DialogFooter className="gap-2 sm:gap-0">
                    {result ? (
                        <Button type="button" onClick={onClose}>Close</Button>
                    ) : (
                        <>
                            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                                Cancel
                            </Button>
                            {preview && (
                                <Button type="button" onClick={handleConfirm} disabled={busy || importableRowNumbers.length === 0}>
                                    {commitMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                                    {commitMutation.isPending
                                        ? "Importing…"
                                        : `Import ${importableRowNumbers.length} row(s)${excludedCount > 0 ? ` (${excludedCount} excluded)` : ""}`}
                                </Button>
                            )}
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

const SummaryTile = ({ label, value, tone }: { label: string; value: number; tone?: string }) => (
    <div className="rounded-md border p-3">
        <p className="text-xs text-gray-500">{label}</p>
        <p className={cn("text-xl font-semibold", tone)}>{value}</p>
    </div>
);

const ImportResult = ({ result }: { result: StockImportCommitResult }) => (
    <div className="space-y-4">
        <div
            className={cn(
                "flex gap-2 rounded-md border p-3 text-sm",
                result.excludedRows === 0 ? "border-green-200 bg-green-50 text-green-800" : "border-amber-200 bg-amber-50 text-amber-800"
            )}
        >
            {result.excludedRows === 0 ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}
            <span>
                Imported {result.importedRows} of {result.totalRows} row(s).
                {result.excludedRows > 0 && ` ${result.excludedRows} row(s) were excluded and not imported.`}
                {" "}New items wait in Sale Approval before they can be sold.
            </span>
        </div>

        {result.imported.length > 0 && (
            <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-left text-gray-600">
                        <tr>
                            <th className="px-3 py-2 font-medium">Row</th>
                            <th className="px-3 py-2 font-medium">ItemId</th>
                            <th className="px-3 py-2 font-medium">Tag</th>
                            <th className="px-3 py-2 font-medium">Bulk</th>
                            <th className="px-3 py-2 font-medium">Website</th>
                        </tr>
                    </thead>
                    <tbody>
                        {result.imported.map((row) => (
                            <tr key={row.stockEntryId} className="border-t">
                                <td className="px-3 py-2 text-gray-500">{row.rowNumber}</td>
                                <td className="px-3 py-2">{row.itemId}</td>
                                <td className="px-3 py-2">{row.tagNumber}</td>
                                <td className="px-3 py-2">{row.isBulkItem ? "Yes" : "No"}</td>
                                <td className="px-3 py-2">{row.showOnWebsite ? "Shown" : "Hidden"}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        )}

        {result.excluded.length > 0 && (
            <div className="space-y-2">
                <p className="text-sm font-medium text-gray-700">Excluded rows</p>
                <ul className="space-y-1 text-sm">
                    {result.excluded.map((row) => (
                        <li key={row.rowNumber} className="text-red-700">
                            <span className="font-medium">Row {row.rowNumber}:</span>{" "}
                            {row.issues.filter((i) => i.severity !== "Warning").map((i) => (i.column ? `${i.column}: ${i.message}` : i.message)).join(" ")}
                        </li>
                    ))}
                </ul>
            </div>
        )}
    </div>
);
