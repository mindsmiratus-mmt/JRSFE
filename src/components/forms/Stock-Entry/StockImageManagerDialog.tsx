// components/forms/Stock-Entry/StockImageManagerDialog.tsx
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, Loader2, Star, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useImage } from "@/hooks/useImage";
import {
    buildStockImageFileNameBase,
    getImageBlobUrl,
    useItemImages,
    useSetStockImageCover,
    useUploadStockImage,
    type StockImageMeta,
    type StockImageNameFields,
} from "@/hooks/useUploadImage";
import { getApiErrorMessage } from "@/utils/formInput";
import logo from "@/assets/logo.webp";

const MAX_IMAGES = 12;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".gif", ".webp"];

type QueuedFile = {
    key: number;
    file: File;
    previewUrl: string;
    status: "pending" | "uploading" | "failed";
    error?: string;
};

interface StockImageManagerDialogProps {
    item: StockImageNameFields;
    canManage: boolean;
    onClose: () => void;
    // Called with the saved records (cover first, then newest) whenever they are loaded or changed.
    onImagesChanged: (itemId: number, images: StockImageMeta[]) => void;
}

// Mount with key={item.itemId}: the prepared filename, previews and blobs belong to one popup session.
export const StockImageManagerDialog = ({ item, canManage, onClose, onImagesChanged }: StockImageManagerDialogProps) => {
    const { itemId } = item;
    const [fileNameBase] = useState(() => buildStockImageFileNameBase(item));

    const { data: savedImages, isLoading, isError } = useItemImages(itemId);
    const images = savedImages ?? [];
    const uploadMutation = useUploadStockImage();
    const { deleteImage } = useImage();
    const setCoverMutation = useSetStockImageCover();

    const [blobUrls, setBlobUrls] = useState<Record<number, string>>({});
    const [activeId, setActiveId] = useState<number | null>(null);
    const [queue, setQueue] = useState<QueuedFile[]>([]);
    const [isUploading, setIsUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });
    const [deletingId, setDeletingId] = useState<number | null>(null);
    const [settingCoverId, setSettingCoverId] = useState<number | null>(null);
    const [imageToDelete, setImageToDelete] = useState<StockImageMeta | null>(null);
    const [confirmDiscard, setConfirmDiscard] = useState(false);

    const busyRef = useRef(false);
    const nextKeyRef = useRef(0);
    const requestedBlobsRef = useRef(new Set<number>());
    const createdUrlsRef = useRef(new Set<string>());
    const queueRef = useRef(queue);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const isBusy = isUploading || deletingId !== null || settingCoverId !== null;
    const activeIndex = Math.max(images.findIndex((img) => img.id === activeId), 0);
    const activeImage = images[activeIndex];
    const activeUrl = activeImage ? blobUrls[activeImage.id] : undefined;
    const remainingSlots = MAX_IMAGES - images.length - queue.length;

    useEffect(() => {
        queueRef.current = queue;
    }, [queue]);

    useEffect(() => {
        if (savedImages) onImagesChanged(itemId, savedImages);
    }, [savedImages, itemId, onImagesChanged]);

    useEffect(() => {
        for (const img of images) {
            if (requestedBlobsRef.current.has(img.id)) continue;
            requestedBlobsRef.current.add(img.id);

            getImageBlobUrl(itemId, img.fileName)
                .then((url) => {
                    createdUrlsRef.current.add(url);
                    setBlobUrls((prev) => ({ ...prev, [img.id]: url }));
                })
                .catch(() => setBlobUrls((prev) => ({ ...prev, [img.id]: logo })));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedImages, itemId]);

    useEffect(() => {
        const createdUrls = createdUrlsRef.current;
        return () => {
            createdUrls.forEach((url) => URL.revokeObjectURL(url));
            createdUrls.clear();
            queueRef.current.forEach((queued) => URL.revokeObjectURL(queued.previewUrl));
        };
    }, []);

    const removeFromQueue = (key: number) => {
        setQueue((prev) => {
            const removed = prev.find((queued) => queued.key === key);
            if (removed) URL.revokeObjectURL(removed.previewUrl);
            return prev.filter((queued) => queued.key !== key);
        });
    };

    const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";

        const accepted: QueuedFile[] = [];
        const rejected: string[] = [];

        for (const file of files) {
            const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
            if (!ALLOWED_EXTENSIONS.includes(extension)) {
                rejected.push(`${file.name}: use JPG, JPEG, PNG, GIF or WEBP`);
            } else if (file.size > MAX_FILE_SIZE) {
                rejected.push(`${file.name}: larger than 5MB`);
            } else if (accepted.length >= remainingSlots) {
                rejected.push(`${file.name}: an item can have ${MAX_IMAGES} images`);
            } else {
                accepted.push({
                    key: ++nextKeyRef.current,
                    file,
                    previewUrl: URL.createObjectURL(file),
                    status: "pending",
                });
            }
        }

        if (accepted.length > 0) setQueue((prev) => [...prev, ...accepted]);
        if (rejected.length > 0) toast.error(rejected.join(". "));
    };

    const handleUpload = async () => {
        if (busyRef.current || queue.length === 0) return;
        busyRef.current = true;
        setIsUploading(true);

        const toUpload = [...queue];
        setUploadProgress({ done: 0, total: toUpload.length });
        let uploaded = 0;

        // One at a time so each file reports its own result; a file that fails stays queued for retry.
        for (const queued of toUpload) {
            setQueue((prev) => prev.map((q) => (q.key === queued.key ? { ...q, status: "uploading", error: undefined } : q)));
            try {
                await uploadMutation.mutateAsync({ itemId, file: queued.file, fileNameBase });
                uploaded++;
                removeFromQueue(queued.key);
            } catch (err) {
                const error = getApiErrorMessage(err, "Upload failed");
                setQueue((prev) => prev.map((q) => (q.key === queued.key ? { ...q, status: "failed", error } : q)));
            }
            setUploadProgress((prev) => ({ ...prev, done: prev.done + 1 }));
        }

        busyRef.current = false;
        setIsUploading(false);

        const failed = toUpload.length - uploaded;
        if (failed === 0) {
            toast.success(uploaded === 1 ? "Image uploaded" : `${uploaded} images uploaded`);
        } else if (uploaded > 0) {
            toast.warning(`${uploaded} uploaded, ${failed} failed. Failed images are still listed below.`);
        } else {
            toast.error(failed === 1 ? "Image upload failed" : `${failed} images failed to upload`);
        }
    };

    const handleConfirmDelete = async () => {
        const image = imageToDelete;
        if (!image || busyRef.current) return;
        busyRef.current = true;
        setDeletingId(image.id);
        setImageToDelete(null);

        try {
            await deleteImage.mutateAsync({ itemId, id: image.id });
            toast.success("Image deleted");
        } catch (err) {
            toast.error(getApiErrorMessage(err, "Failed to delete image"));
        } finally {
            busyRef.current = false;
            setDeletingId(null);
        }
    };

    const handleSetCover = async (image: StockImageMeta) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setSettingCoverId(image.id);

        try {
            await setCoverMutation.mutateAsync({ itemId, id: image.id });
            toast.success("Cover image updated");
        } catch (err) {
            toast.error(getApiErrorMessage(err, "Failed to set cover image"));
        } finally {
            busyRef.current = false;
            setSettingCoverId(null);
        }
    };

    const requestClose = () => {
        if (isUploading || settingCoverId !== null) return;
        if (queue.length > 0) {
            setConfirmDiscard(true);
            return;
        }
        onClose();
    };

    const move = (step: number) => {
        const next = images[(activeIndex + step + images.length) % images.length];
        if (next) setActiveId(next.id);
    };

    return (
        <Dialog open onOpenChange={(open) => !open && requestClose()}>
            <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{item.itemName || "Item Images"}</DialogTitle>
                </DialogHeader>

                <div className="space-y-4">
                    {/* Main image area */}
                    <div className="relative w-full h-[45vh] max-h-[400px] rounded-xl border bg-gray-50 overflow-hidden">
                        <div className="w-full h-full flex items-center justify-center">
                            {isLoading || (activeImage && !activeUrl) ? (
                                <div className="flex flex-col items-center gap-2 text-sm text-gray-500">
                                    <Loader2 className="w-6 h-6 animate-spin" />
                                    Loading images...
                                </div>
                            ) : activeImage && activeUrl ? (
                                <img
                                    src={activeUrl}
                                    alt={activeImage.fileName}
                                    className="max-w-full max-h-full object-contain"
                                    draggable={false}
                                />
                            ) : (
                                <div className="flex flex-col items-center gap-2 text-sm text-gray-500">
                                    <img src={logo} alt="" className="w-32 h-32 object-contain opacity-60" draggable={false} />
                                    {isError ? "Could not load this item's images" : "No images yet"}
                                </div>
                            )}
                        </div>

                        {images.length > 1 && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => move(-1)}
                                    className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/70 text-white p-2 hover:bg-black/90 transition shadow-lg"
                                    aria-label="Previous image"
                                >
                                    <ChevronLeft className="h-5 w-5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => move(1)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/70 text-white p-2 hover:bg-black/90 transition shadow-lg"
                                    aria-label="Next image"
                                >
                                    <ChevronRight className="h-5 w-5" />
                                </button>
                            </>
                        )}

                        {activeImage?.isPrimary ? (
                            <div className="absolute top-3 left-3 flex items-center gap-1 rounded-full bg-amber-500 text-white text-xs font-medium px-3 py-1 shadow-lg">
                                <Star className="h-3 w-3 fill-current" />
                                Cover
                            </div>
                        ) : (
                            canManage && activeImage && (
                                <button
                                    type="button"
                                    onClick={() => handleSetCover(activeImage)}
                                    disabled={isBusy}
                                    className="absolute top-3 left-3 flex items-center gap-1 rounded-full bg-white/95 text-gray-800 hover:bg-white border text-xs font-medium px-3 py-1 shadow-lg disabled:opacity-50"
                                >
                                    {settingCoverId === activeImage.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Star className="h-3 w-3" />}
                                    Set as Cover
                                </button>
                            )
                        )}

                        {images.length > 0 && (
                            <div className="absolute bottom-3 right-3 rounded-full bg-black/70 text-white text-xs px-3 py-1 shadow-lg">
                                {activeIndex + 1} / {images.length}
                            </div>
                        )}
                    </div>

                    {/* Saved images */}
                    {images.length > 0 && (
                        <div className="flex gap-3 overflow-x-auto pt-2 pb-2">
                            {images.map((img) => (
                                <div key={img.id} className="relative shrink-0 w-20 h-20">
                                    <button
                                        type="button"
                                        onClick={() => setActiveId(img.id)}
                                        className={`w-full h-full rounded-lg overflow-hidden border-2 transition ${
                                            img.id === activeImage?.id
                                                ? "border-indigo-500 ring-2 ring-indigo-300"
                                                : "border-gray-200 hover:border-indigo-400"
                                        }`}
                                        title={img.fileName}
                                    >
                                        {blobUrls[img.id] ? (
                                            <img src={blobUrls[img.id]} alt={img.fileName} className="w-full h-full object-cover" draggable={false} />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center bg-gray-100">
                                                <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
                                            </div>
                                        )}
                                    </button>
                                    {canManage && (
                                        <button
                                            type="button"
                                            onClick={() => setImageToDelete(img)}
                                            disabled={isBusy}
                                            className="absolute -top-2 -right-2 w-6 h-6 bg-white hover:bg-red-50 text-red-500 border border-red-100 rounded-full flex items-center justify-center shadow-sm disabled:opacity-50"
                                            title="Delete image"
                                            aria-label={`Delete ${img.fileName}`}
                                        >
                                            {deletingId === img.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                                        </button>
                                    )}
                                    {img.isPrimary ? (
                                        <span
                                            className="absolute bottom-1 left-1 w-6 h-6 bg-amber-500 text-white rounded-full flex items-center justify-center shadow-sm"
                                            title="Cover image"
                                        >
                                            <Star className="w-3 h-3 fill-current" />
                                        </span>
                                    ) : (
                                        canManage && (
                                            <button
                                                type="button"
                                                onClick={() => handleSetCover(img)}
                                                disabled={isBusy}
                                                className="absolute bottom-1 left-1 w-6 h-6 bg-white/95 hover:bg-amber-50 text-gray-600 hover:text-amber-600 border rounded-full flex items-center justify-center shadow-sm disabled:opacity-50"
                                                title="Set as cover"
                                                aria-label={`Set ${img.fileName} as cover`}
                                            >
                                                {settingCoverId === img.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Star className="w-3 h-3" />}
                                            </button>
                                        )
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    {/* New images */}
                    {canManage && (
                        <div className="space-y-3 border-t border-gray-100 pt-3">
                            {queue.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {queue.map((queued) => (
                                        <div key={queued.key} className="flex items-center gap-3 rounded-lg border p-2">
                                            <img src={queued.previewUrl} alt={queued.file.name} className="w-12 h-12 shrink-0 rounded object-cover" draggable={false} />
                                            <div className="min-w-0 flex-1">
                                                <p className="text-sm text-gray-800 truncate">{queued.file.name}</p>
                                                {queued.status === "uploading" && <p className="text-xs text-indigo-600">Uploading...</p>}
                                                {queued.status === "pending" && <p className="text-xs text-gray-500">Pending</p>}
                                                {queued.status === "failed" && <p className="text-xs text-red-600">{queued.error}</p>}
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => removeFromQueue(queued.key)}
                                                disabled={isUploading}
                                                className="shrink-0 text-gray-400 hover:text-gray-700 disabled:opacity-50"
                                                aria-label={`Remove ${queued.file.name}`}
                                            >
                                                <X className="w-4 h-4" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className="flex flex-wrap items-center gap-3">
                                <p className="text-xs text-gray-500">
                                    {isUploading
                                        ? `Uploading ${Math.min(uploadProgress.done + 1, uploadProgress.total)} of ${uploadProgress.total}`
                                        : `Max ${MAX_IMAGES} images • JPG, PNG, GIF, WEBP up to 5MB`}
                                </p>
                                <div className="ml-auto flex gap-2">
                                    <Button type="button" variant="outline" size="sm" disabled={isBusy || remainingSlots <= 0} onClick={() => fileInputRef.current?.click()}>
                                        <ImagePlus className="w-4 h-4 mr-2" />
                                        Add Images
                                    </Button>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept={ALLOWED_EXTENSIONS.join(",")}
                                        multiple
                                        className="hidden"
                                        onChange={handleFilesSelected}
                                    />
                                    <Button type="button" size="sm" disabled={isBusy || queue.length === 0} onClick={handleUpload}>
                                        {isUploading ? (
                                            <>
                                                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                                Uploading...
                                            </>
                                        ) : (
                                            `Upload ${queue.length}`
                                        )}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="flex justify-end pt-2 border-t border-gray-100">
                        <Button type="button" variant="outline" onClick={requestClose} disabled={isUploading}>
                            Close
                        </Button>
                    </div>
                </div>

                {/* Rendered inside DialogContent so clicking them does not count as clicking outside this dialog */}
                <ConfirmDialog
                    open={!!imageToDelete}
                    title="Delete Image?"
                    message={`Are you sure you want to delete "${imageToDelete?.fileName}"?`}
                    onConfirm={handleConfirmDelete}
                    onCancel={() => setImageToDelete(null)}
                />
                <ConfirmDialog
                    open={confirmDiscard}
                    title="Discard selected images?"
                    message="The selected images have not been uploaded."
                    confirmText="Discard"
                    onConfirm={onClose}
                    onCancel={() => setConfirmDiscard(false)}
                />
            </DialogContent>
        </Dialog>
    );
};
