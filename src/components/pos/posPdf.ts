/**
 * Opens a PDF in a new tab. The tab is opened synchronously (inside the click) so pop-up blockers allow it, then
 * pointed at the PDF once it has loaded. Returns false (and closes the tab) when the PDF could not be loaded.
 */
export const openPdf = async (load: () => Promise<Blob>, preOpened?: Window | null): Promise<boolean> => {
  const win = preOpened ?? window.open("", "_blank");
  try {
    const blob = await load();
    const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
    if (win && !win.closed) win.location.href = url;
    else window.open(url, "_blank");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch {
    win?.close();
    return false;
  }
};

/** A tab opened inside the click (pop-up blockers allow it) showing a message until the PDF is ready. */
export const preparingTab = (message = "Completing the sale and preparing the invoice…") => {
  const win = window.open("", "_blank");
  if (win) win.document.write(`<p style='font-family:sans-serif;padding:2rem'>${message}</p>`);
  return win;
};
