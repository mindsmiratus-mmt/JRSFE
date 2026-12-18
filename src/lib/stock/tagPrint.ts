// Tag (barcode label) printing for the TVS LP 46 NEO (203 DPI) and its 108 x 15 mm dumbbell tags.
// JRS/docs/Stock/TAG_PRINTING_DISCOVERY.md §4a. The API draws each tag as a PNG at the printer's own dots
// (GET Tag/print/item/{itemId}); this prints those images at exactly the label size, one tag per page, in ONE print job,
// so the printer feeds tag after tag without the operator fixing paper size or scale.
import api from "@/lib/axios";

export interface TagPrintSettings {
    widthMm: number;
    heightMm: number;
    dpi: number;
}

export interface TagPrintResult {
    printed: number;
    failed: number;
    /** The browser blocked the print window (pop-ups not allowed for this site). */
    blocked: boolean;
}

const FALLBACK: TagPrintSettings = { widthMm: 108, heightMm: 15, dpi: 203 };
let settingsPromise: Promise<TagPrintSettings> | null = null;

/** Label size from the API (TagSetting), loaded once; falls back to 108 x 15 mm if the call fails. */
const getSettings = () =>
    (settingsPromise ??= api
        .get<TagPrintSettings>("/Tag/print/settings")
        .then((r) => r.data)
        .catch(() => {
            settingsPromise = null;
            return FALLBACK;
        }));

const blobToDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });

/** Fetches the tag images a few at a time, keeping the order; a failed tag is null. */
const fetchTagImages = async (itemIds: number[], parallel = 4): Promise<(string | null)[]> => {
    const out: (string | null)[] = new Array(itemIds.length).fill(null);
    let next = 0;
    const worker = async () => {
        while (next < itemIds.length) {
            const i = next++;
            try {
                const { data } = await api.get<Blob>(`/Tag/print/item/${itemIds[i]}`, { responseType: "blob" });
                if (data && data.size > 0) out[i] = await blobToDataUrl(data);
            } catch {
                out[i] = null;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(parallel, itemIds.length) }, worker));
    return out;
};

const pageHtml = (images: string[], s: TagPrintSettings) => {
    const w = `${s.widthMm}mm`;
    const h = `${s.heightMm}mm`;
    const tags = images.map((u) => `<div class="tag"><img src="${u}" alt="" /></div>`).join("");
    return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>Tags</title><style>
@page { size: ${w} ${h}; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.tag { width: ${w}; height: ${h}; overflow: hidden; break-after: page; page-break-after: always; }
.tag:last-child { break-after: auto; page-break-after: auto; }
img { display: block; width: ${w}; height: ${h}; image-rendering: pixelated; }
</style></head><body>${tags}
<script>
window.onafterprint = function () { window.close(); };
window.onload = function () { window.focus(); window.print(); };
</script></body></html>`;
};

/**
 * Opens the (empty) print window. Call it synchronously inside a click or key handler, before any await: pop-up
 * blockers allow a window only while the user's action is being handled. Fill it later with printTagsInWindow, or
 * close it if there is nothing to print. Returns null when the browser blocked it.
 */
export const openTagPrintWindow = (): Window | null => {
    const win = window.open("", "_blank");
    win?.document.write('<p style="font:14px sans-serif;padding:16px">Loading tags…</p>');
    return win;
};

/** Prints the tags of the given items into a window from openTagPrintWindow (closed when no tag could be loaded). */
export const printTagsInWindow = async (win: Window, itemIds: number[]): Promise<TagPrintResult> => {
    if (itemIds.length === 0) {
        win.close();
        return { printed: 0, failed: 0, blocked: false };
    }
    const [settings, images] = await Promise.all([getSettings(), fetchTagImages(itemIds)]);
    const ok = images.filter((u): u is string => u != null);
    if (ok.length === 0 || win.closed) {
        if (!win.closed) win.close();
        return { printed: 0, failed: itemIds.length, blocked: false };
    }
    win.document.open();
    win.document.write(pageHtml(ok, settings));
    win.document.close();
    return { printed: ok.length, failed: itemIds.length - ok.length, blocked: false };
};

/**
 * Prints the tags of the given items: one print job, one tag per page, each page exactly the label size.
 * Call it straight from the click handler (the print window is opened before any await, so pop-up blockers allow it).
 */
export const printTags = async (itemIds: number[]): Promise<TagPrintResult> => {
    if (itemIds.length === 0) return { printed: 0, failed: 0, blocked: false };
    const win = openTagPrintWindow();
    if (!win) return { printed: 0, failed: itemIds.length, blocked: true };
    return printTagsInWindow(win, itemIds);
};
