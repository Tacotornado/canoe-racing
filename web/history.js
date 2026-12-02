(function () {
  "use strict";

  const elements = {
    form: document.querySelector("#history-filter-form"),
    athlete: document.querySelector("#history-athlete"),
    fromDate: document.querySelector("#history-from-date"),
    toDate: document.querySelector("#history-to-date"),
    search: document.querySelector("#history-search"),
    status: document.querySelector("#history-status"),
    results: document.querySelector("#history-results"),
    importForm: document.querySelector("#history-import-form"),
    importFile: document.querySelector("#history-import-file"),
    importAthlete: document.querySelector("#history-import-athlete"),
    importNote: document.querySelector("#history-import-note"),
    importSubmit: document.querySelector("#history-import-submit"),
    importStatus: document.querySelector("#history-import-status"),
  };

  const maxImportBytes = 10 * 1024 * 1024;

  async function requestJson(path) {
    const response = await fetch(path, {
      headers: { Accept: "application/json" },
    });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body.message || `Request failed with HTTP ${response.status}`);
    }
    return body;
  }

  function formatDateTime(value) {
    if (!value) return "Unknown";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
  }

  function addText(parent, tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  }

  function renderSampleDetails(parent, session) {
    const details = document.createElement("details");
    details.className = "raw-session-details";
    addText(
      details,
      "summary",
      "",
      `View all ${session.samples.length} raw samples`,
    );
    const pre = document.createElement("pre");
    pre.className = "raw-samples";
    pre.textContent = JSON.stringify(session.samples, null, 2);
    details.append(pre);
    parent.append(details);
  }

  async function loadSession(summary, button) {
    button.disabled = true;
    button.textContent = "Loading...";
    try {
      const session = await requestJson(
        `/api/sessions/${encodeURIComponent(summary.sessionId)}`,
      );
      const card = button.closest(".history-card");
      const detail = document.createElement("div");
      detail.className = "history-session-detail";
      addText(
        detail,
        "p",
        "helper",
        `${session.acceptedSampleCount} sample(s) retrieved; status: ${session.status}.`,
      );
      renderSampleDetails(detail, session);
      const previous = card.querySelector(".history-session-detail");
      if (previous) previous.remove();
      card.append(detail);
      button.textContent = "Reload raw samples";
    } catch (error) {
      button.disabled = false;
      button.textContent = `Could not load: ${error.message}`;
      return;
    }
    button.disabled = false;
  }

  function renderSessions(sessions) {
    elements.results.replaceChildren();
    if (sessions.length === 0) {
      addText(
        elements.results,
        "p",
        "status-line",
        "No completed sessions match these filters.",
      );
      return;
    }
    for (const session of sessions) {
      const card = document.createElement("article");
      card.className = "card history-card";
      const sourceLabel =
        session.captureMethod === "sensor-csv-import"
          ? "DOT sensor CSV import"
          : session.source;
      const packetCounterGaps = session.packetCounterGaps || [];
      const gapLabel = packetCounterGaps.length
        ? ` · sensor packet-counter gaps ${packetCounterGaps
            .map((gap) => `${gap.start}-${gap.end}`)
            .join(", ")}`
        : "";
      const heading = addText(
        card,
        "h2",
        "",
        session.athleteName || "Athlete not assigned",
      );
      heading.id = `session-${session.sessionId}`;
      addText(
        card,
        "p",
        "history-meta",
        `${formatDateTime(session.completedAt)} · ${session.sampleCount} sample(s) · ${sourceLabel}${gapLabel}`,
      );
      if (session.note) {
        addText(card, "p", "history-note", session.note);
      }
      const actions = document.createElement("div");
      actions.className = "history-actions";
      const viewButton = addText(
        card,
        "button",
        "button button-primary",
        "View metrics & waveform",
      );
      viewButton.type = "button";
      viewButton.addEventListener("click", () => openSessionDetail(session));
      const rawButton = addText(
        card,
        "button",
        "button button-secondary",
        "Load raw samples",
      );
      rawButton.type = "button";
      rawButton.addEventListener("click", () => loadSession(session, rawButton));
      const exportLink = addText(
        actions,
        "a",
        "button button-secondary",
        "Export CSV",
      );
      exportLink.href = `/api/sessions/${encodeURIComponent(session.sessionId)}/export.csv`;
      actions.prepend(viewButton);
      actions.prepend(rawButton);
      card.append(actions);
      elements.results.append(card);
    }
    if (sessions.length === 100) {
      addText(
        elements.results,
        "p",
        "helper",
        "Showing the 100 most recent matches. Narrow the date range to find older sessions.",
      );
    }
  }

  const detailModal = document.querySelector("#session-detail-modal");
  const detailCloseBtn = document.querySelector("#session-detail-close");
  const detailCloseBtnFooter = document.querySelector("#session-detail-close-btn");

  function closeSessionDetail() {
    detailModal.hidden = true;
  }

  detailCloseBtn.addEventListener("click", closeSessionDetail);
  detailCloseBtnFooter.addEventListener("click", closeSessionDetail);
  detailModal.addEventListener("click", (event) => {
    if (event.target === detailModal) closeSessionDetail();
  });

  const DEFAULT_CHART_WINDOW = 400;
  const AXIS_COLORS = { x: "#61dfbd", y: "#f2c466", z: "#c39bff" };

  function drawSessionChart(canvas, samples, axis, field, viewStart, viewEnd) {
    const ctx = canvas.getContext("2d");
    const width = canvas.width;
    const height = canvas.height;
    
    ctx.fillStyle = "#10171a";
    ctx.fillRect(0, 0, width, height);

    if (samples.length === 0) {
      ctx.fillStyle = "#9aabaa";
      ctx.font = "14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No data", width / 2, height / 2);
      return;
    }

    ctx.strokeStyle = "#2c393b";
    ctx.lineWidth = 1;
    for (let row = 1; row < 4; row += 1) {
      const y = (height * row) / 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const first = Math.max(0, viewStart);
    const last = Math.min(samples.length - 1, viewEnd);
    if (last < first) return;

    const axes = axis === "all" ? ["x", "y", "z"] : [axis];
    
    let minimum = Infinity;
    let maximum = -Infinity;
    for (let index = first; index <= last; index += 1) {
      for (const ax of axes) {
        const value = samples[index]?.[field]?.[ax];
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        minimum = Math.min(minimum, value);
        maximum = Math.max(maximum, value);
      }
    }
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) return;
    const range = Math.max(maximum - minimum, 0.001);
    
    for (const ax of axes) {
      ctx.strokeStyle = AXIS_COLORS[ax];
      ctx.lineWidth = 2;
      ctx.fillStyle = AXIS_COLORS[ax];
      ctx.beginPath();
      let hasCurrentPoint = false;
      let pointCount = 0;
      let singlePoint = null;
      for (let index = first; index <= last; index += 1) {
        const value = samples[index]?.[field]?.[ax];
        if (typeof value !== "number" || !Number.isFinite(value)) {
          hasCurrentPoint = false;
          continue;
        }
        const x =
          last === first ? width / 2 : ((index - first) / (last - first)) * width;
        const y = height - 8 - ((value - minimum) / range) * (height - 16);
        if (hasCurrentPoint) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        hasCurrentPoint = true;
        pointCount += 1;
        singlePoint = { x, y };
      }
      ctx.stroke();
      if (pointCount === 1 && singlePoint) {
        ctx.beginPath();
        ctx.arc(singlePoint.x, singlePoint.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function updateChartNavigator(name, samples, view) {
    const rangeTrack = document.querySelector(`#session-detail-${name}-range-track`);
    const rangeSelection = document.querySelector(`#session-detail-${name}-range-selection`);
    const rangeLabel = document.querySelector(`#session-detail-${name}-range-label`);
    const startHandle = document.querySelector(`#session-detail-${name}-range-start`);
    const endHandle = document.querySelector(`#session-detail-${name}-range-end`);
    
    if (!rangeTrack) return;

    const sampleCount = samples.length;
    const lastIndex = Math.max(0, sampleCount - 1);

    const startPercent = sampleCount > 1 ? (view.start / lastIndex) * 100 : 0;
    const endPercent = sampleCount > 1 ? (view.end / lastIndex) * 100 : 100;
    rangeSelection.style.left = `${startPercent}%`;
    rangeSelection.style.width = `${Math.max(0, endPercent - startPercent)}%`;
    startHandle.style.left = `${startPercent}%`;
    endHandle.style.left = `${endPercent}%`;

    const firstSample = samples[view.start];
    const lastSample = samples[view.end];
    if (sampleCount === 0 || !firstSample || !lastSample) {
      rangeLabel.textContent = "No readings yet";
    } else {
      const firstIndex = view.start + 1;
      const lastSampleIndex = view.end + 1;
      rangeLabel.textContent = `Samples ${firstIndex}-${lastSampleIndex} of ${sampleCount}`;
    }

    startHandle.setAttribute("aria-valuemin", "0");
    startHandle.setAttribute("aria-valuemax", String(Math.max(0, view.end - 1)));
    startHandle.setAttribute("aria-valuenow", String(view.start));
    startHandle.setAttribute("aria-valuetext", sampleCount ? `Sample ${view.start + 1} of ${sampleCount}` : "No samples");
    
    endHandle.setAttribute("aria-valuemin", String(Math.min(lastIndex, view.start + 1)));
    endHandle.setAttribute("aria-valuemax", String(lastIndex));
    endHandle.setAttribute("aria-valuenow", String(view.end));
    endHandle.setAttribute("aria-valuetext", sampleCount ? `Sample ${view.end + 1} of ${sampleCount}` : "No samples");
    
    startHandle.tabIndex = sampleCount > 1 ? 0 : -1;
    endHandle.tabIndex = sampleCount > 1 ? 0 : -1;
  }

  function indexAtChartPointer(rangeTrack, clientX, lastIndex) {
    const bounds = rangeTrack.getBoundingClientRect();
    if (lastIndex < 1 || bounds.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width));
    return Math.round(ratio * lastIndex);
  }

  async function openSessionDetail(summary) {
    const detailId = document.querySelector("#session-detail-id");
    const detailAthlete = document.querySelector("#session-detail-athlete");
    const detailDate = document.querySelector("#session-detail-date");
    const detailCount = document.querySelector("#session-detail-count");
    const detailNote = document.querySelector("#session-detail-note");
    const accelCanvas = document.querySelector("#session-detail-accel-chart");
    const gyroCanvas = document.querySelector("#session-detail-gyro-chart");
    const accelAxis = document.querySelector("#session-detail-accel-axis");
    const gyroAxis = document.querySelector("#session-detail-gyro-axis");
    const exportBtn = document.querySelector("#session-detail-export");

    detailId.textContent = summary.sessionId;
    detailAthlete.textContent = summary.athleteName || "Not assigned";
    detailDate.textContent = formatDateTime(summary.completedAt);
    detailCount.textContent = summary.sampleCount;
    detailNote.textContent = summary.note || "No note";

    exportBtn.href = `/api/sessions/${encodeURIComponent(summary.sessionId)}/export.csv`;
    exportBtn.onclick = () => {
      window.location.href = exportBtn.href;
    };

    detailModal.hidden = false;

    try {
      const session = await requestJson(
        `/api/sessions/${encodeURIComponent(summary.sessionId)}`,
      );

      const samples = session.samples;
      const sampleCount = samples.length;
      
      const accelView = {
        start: 0,
        end: Math.min(sampleCount - 1, DEFAULT_CHART_WINDOW - 1),
        drag: null,
      };
      
      const gyroView = {
        start: 0,
        end: Math.min(sampleCount - 1, DEFAULT_CHART_WINDOW - 1),
        drag: null,
      };

      const redrawAccel = () => {
        drawSessionChart(accelCanvas, samples, accelAxis.value, "acceleration", accelView.start, accelView.end);
        updateChartNavigator("accel", samples, accelView);
      };

      const redrawGyro = () => {
        drawSessionChart(gyroCanvas, samples, gyroAxis.value, "gyroscope", gyroView.start, gyroView.end);
        updateChartNavigator("gyro", samples, gyroView);
      };

      accelAxis.addEventListener("change", redrawAccel);
      gyroAxis.addEventListener("change", redrawGyro);

      redrawAccel();
      redrawGyro();

      const accelRangeTrack = document.querySelector("#session-detail-accel-range-track");
      const gyroRangeTrack = document.querySelector("#session-detail-gyro-range-track");

      for (const [trackElement, view, redrawFunc] of [
        [accelRangeTrack, accelView, redrawAccel],
        [gyroRangeTrack, gyroView, redrawGyro],
      ]) {
        if (!trackElement) continue;

        trackElement.addEventListener("pointerdown", (event) => {
          const target = event.target instanceof Element ? event.target : null;
          const handle = target?.closest("[data-edge]");
          const selection = target?.closest(".chart-range-selection");
          let edge = handle?.dataset.edge || null;
          if (!edge && selection) {
            edge = "pan";
          }
          if (!edge) return;

          view.drag = {
            pointerId: event.pointerId,
            edge,
            startX: event.clientX,
            startStart: view.start,
            startEnd: view.end,
          };
          event.preventDefault();
        });

        trackElement.addEventListener("pointermove", (event) => {
          const drag = view.drag;
          if (!drag || drag.pointerId !== event.pointerId) return;
          const lastIndex = sampleCount - 1;
          
          if (drag.edge === "pan") {
            const delta = indexAtChartPointer(trackElement, event.clientX, lastIndex) - 
                         indexAtChartPointer(trackElement, drag.startX, lastIndex);
            const span = drag.startEnd - drag.startStart;
            view.start = Math.max(0, Math.min(lastIndex - span, drag.startStart + delta));
            view.end = view.start + span;
          } else {
            const index = indexAtChartPointer(trackElement, event.clientX, lastIndex);
            if (drag.edge === "start") {
              view.start = Math.max(0, Math.min(index, view.end - 1));
            } else {
              view.end = Math.min(lastIndex, Math.max(index, view.start + 1));
            }
          }
          
          redrawFunc();
        });

        const endDrag = (event) => {
          if (view.drag?.pointerId === event.pointerId) view.drag = null;
        };
        trackElement.addEventListener("pointerup", endDrag);
        trackElement.addEventListener("pointercancel", endDrag);
      }
    } catch (error) {
      detailNote.textContent = `Error loading session: ${error.message}`;
    }
  }

  async function searchSessions(event) {
    if (event) event.preventDefault();
    if (
      elements.fromDate.value &&
      elements.toDate.value &&
      elements.fromDate.value > elements.toDate.value
    ) {
      elements.status.textContent = "From date must not be after to date.";
      return;
    }
    elements.search.disabled = true;
    elements.status.textContent = "Searching completed sessions...";
    const query = new URLSearchParams();
    if (elements.athlete.value) query.set("athleteId", elements.athlete.value);
    if (elements.fromDate.value) query.set("fromDate", elements.fromDate.value);
    if (elements.toDate.value) query.set("toDate", elements.toDate.value);
    try {
      const result = await requestJson(`/api/sessions?${query.toString()}`);
      renderSessions(result.sessions);
      elements.status.textContent =
        `${result.sessions.length} matching completed session(s).`;
    } catch (error) {
      elements.results.replaceChildren();
      elements.status.textContent = `Could not search sessions: ${error.message}`;
    } finally {
      elements.search.disabled = false;
    }
  }

  async function importDotCsv(event) {
    event.preventDefault();
    const file = elements.importFile.files[0];
    if (!file || !elements.importAthlete.value) {
      elements.importStatus.textContent = "Choose a CSV file and an athlete.";
      return;
    }

    elements.importSubmit.disabled = true;
    elements.importStatus.textContent = "Reading and validating the export...";
    try {
      const csvText = await file.text();
      const body = JSON.stringify({
        athleteId: elements.importAthlete.value,
        note: elements.importNote.value,
        csvText,
      });
      if (new Blob([body]).size > maxImportBytes) {
        throw new Error("The CSV is too large to import (maximum 10 MiB).");
      }

      elements.importStatus.textContent =
        "Uploading and saving the session; keep this page open...";
      const response = await fetch("/api/sessions/import", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body,
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(
          result.message || `Import failed with HTTP ${response.status}`,
        );
      }

      const gaps = result.packetCounterGaps.length
        ? ` Sensor packet-counter gaps: ${result.packetCounterGaps
            .map((gap) => `${gap.start}-${gap.end}`)
            .join(", ")}.`
        : "";
      elements.importStatus.textContent =
        `${result.idempotent ? "Already imported" : "Imported"} ${result.sampleCount} sample(s) for ${result.athleteName}; ` +
        `recording ended ${formatDateTime(result.completedAt)}.${gaps}`;
      await searchSessions();
      elements.importFile.value = "";
    } catch (error) {
      elements.importStatus.textContent = `Import failed: ${error.message}`;
    } finally {
      elements.importSubmit.disabled = false;
    }
  }

  async function loadAthletes() {
    try {
      const result = await requestJson("/api/athletes");
      for (const athlete of result.athletes) {
        const option = document.createElement("option");
        option.value = athlete.athleteId;
        option.textContent = athlete.name;
        elements.athlete.append(option);

        const importOption = document.createElement("option");
        importOption.value = athlete.athleteId;
        importOption.textContent = athlete.name;
        elements.importAthlete.append(importOption);
      }
      elements.importSubmit.disabled = result.athletes.length === 0;
      elements.status.textContent = "Choose filters, then search saved sessions.";
      elements.importStatus.textContent = result.athletes.length
        ? "Choose a sensor export and athlete to import."
        : "Add an athlete on the capture page before importing a session.";
      await searchSessions();
    } catch (error) {
      elements.status.textContent = `Could not load athletes: ${error.message}`;
      elements.importStatus.textContent = `Could not load athletes: ${error.message}`;
    }
  }

  elements.form.addEventListener("submit", searchSessions);
  elements.importForm.addEventListener("submit", importDotCsv);
  loadAthletes();
})();
