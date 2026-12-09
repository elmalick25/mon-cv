document.addEventListener("DOMContentLoaded", function () {
  const BASE_SHEET_WIDTH = 1040;
  const viewportEl = document.getElementById("cv-sheet-viewport");
  const sheetEl = document.querySelector("main.cv-sheet");
  const printBtn = document.getElementById("btn-print-cv");
  const menuBtn = document.getElementById("btn-download-menu");
  const menu = document.getElementById("download-menu");
  const menuLabel = menuBtn ? menuBtn.querySelector(".btn-download-label") : null;
  const statusEl = document.getElementById("cv-export-status");
  const exportButtons = document.querySelectorAll("[data-export]");

  let statusTimer = null;

  function showStatus(message, isError) {
    if (!statusEl) return;
    clearTimeout(statusTimer);
    statusEl.textContent = message;
    statusEl.classList.toggle("is-error", Boolean(isError));
    statusEl.hidden = false;
    statusTimer = setTimeout(function () {
      statusEl.hidden = true;
    }, isError ? 5500 : 3500);
  }

  function setMenuOpen(open) {
    if (!menuBtn || !menu) return;
    menuBtn.setAttribute("aria-expanded", String(open));
    menu.hidden = !open;
  }

  // ==================== MISE À L'ÉCHELLE PROPORTIONNELLE TYPE LECTEUR PDF ====================
  function initSheetScale() {
    if (!viewportEl || !sheetEl) return;

    let rafId = null;

    function applyScale() {
      rafId = null;
      if (window.matchMedia && window.matchMedia("print").matches) return;

      const availableWidth = viewportEl.clientWidth;
      if (!availableWidth) return;

      const scale = Math.min(1, availableWidth / BASE_SHEET_WIDTH);
      sheetEl.style.setProperty("--cv-scale", String(scale));

      const rawHeight = sheetEl.offsetHeight;
      if (scale < 0.999 && rawHeight > 0) {
        viewportEl.style.height = Math.ceil(rawHeight * scale) + "px";
      } else {
        viewportEl.style.height = "";
      }
    }

    function scheduleScale() {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyScale);
    }

    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(scheduleScale);
      observer.observe(viewportEl);
      observer.observe(sheetEl);
    }

    window.addEventListener("resize", scheduleScale, { passive: true });
    window.addEventListener("orientationchange", scheduleScale, { passive: true });

    window.addEventListener("beforeprint", function () {
      sheetEl.style.setProperty("--cv-scale", "1");
      viewportEl.style.height = "";
    });

    window.addEventListener("afterprint", scheduleScale);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(scheduleScale);
    }

    applyScale();
  }

  initSheetScale();

  // ==================== MENU TÉLÉCHARGER & IMPRESSION ====================
  if (menuBtn && menu) {
    menuBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      const isOpen = menuBtn.getAttribute("aria-expanded") === "true";
      setMenuOpen(!isOpen);
    });

    document.addEventListener("click", function (e) {
      if (!menu.hidden && !menu.contains(e.target) && !menuBtn.contains(e.target)) {
        setMenuOpen(false);
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !menu.hidden) {
        setMenuOpen(false);
        menuBtn.focus();
      }
    });
  }

  if (printBtn) {
    printBtn.addEventListener("click", function () {
      setMenuOpen(false);
      window.print();
    });
  }

  // ==================== UTILITAIRES EXPORT MOBILE & DESKTOP ====================
  function detectPlatform() {
    const ua = navigator.userAgent || "";
    const isIOS =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isInAppWebView = /FBAN|FBAV|Instagram|LinkedInApp|WhatsApp|Line\/|MicroMessenger|; wv\)/i.test(ua);
    return {
      isIOS: isIOS,
      isMobile: isIOS || isAndroid || window.innerWidth < 768,
      isInAppWebView: isInAppWebView
    };
  }

  function waitNextFrames() {
    return new Promise(function (resolve) {
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(resolve);
      });
    });
  }

  async function waitCloneAssets(clone) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    const imgs = Array.from(clone.querySelectorAll("img"));
    await Promise.all(
      imgs.map(function (img) {
        if (img.complete) {
          return img.decode ? img.decode().catch(function () {}) : Promise.resolve();
        }
        return new Promise(function (resolve) {
          img.onload = resolve;
          img.onerror = resolve;
        });
      })
    );

    await waitNextFrames();
  }

  async function renderCanvasWithFallback(clone, exportHeight, platform) {
    const baseOptions = {
      width: BASE_SHEET_WIDTH,
      height: exportHeight,
      backgroundColor: "#ffffff",
      cacheBust: false
    };

    const attempts = platform.isMobile
      ? [
          { pixelRatio: 2, skipFonts: false },
          { pixelRatio: 1.5, skipFonts: false },
          { pixelRatio: 1.5, skipFonts: true }
        ]
      : [
          { pixelRatio: 3, skipFonts: false },
          { pixelRatio: 2, skipFonts: false },
          { pixelRatio: 2, skipFonts: true }
        ];

    // Passe d'échauffement Safari iOS pour pré-charger SVG/polices avant la capture réelle
    if (platform.isIOS) {
      try {
        await window.htmlToImage.toCanvas(clone, {
          ...baseOptions,
          pixelRatio: 1,
          skipFonts: false
        });
      } catch (e) {
        // Ignore si la passe d'échauffement échoue, les passes suivantes gèrent le fallback
      }
    }

    let lastError = null;
    for (const attempt of attempts) {
      try {
        const canvas = await window.htmlToImage.toCanvas(clone, {
          ...baseOptions,
          pixelRatio: attempt.pixelRatio,
          skipFonts: attempt.skipFonts
        });
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          return canvas;
        }
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error("Impossible de générer le rendu du CV.");
  }

  function canvasToBlob(canvas, mimeType, quality) {
    return new Promise(function (resolve, reject) {
      if (typeof canvas.toBlob === "function") {
        canvas.toBlob(
          function (blob) {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error("Conversion Blob échouée."));
            }
          },
          mimeType,
          quality
        );
        return;
      }

      try {
        const dataUrl = canvas.toDataURL(mimeType, quality);
        const parts = dataUrl.split(",");
        const binary = atob(parts[1]);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        resolve(new Blob([bytes], { type: mimeType }));
      } catch (err) {
        reject(err);
      }
    });
  }

  function buildPdfBlobFromCanvas(canvas) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      throw new Error("Module PDF indisponible.");
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
      compress: true
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 2;
    const maxW = pageWidth - margin * 2;
    const maxH = pageHeight - margin * 2;

    const ratio = canvas.width / canvas.height;
    let renderW = maxW;
    let renderH = renderW / ratio;

    if (renderH > maxH) {
      renderH = maxH;
      renderW = renderH * ratio;
    }

    const x = (pageWidth - renderW) / 2;
    const y = (pageHeight - renderH) / 2;

    const imgData = canvas.toDataURL("image/jpeg", 0.94);
    doc.addImage(imgData, "JPEG", x, y, renderW, renderH, undefined, "FAST");
    return doc.output("blob");
  }

  async function deliverFileBlob(blob, filename, platform) {
    // iOS Safari et WebViews intégrées bloquent souvent <a download> après un await :
    // la feuille native de partage permet d'enregistrer dans Fichiers / Photos.
    if ((platform.isIOS || platform.isInAppWebView) && navigator.share && navigator.canShare) {
      try {
        const file = new File([blob], filename, { type: blob.type });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: "CV — El Hadji Malick SY"
          });
          return "shared";
        }
      } catch (err) {
        if (err && err.name === "AbortError") {
          return "cancelled";
        }
      }
    }

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();

    // Sur iOS sans Web Share disponible, ouvrir le Blob dans un onglet pour permettre l'enregistrement manuel
    if (platform.isIOS) {
      window.open(blobUrl, "_blank", "noopener");
    }

    setTimeout(function () {
      URL.revokeObjectURL(blobUrl);
    }, 30000);

    return "downloaded";
  }

  async function exportCv(format) {
    if (!sheetEl) return;

    if (!window.htmlToImage) {
      showStatus("Module d'export indisponible hors-ligne. Utilisez Imprimer / Aperçu A4.", true);
      return;
    }

    if (format === "pdf" && (!window.jspdf || !window.jspdf.jsPDF)) {
      showStatus("Module PDF indisponible hors-ligne. Utilisez Imprimer / Aperçu A4.", true);
      return;
    }

    setMenuOpen(false);
    if (menuBtn) menuBtn.disabled = true;
    if (menuLabel) {
      menuLabel.textContent = format === "pdf" ? "Génération PDF..." : "Génération HD...";
    }

    const platform = detectPlatform();
    let stage = null;

    try {
      stage = document.createElement("div");
      stage.className = "cv-export-stage";
      const clone = sheetEl.cloneNode(true);
      clone.style.removeProperty("--cv-scale");
      clone.style.transform = "none";
      stage.appendChild(clone);
      document.body.appendChild(stage);

      await waitCloneAssets(clone);

      const exportHeight = Math.ceil(clone.scrollHeight);
      const canvas = await renderCanvasWithFallback(clone, exportHeight, platform);

      let blob;
      let filename;
      let successLabel;

      if (format === "pdf") {
        blob = buildPdfBlobFromCanvas(canvas);
        filename = "CV-El-Hadji-Malick-SY.pdf";
        successLabel = "CV téléchargé en PDF";
      } else if (format === "jpeg") {
        blob = await canvasToBlob(canvas, "image/jpeg", 0.95);
        filename = "CV-El-Hadji-Malick-SY.jpg";
        successLabel = "CV téléchargé en JPEG HD";
      } else {
        blob = await canvasToBlob(canvas, "image/png");
        filename = "CV-El-Hadji-Malick-SY.png";
        successLabel = "CV téléchargé en PNG HD";
      }

      const outcome = await deliverFileBlob(blob, filename, platform);
      if (outcome !== "cancelled") {
        showStatus(successLabel, false);
      }
    } catch (err) {
      console.error("Erreur export CV:", err);
      const isFileProto = window.location.protocol === "file:";
      showStatus(
        isFileProto
          ? "Ouvrez le CV via un serveur local ou en ligne pour exporter."
          : "Échec de l'export. Réessayez ou utilisez Imprimer / Aperçu A4.",
        true
      );
    } finally {
      if (stage && stage.parentNode) {
        stage.parentNode.removeChild(stage);
      }
      if (menuBtn) menuBtn.disabled = false;
      if (menuLabel) menuLabel.textContent = "Télécharger le CV";
    }
  }

  exportButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      const format = btn.getAttribute("data-export");
      exportCv(format);
    });
  });

  // Déclenchement automatique de l'impression si l'URL contient ?print=1
  const params = new URLSearchParams(window.location.search);
  if (params.get("print") === "1") {
    setTimeout(function () {
      window.print();
    }, 350);
  }
});
