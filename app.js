(() => {
    "use strict";

    const $ = id => document.getElementById(id);
    const drive = window.NarrenturmDrive;
    const home = { screen: "shelves", query: "" };
    const shelfIconNames = [
        "RAZNO", "NEUROHIRURGIJA", "ORL I MFH",
        "CITOLOGIJA", "HEMATOPATOLOGIJA", "GRUDNA I HIRURGIJA DOJKE",
        "KARDIOVASKULARNA HIRURGIJA", "ABDOMINALNA HIRURGIJA", "UROLOGIJA",
        "GINEKOLOGIJA", "PLASTIČNA I ENDOKRINA HIRURGIJA", "ORTOPEDIJA",
    ].map(normalize);
    let route = { ...home };
    let shelves = [];
    let catalogReady = false;
    let loadingCatalog = false;
    let frames = [];
    let frameIndex = 0;
    let imageGeneration = 0;
    let imageUrl = null;
    let imageRequest = null;
    let panel = "";
    let sending = false;
    let sendResult = null;
    let pointerStart = null;

    function normalize(value) {
        return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/đ/g, "dj");
    }

    function shelfById(id) {
        return shelves.find(shelf => shelf.id === id);
    }

    function current() {
        return frames[frameIndex];
    }

    function updateHistory(next, replace = false) {
        if (replace) history.replaceState({ narrenturm: next }, "");
        else history.pushState({ narrenturm: next }, "");
    }

    function navigate(next) {
        route = next;
        updateHistory(next);
        render();
        window.scrollTo(0, 0);
    }

    function goBack() {
        history.back();
    }

    function notice(message = "") {
        $("library-error").textContent = message;
        $("library-error").hidden = !message;
    }

    function showConnection(message, showButton = true) {
        $("connection").hidden = !message;
        $("connection-text").textContent = message;
        $("connect").hidden = !message || !showButton;
    }

    function validCatalog(raw) {
        if (!raw || !Array.isArray(raw.shelves)) throw Error("Neispravna biblioteka.");
        return raw.shelves.map(shelf => ({
            id: String(shelf.id),
            name: String(shelf.name),
            diagnoses: Array.isArray(shelf.diagnoses) ? shelf.diagnoses.map(diagnosis => ({
                id: String(diagnosis.id),
                title: String(diagnosis.title),
                microscopic: String(diagnosis.microscopic ?? ""),
                images: Array.isArray(diagnosis.images) ? diagnosis.images.map(image => ({
                    id: String(image.id),
                    name: String(image.name ?? ""),
                    note: String(image.note ?? ""),
                    noteLinks: Array.isArray(image.noteLinks) ? image.noteLinks.filter(link =>
                        link && typeof link.url === "string"
                    ).map(({ start, end, url }) => ({ start, end, url })) : [],
                })) : [],
            })) : [],
        }));
    }

    async function loadCatalog() {
        if (loadingCatalog) return;
        loadingCatalog = true;
        $("refresh").disabled = true;
        notice("");
        if (!catalogReady) showConnection("Učitavam biblioteku…", false);
        try {
            shelves = validCatalog(await drive.loadCatalog());
            catalogReady = true;
            showConnection("");
            render();
        } catch {
            const message = navigator.onLine ? "Biblioteka trenutno nije dostupna." : "Internet nije dostupan.";
            if (catalogReady) notice(message);
            if (!drive.isConnected()) showConnection("Poveži Google Drive za pristup biblioteci.");
            else if (!catalogReady) {
                showConnection(message + " Pokušaj ponovo.", false);
                $("refresh").hidden = false;
            }
        } finally {
            loadingCatalog = false;
            $("refresh").disabled = false;
        }
    }

    function connectDrive(button, after) {
        if (!drive) return;
        button.disabled = true;
        let connection;
        try {
            connection = drive.connect();
        } catch {
            connection = Promise.reject(Error("Povezivanje nije uspjelo."));
        }
        Promise.resolve(connection).then(() => {
            showConnection("");
            return after();
        }).catch(() => {
            if (route.screen === "viewer") imageProblem("Povezivanje nije uspjelo.");
            else showConnection("Povezivanje nije uspjelo. Pokušaj ponovo.");
        }).finally(() => {
            button.disabled = false;
        });
    }

    function makeShelf(shelf) {
        const button = document.createElement("button");
        button.className = "shelf-card";
        button.type = "button";
        const iconIndex = shelfIconNames.indexOf(normalize(shelf.name));
        if (iconIndex >= 0) {
            const icon = document.createElement("span");
            icon.className = "shelf-card-icon";
            icon.setAttribute("aria-hidden", "true");
            if (iconIndex === 0) {
                icon.classList.add("shelf-card-icon-misc");
            } else if (iconIndex === 3) {
                icon.classList.add("shelf-card-icon-pap");
            } else if (iconIndex === 5 || iconIndex === 10) {
                icon.classList.add("shelf-card-icon-duo");
                const primary = document.createElement("span");
                primary.className = "shelf-card-icon";
                primary.style.backgroundPosition = `${(iconIndex % 3) * 50}% ${Math.floor(iconIndex / 3) * 100 / 3}%`;
                const secondary = document.createElement("span");
                secondary.className = "shelf-card-icon shelf-card-icon-extra";
                secondary.style.backgroundPosition = iconIndex === 5 ? "0% 50%" : "100% 50%";
                icon.append(primary, secondary);
            } else {
                icon.style.backgroundPosition = `${(iconIndex % 3) * 50}% ${Math.floor(iconIndex / 3) * 100 / 3}%`;
            }
            button.setAttribute("aria-label", shelf.name);
            button.title = shelf.name;
            button.append(icon);
        } else {
            button.textContent = shelf.name;
        }
        button.addEventListener("click", () => navigate({ screen: "diagnoses", shelfId: shelf.id, query: "" }));
        return button;
    }

    function makeReferenceRow() {
        const row = document.createElement("div");
        row.className = "reference-row";
        const references = [
            { name: "eBooks", icon: "ebooks.png?v=3", url: "https://drive.google.com/drive/folders/1GcWFS_szOVCEayW45mQpktI8s3CbNp-m?usp=sharing" },
            { name: "CAP", icon: "cap.png?v=3", url: "https://www.cap.org/" },
            { name: "Blue Book", icon: "blue-book.png?v=3", url: "https://tumourclassification.iarc.who.int/home" },
        ];
        for (const reference of references) {
            const link = document.createElement("a");
            const icon = document.createElement("img");
            link.className = "shelf-card reference-card";
            link.href = reference.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.title = reference.name;
            icon.src = reference.icon;
            icon.alt = reference.name;
            icon.width = 40;
            icon.height = 40;
            link.append(icon);
            row.append(link);
        }
        return row;
    }

    function makeDiagnosis(shelf, diagnosis, showShelf) {
        const row = document.createElement("li");
        const button = document.createElement("button");
        const copy = document.createElement("span");
        const title = document.createElement("span");
        const count = document.createElement("span");
        button.className = "diagnosis-row";
        button.type = "button";
        copy.className = "diagnosis-copy";
        title.className = "diagnosis-title";
        title.textContent = diagnosis.title;
        copy.append(title);
        if (showShelf) {
            const name = document.createElement("span");
            name.className = "diagnosis-shelf";
            name.textContent = shelf.name;
            copy.append(name);
        }
        count.className = "diagnosis-count";
        count.textContent = diagnosis.images.length ? String(diagnosis.images.length) : "";
        if (diagnosis.images.length) count.setAttribute("aria-label", "Broj slika " + diagnosis.images.length);
        button.append(copy, count);
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("aria-hidden", "true");
        path.setAttribute("d", "m9 6 6 6-6 6");
        icon.append(path);
        button.append(icon);
        button.addEventListener("click", () => navigate({
            screen: "viewer", shelfId: shelf.id, diagnosisId: diagnosis.id, group: false, frameIndex: 0,
        }));
        row.append(button);
        return row;
    }

    function diagnosisMarker(title) {
        const star = title.indexOf("*");
        const marker = star < 0 ? "" : title.slice(star + 1).trim();
        return /^\p{L}+$/u.test(marker) && marker === marker.toUpperCase() && marker !== marker.toLowerCase()
            ? marker : "";
    }

    function renderDiagnosisFilters(records, visible) {
        const container = $("diagnosis-filters");
        const markers = visible ? [...new Set(records.map(item => diagnosisMarker(item.diagnosis.title)))].sort() : [];
        let selected = route.filter ?? null;
        if (selected !== null && !markers.includes(selected)) {
            selected = null;
            route = { ...route, filter: null };
            updateHistory(route, true);
        }
        container.hidden = !markers.length;
        container.replaceChildren();
        for (const marker of markers) {
            const button = document.createElement("button");
            button.className = "diagnosis-filter";
            button.type = "button";
            button.textContent = marker;
            button.setAttribute("aria-label", marker || "Bez oznake");
            button.setAttribute("aria-pressed", String(selected === marker));
            button.addEventListener("click", () => {
                route = { ...route, filter: (route.filter ?? null) === marker ? null : marker };
                updateHistory(route, true);
                renderLibrary();
            });
            container.append(button);
        }
        return selected;
    }

    function renderLibrary() {
        const shelf = route.screen === "diagnoses" ? shelfById(route.shelfId) : null;
        if (route.screen === "diagnoses" && catalogReady && !shelf) {
            route = { ...home };
            updateHistory(route, true);
        }
        const query = normalize(route.query).trim();
        const showShelves = !shelf && !query;
        $("library").hidden = false;
        $("viewer").hidden = true;
        $("back").hidden = !shelf;
        $("library-title").textContent = shelf ? shelf.name : "Der Narrenturm";
        $("section-name").textContent = shelf ? "Dijagnoze" : "Šalje";
        $("search").value = route.query ?? "";
        $("refresh").hidden = !drive?.isConnected();
        $("group-images").hidden = !shelf;
        $("group-images").disabled = !shelf?.diagnoses.some(diagnosis => diagnosis.images.length);
        $("browse").hidden = !catalogReady;
        $("shelves").hidden = !showShelves;
        $("diagnoses").hidden = showShelves;
        $("shelves").replaceChildren();
        $("diagnoses").replaceChildren();
        if (catalogReady && showShelves) {
            renderDiagnosisFilters([], false);
            $("shelves").append(...shelves.map(makeShelf));
            $("shelves").append(makeReferenceRow());
            $("empty").hidden = shelves.length > 0;
            $("empty").textContent = "Biblioteka je prazna.";
        } else if (catalogReady) {
            const records = [];
            for (const item of shelf ? [shelf] : shelves) {
                for (const diagnosis of item.diagnoses) {
                    if (!query || normalize(diagnosis.title + " " + item.name).includes(query)) {
                        records.push({ shelf: item, diagnosis });
                    }
                }
            }
            const selected = renderDiagnosisFilters(records, Boolean(shelf));
            const rows = records.filter(item => selected === null || diagnosisMarker(item.diagnosis.title) === selected)
                .map(item => makeDiagnosis(item.shelf, item.diagnosis, !shelf));
            $("diagnoses").append(...rows);
            $("empty").hidden = rows.length > 0;
            $("empty").textContent = query ? "Nema rezultata pretrage." : "Nema dijagnoza u ovoj grupi.";
        }
        if (drive && !drive.isConnected()) showConnection("Poveži Google Drive za pristup biblioteci.");
    }

    function clearPhoto() {
        imageGeneration++;
        if (imageRequest) imageRequest.abort();
        imageRequest = null;
        $("photo").hidden = true;
        $("photo").removeAttribute("src");
        $("photo").onload = null;
        $("photo").onerror = null;
        if (imageUrl) URL.revokeObjectURL(imageUrl);
        imageUrl = null;
    }

    function showPhotoMessage(message, retry = false) {
        $("photo-state").hidden = false;
        $("photo-message").textContent = message;
        $("retry-image").hidden = !retry;
        $("retry-image").textContent = drive?.isConnected() ? "Učitaj ponovo" : "Poveži Drive";
    }

    function imageProblem(message) {
        showPhotoMessage(message, true);
    }

    async function loadCurrentImage() {
        clearPhoto();
        const selected = current();
        if (!selected?.image) {
            showPhotoMessage("Za ovu dijagnozu nema slika.");
            return;
        }
        const expected = imageGeneration;
        showPhotoMessage("Učitavam sliku…");
        try {
            if (!drive?.isConnected()) {
                imageProblem("Drive veza je istekla.");
                return;
            }
            imageRequest = new AbortController();
            const blob = await drive.loadImage(selected.image.id, { signal: imageRequest.signal });
            if (expected !== imageGeneration) return;
            imageRequest = null;
            imageUrl = URL.createObjectURL(blob);
            const photo = $("photo");
            photo.alt = selected.diagnosis.title;
            photo.onload = () => {
                if (expected !== imageGeneration) return;
                photo.hidden = false;
                $("photo-state").hidden = true;
            };
            photo.onerror = () => {
                if (expected !== imageGeneration) return;
                clearPhoto();
                imageProblem("Slika nije dostupna.");
            };
            photo.src = imageUrl;
        } catch {
            if (expected !== imageGeneration) return;
            imageProblem(drive?.isConnected() ? "Slika nije dostupna." : "Drive veza je istekla.");
        }
    }

    function groupTarget(direction) {
        if (!route.group || !current()) return -1;
        const currentId = current().diagnosis.id;
        if (direction > 0) return frames.findIndex((frame, index) => index > frameIndex && frame.diagnosis.id !== currentId);
        let index = frameIndex - 1;
        while (index >= 0 && frames[index].diagnosis.id === currentId) index--;
        if (index < 0) return -1;
        return frames.findIndex(frame => frame.diagnosis.id === frames[index].diagnosis.id);
    }

    function diagnosisKey() {
        return current() ? route.shelfId + "|" + current().diagnosis.id : "";
    }

    function updateSendStatus() {
        const relevant = panel === "M" && sendResult?.key === diagnosisKey();
        $("send-status").hidden = !relevant;
        $("send-status").textContent = relevant ? sendResult.message : "";
        $("send-status").classList.toggle("error", Boolean(relevant && sendResult.error));
        $("send").disabled = sending || !current()?.diagnosis.microscopic.trim();
    }

    function noteOffset(text, index) {
        if (Number.isInteger(index)) return index >= 0 && index <= text.length ? index : null;
        if (typeof index !== "string") return null;
        const match = /^([1-9]\d*)\.(\d+)$/.exec(index);
        if (!match) return null;
        const line = Number(match[1]);
        const column = Number(match[2]);
        const lines = text.split("\n");
        // Tk Text indices include an implicit final newline beyond the stored text.
        if (line === lines.length + 1 && column === 0) return text.length;
        if (line > lines.length || column > lines[line - 1].length) return null;
        return lines.slice(0, line - 1).reduce((offset, value) => offset + value.length + 1, 0) + column;
    }

    function noteLinkTarget(value) {
        try {
            const target = new URL(value);
            if (target.protocol === "https:" || target.protocol === "http:") return { url: target.href, pdf: false };
            if (target.protocol === "file:" && /\.pdf$/i.test(decodeURIComponent(target.pathname))) {
                return { url: target.href, pdf: true };
            }
        } catch (_) { /* Invalid links remain readable as ordinary text. */ }
        return null;
    }

    function renderNote(content, image) {
        if (!image.note) {
            content.textContent = "Nema napomena uz ovu sliku.";
            return;
        }
        const note = image.note;
        const links = (image.noteLinks || []).map(link => ({
            start: noteOffset(note, link.start),
            end: noteOffset(note, link.end),
            target: noteLinkTarget(link.url),
        })).filter(link => link.target && link.start !== null && link.end !== null && link.end > link.start)
            .sort((a, b) => a.start - b.start || b.end - a.end);
        const fragment = document.createDocumentFragment();
        let position = 0;
        for (const { start, end, target } of links) {
            if (start < position) continue; // Overlapping links cannot be nested.
            fragment.append(document.createTextNode(note.slice(position, start)));
            const anchor = document.createElement("a");
            anchor.className = "note-link";
            anchor.textContent = note.slice(start, end);
            if (target.pdf) {
                anchor.href = "#";
                anchor.addEventListener("click", event => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (typeof window.NarrenturmPdf?.open === "function") {
                        window.NarrenturmPdf.open(target.url);
                    } else {
                        window.alert("PDF pregled nije dostupan. Osvježi aplikaciju.");
                    }
                });
            } else {
                anchor.href = target.url;
                anchor.target = "_blank";
                anchor.rel = "noopener noreferrer";
            }
            fragment.append(anchor);
            position = end;
        }
        fragment.append(document.createTextNode(note.slice(position)));
        content.replaceChildren(fragment);
    }

    function showText(which) {
        if (panel === which) {
            closeText();
            return;
        }
        const selected = current();
        if (!selected || (which === "N" && !selected.image)) return;
        panel = which;
        $("text-panel").hidden = false;
        $("text-title").textContent = which === "M" ? "Mikroskopski" : "Napomene";
        $("text-panel").setAttribute("aria-label", $("text-title").textContent);
        $("show-m").setAttribute("aria-pressed", String(which === "M"));
        $("show-n").setAttribute("aria-pressed", String(which === "N"));
        const content = $("text-content");
        if (which === "M") content.textContent = selected.diagnosis.microscopic || "Nema mikroskopskog opisa.";
        else renderNote(content, selected.image);
        content.scrollTop = 0;
        $("send").hidden = which !== "M";
        updateSendStatus();
    }

    function closeText() {
        panel = "";
        $("text-panel").hidden = true;
        $("show-m").setAttribute("aria-pressed", "false");
        $("show-n").setAttribute("aria-pressed", "false");
    }

    function displayFrame() {
        const selected = current();
        if (!selected) return;
        closeText();
        $("viewer-title").textContent = selected.diagnosis.title;
        $("image-count").textContent = selected.image
            ? "Slika " + (selected.imageIndex + 1) + " / " + selected.diagnosis.images.length
            : "Bez slika";
        $("show-n").disabled = !selected.image;
        $("previous-image").disabled = frameIndex <= 0;
        $("next-image").disabled = frameIndex >= frames.length - 1;
        $("previous-diagnosis").disabled = groupTarget(-1) < 0;
        $("next-diagnosis").disabled = groupTarget(1) < 0;
        void loadCurrentImage();
        if (!selected.image) showText("M");
    }

    function renderViewer() {
        const shelf = shelfById(route.shelfId);
        const diagnoses = route.group ? shelf?.diagnoses : shelf?.diagnoses.filter(diagnosis => diagnosis.id === route.diagnosisId);
        if (!diagnoses?.length) {
            route = { ...home };
            updateHistory(route, true);
            renderLibrary();
            return;
        }
        frames = diagnoses.flatMap(diagnosis => diagnosis.images.length
            ? diagnosis.images.map((image, imageIndex) => ({ diagnosis, image, imageIndex }))
            : route.group ? [] : [{ diagnosis, image: null, imageIndex: 0 }]);
        if (!frames.length) {
            route = { screen: "diagnoses", shelfId: shelf.id, query: "" };
            updateHistory(route, true);
            renderLibrary();
            return;
        }
        frameIndex = Math.max(0, Math.min(route.frameIndex ?? 0, frames.length - 1));
        $("library").hidden = true;
        $("viewer").hidden = false;
        $("viewer-shelf").textContent = shelf.name;
        $("diagnosis-controls").hidden = !route.group;
        displayFrame();
    }

    function render() {
        if (route.screen === "viewer" && catalogReady) renderViewer();
        else {
            clearPhoto();
            closeText();
            frames = [];
            renderLibrary();
        }
    }

    function moveTo(index) {
        if (index < 0 || index >= frames.length || index === frameIndex) return;
        frameIndex = index;
        route = { ...route, frameIndex };
        updateHistory(route, true);
        displayFrame();
    }

    function sendModlica() {
        const diagnosis = current()?.diagnosis;
        if (sending || !diagnosis?.microscopic.trim()) return;
        const key = diagnosisKey();
        const title = diagnosis.title;
        const microscopic = diagnosis.microscopic;
        sending = true;
        sendResult = { key, message: "Šaljem modlicu…", error: false };
        updateSendStatus();
        let request;
        try {
            request = drive.sendModlica({ title, microscopic });
        } catch {
            request = Promise.reject(Error("Slanje nije uspjelo."));
        }
        Promise.resolve(request).then(() => {
            sendResult = { key, message: "Modlica je poslata.", error: false };
        }).catch(() => {
            sendResult = { key, message: "Slanje nije uspjelo. Pokušaj ponovo.", error: true };
        }).finally(() => {
            sending = false;
            updateSendStatus();
        });
    }

    $("back").addEventListener("click", goBack);
    $("viewer-back").addEventListener("click", goBack);
    $("connect").addEventListener("click", () => connectDrive($("connect"), loadCatalog));
    $("refresh").addEventListener("click", () => {
        if (drive?.isConnected()) void loadCatalog();
        else connectDrive($("refresh"), loadCatalog);
    });
    $("search").addEventListener("input", event => {
        route = { ...route, query: event.target.value };
        updateHistory(route, true);
        renderLibrary();
    });
    $("group-images").addEventListener("click", () => navigate({
        screen: "viewer", shelfId: route.shelfId, group: true, frameIndex: 0,
    }));
    $("retry-image").addEventListener("click", () => {
        if (drive?.isConnected()) void loadCurrentImage();
        else connectDrive($("retry-image"), () => {
            if (route.screen === "viewer") void loadCurrentImage();
        });
    });
    $("show-m").addEventListener("click", () => showText("M"));
    $("show-n").addEventListener("click", () => showText("N"));
    $("close-text").addEventListener("click", closeText);
    $("send").addEventListener("click", sendModlica);
    $("previous-image").addEventListener("click", () => moveTo(frameIndex - 1));
    $("next-image").addEventListener("click", () => moveTo(frameIndex + 1));
    $("previous-diagnosis").addEventListener("click", () => moveTo(groupTarget(-1)));
    $("next-diagnosis").addEventListener("click", () => moveTo(groupTarget(1)));

    const photoZone = $("photo-zone");
    photoZone.addEventListener("pointerdown", event => {
        if (!event.isPrimary || event.button !== 0 || event.target.closest("button") || panel || window.NarrenturmPdf?.isOpen?.()) return;
        pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
        photoZone.setPointerCapture(event.pointerId);
    });
    photoZone.addEventListener("pointerup", event => {
        if (!pointerStart || pointerStart.id !== event.pointerId) return;
        if (window.NarrenturmPdf?.isOpen?.()) {
            pointerStart = null;
            return;
        }
        const dx = event.clientX - pointerStart.x;
        const dy = event.clientY - pointerStart.y;
        pointerStart = null;
        if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            moveTo(frameIndex + (dx < 0 ? 1 : -1));
        } else if (route.group && Math.abs(dy) >= 45 && Math.abs(dy) > Math.abs(dx) * 1.2) {
            moveTo(groupTarget(dy < 0 ? 1 : -1));
        }
    });
    photoZone.addEventListener("pointercancel", () => { pointerStart = null; });
    photoZone.addEventListener("lostpointercapture", () => { pointerStart = null; });

    window.addEventListener("popstate", event => {
        route = event.state?.narrenturm ?? { ...home };
        render();
    });
    window.addEventListener("keydown", event => {
        if (route.screen !== "viewer" || window.NarrenturmPdf?.isOpen?.()) return;
        if (event.key === "Escape") {
            if (panel) closeText();
            else goBack();
        } else if (!panel && event.key === "ArrowLeft") {
            event.preventDefault();
            moveTo(frameIndex - 1);
        } else if (!panel && event.key === "ArrowRight") {
            event.preventDefault();
            moveTo(frameIndex + 1);
        } else if (!panel && route.group && event.key === "ArrowDown") {
            event.preventDefault();
            moveTo(groupTarget(1));
        } else if (!panel && route.group && event.key === "ArrowUp") {
            event.preventDefault();
            moveTo(groupTarget(-1));
        }
    });
    window.addEventListener("pagehide", clearPhoto);
    window.addEventListener("pageshow", event => {
        if (!event.persisted) return;
        if (route.screen === "viewer") void loadCurrentImage();
        else if (sending) return;
        else if (drive?.isConnected()) void loadCatalog();
        else if (drive) showConnection("Poveži Google Drive za pristup biblioteci.");
    });
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible" || route.screen === "viewer" || !drive || sending) return;
        if (drive.isConnected()) void loadCatalog();
        else showConnection("Poveži Google Drive za pristup biblioteci.");
    });

    updateHistory(route, true);
    if (drive?.isConnected()) void loadCatalog();
    else if (drive) showConnection("Poveži Google Drive za pristup biblioteci.");
    else showConnection("Drive veza nije spremna. Osvježi aplikaciju.", false);
})();
