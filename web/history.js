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
  };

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
        `${formatDateTime(session.completedAt)} · ${session.sampleCount} sample(s) · ${session.source}`,
      );
      if (session.note) {
        addText(card, "p", "history-note", session.note);
      }
      const button = addText(
        card,
        "button",
        "button button-secondary",
        "Load raw samples",
      );
      button.type = "button";
      button.addEventListener("click", () => loadSession(session, button));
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

  async function loadAthletes() {
    try {
      const result = await requestJson("/api/athletes");
      for (const athlete of result.athletes) {
        const option = document.createElement("option");
        option.value = athlete.athleteId;
        option.textContent = athlete.name;
        elements.athlete.append(option);
      }
      elements.status.textContent = "Choose filters, then search saved sessions.";
      await searchSessions();
    } catch (error) {
      elements.status.textContent = `Could not load athletes: ${error.message}`;
    }
  }

  elements.form.addEventListener("submit", searchSessions);
  loadAthletes();
})();
