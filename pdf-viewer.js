(() => {
    "use strict";
    const $ = id => document.getElementById(id);
    let active = null;
    let pdfjsPromise = null;
    let closingHistory = false;
    let resizeTimer = 0;

    function pdfjs() {
        if (!pdfjsPromise) {
            pdfjsPromise = import("./pdfjs/pdf.min.mjs").then(module => {
                module.GlobalWorkerOptions.workerSrc = new URL("pdfjs/pdf.worker.min.mjs", document.baseURI).href;
                return module;
            }).catch(error => {
                pdfjsPromise = null;
                throw error;
            });
        }
        return pdfjsPromise;
    }

    function status(message = "") { $("pdf-status").textContent = message; }

    function updateControls(state) {
        const count = state?.document?.numPages || 0;
        const page = state?.page || 1;
        $("pdf-page").disabled = !count;
        $("pdf-page").value = count ? String(page) : "";
        $("pdf-page").max = count || 1;
        $("pdf-total").textContent = count ? `/ ${count}` : "";
        $("pdf-previous").disabled = !count || page <= 1;
        $("pdf-next").disabled = !count || page >= count;
    }

    function createRangeTransport(library, state, reference, length) {
        const controller = new AbortController();
        state.rangeController = controller;
        const transport = new library.PDFDataRangeTransport(length, null, true, reference.name);
        transport.requestDataRange = (begin, end) => {
            window.NarrenturmDrive.readPdfRange(reference.id, begin, end, { signal: controller.signal }).then(bytes => {
                if (!controller.signal.aborted) transport.onDataRange(begin, bytes);
            }).catch(error => {
                if (controller.signal.aborted || active !== state) return;
                state.rangeError = error;
                controller.abort();
                void state.loadingTask?.destroy().catch(() => {});
                status(error?.message || "PDF trenutno nije dostupan.");
            });
        };
        transport.abort = () => controller.abort();
        return transport;
    }

    async function renderPage(state, requestedPage) {
        if (!state?.document || active !== state) return;
        const pageNumber = Math.min(state.document.numPages, Math.max(1, Math.trunc(Number(requestedPage) || 1)));
        state.page = pageNumber;
        updateControls(state);
        const sequence = ++state.renderSequence;
        state.renderTask?.cancel();
        state.renderTask = null;
        status("Učitavam stranicu…");
        try {
            const page = await state.document.getPage(pageNumber);
            if (active !== state || sequence !== state.renderSequence) return;
            const original = page.getViewport({ scale: 1 });
            const width = Math.max(1, $("pdf-scroll").clientWidth - 12);
            const viewport = page.getViewport({ scale: width / original.width });
            const pixels = Math.max(1, viewport.width * viewport.height);
            const pixelRatio = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(12000000 / pixels));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
            canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
            canvas.style.width = `${viewport.width}px`;
            canvas.style.height = `${viewport.height}px`;
            canvas.setAttribute("aria-label", `PDF stranica ${pageNumber}`);
            const renderTask = page.render({
                canvasContext: canvas.getContext("2d"),
                viewport,
                transform: [pixelRatio, 0, 0, pixelRatio, 0, 0],
            });
            state.renderTask = renderTask;
            await renderTask.promise;
            if (active !== state || sequence !== state.renderSequence) return;
            state.renderTask = null;
            $("pdf-page-container").replaceChildren(canvas);
            $("pdf-scroll").scrollTop = 0;
            status();
        } catch (error) {
            if (active === state && sequence === state.renderSequence && error?.name !== "RenderingCancelledException") {
                status("Stranica trenutno nije dostupna.");
            }
        }
    }

    function hideViewer() {
        const state = active;
        if (!state) return;
        active = null;
        clearTimeout(resizeTimer);
        state.renderTask?.cancel();
        state.rangeController?.abort();
        if (state.loadingTask) void state.loadingTask.destroy().catch(() => {});
        $("pdf-viewer").hidden = true;
        $("pdf-page-container").replaceChildren();
        $("pdf-drive-link").removeAttribute("href");
        status();
        if (state.focused instanceof HTMLElement && state.focused.isConnected) state.focused.focus();
    }

    function close() {
        if (!active) return;
        hideViewer();
        if (history.state?.narrenturmPdf) {
            closingHistory = true;
            history.back();
        }
    }

    async function open(url) {
        if (active) return;
        const state = { focused: document.activeElement, page: 1, renderSequence: 0 };
        active = state;
        $("pdf-title").textContent = "PDF";
        $("pdf-drive-link").hidden = true;
        $("pdf-page-container").replaceChildren();
        updateControls(null);
        $("pdf-viewer").hidden = false;
        $("pdf-close").focus();
        status("Učitavam PDF…");
        try { history.pushState({ ...(history.state || {}), narrenturmPdf: true }, ""); } catch (_) {}
        try {
            const reference = await window.NarrenturmDrive.resolvePdfLink(url);
            if (active !== state) return;
            $("pdf-title").textContent = reference.name;
            $("pdf-drive-link").href = reference.previewUrl;
            $("pdf-drive-link").hidden = false;
            const library = await pdfjs();
            if (active !== state) return;
            const source = await window.NarrenturmDrive.getPdfSource(reference.id);
            if (active !== state) return;
            const pdfInput = Number.isSafeInteger(source.length) && source.length > 0
                ? { range: createRangeTransport(library, state, reference, source.length), length: source.length }
                : source;
            const task = library.getDocument({
                ...pdfInput,
                disableAutoFetch: true,
                disableStream: true,
                isEvalSupported: false,
                rangeChunkSize: 256 * 1024,
            });
            state.loadingTask = task;
            state.document = await task.promise;
            if (active !== state) return;
            await renderPage(state, reference.page);
        } catch (error) {
            if (active !== state) return;
            const message = state.rangeError?.message || error?.message;
            status(message === "Failed to fetch" ? "PDF trenutno nije dostupan." :
                (message || "PDF trenutno nije dostupan."));
        }
    }

    $("pdf-close").addEventListener("click", close);
    $("pdf-previous").addEventListener("click", () => { if (active) void renderPage(active, active.page - 1); });
    $("pdf-next").addEventListener("click", () => { if (active) void renderPage(active, active.page + 1); });
    $("pdf-page").addEventListener("change", event => { if (active) void renderPage(active, event.target.value); });
    $("pdf-page").addEventListener("keydown", event => {
        if (event.key === "Enter" && active) { event.preventDefault(); void renderPage(active, event.target.value); }
    });
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        if (active?.document) resizeTimer = setTimeout(() => { if (active) void renderPage(active, active.page); }, 150);
    });
    window.addEventListener("keydown", event => {
        if (active && event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); close(); }
    }, true);
    window.addEventListener("popstate", event => {
        if (active || closingHistory) {
            closingHistory = false;
            hideViewer();
            event.stopImmediatePropagation();
        }
    }, true);

    window.NarrenturmPdf = Object.freeze({ open, isOpen: () => Boolean(active), close });
})();
