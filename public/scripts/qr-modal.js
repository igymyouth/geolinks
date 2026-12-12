const dialog = document.getElementById("qr-dialog");
const titleEl = document.getElementById("qr-dialog-title");
const imgEl = document.getElementById("qr-dialog-img");
const urlEl = document.getElementById("qr-dialog-url");
const copyBtn = document.getElementById("qr-copy-btn");
const downloadBtn = document.getElementById("qr-download-btn");
const closeBtn = document.getElementById("qr-dialog-close");

let activeShortUrl = "";

document.addEventListener("click", async (event) => {
  const target = event.target;
  if (!target || !(target instanceof Element)) return;

  const copyTrigger = target.closest("[data-copy-shortlink]");
  if (copyTrigger) {
    const path = copyTrigger.getAttribute("data-copy-shortlink") || "";
    const fullUrl = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      const orig = copyTrigger.textContent;
      copyTrigger.textContent = "Copied!";
      setTimeout(() => {
        copyTrigger.textContent = orig;
      }, 1400);
    } catch {
      window.prompt("Copy shortlink:", fullUrl);
    }
    return;
  }

  const qrTrigger = target.closest("[data-qr-slug]");
  if (qrTrigger && dialog && imgEl && titleEl && urlEl && downloadBtn) {
    const slug = qrTrigger.getAttribute("data-qr-slug") || "";
    const label = qrTrigger.getAttribute("data-qr-title") || slug;
    const qrSrc = `/qr/${encodeURIComponent(slug)}.svg`;
    if (slug === "profile-global") {
      activeShortUrl = `${window.location.origin}/`;
    } else if (slug.startsWith("profile-")) {
      activeShortUrl = `${window.location.origin}/c/${encodeURIComponent(slug.slice("profile-".length))}`;
    } else {
      activeShortUrl = `${window.location.origin}/s/${encodeURIComponent(slug)}`;
    }
    titleEl.textContent = label;
    imgEl.src = qrSrc;
    imgEl.alt = `QR code for ${label}`;
    urlEl.textContent = activeShortUrl;
    downloadBtn.href = qrSrc;
    downloadBtn.setAttribute("download", `igym-${slug}-qr.svg`);
    dialog.showModal();
  }
});

copyBtn?.addEventListener("click", async () => {
  if (!activeShortUrl) return;
  try {
    await navigator.clipboard.writeText(activeShortUrl);
    copyBtn.textContent = "Copied!";
    setTimeout(() => {
      copyBtn.textContent = "Copy Shortlink";
    }, 1400);
  } catch {
    window.prompt("Copy shortlink:", activeShortUrl);
  }
});

closeBtn?.addEventListener("click", () => dialog?.close());
dialog?.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});
