const BATCH_SIZE = 20;
const MAX_PENDING_SAMPLES = 2000;
const DEFAULT_CHART_WINDOW = 240;
const FLUSH_INTERVAL_MS = 500;
const SAMPLE_INTERVAL_MS = 50;
const FIRMWARE_PROBE_DURATION_MS = 5000;
const FIRMWARE_PROBE_RECOVERY_KEY = "dotFirmware3ProbeMayBeActive";
const FIRMWARE_PROBE_VERIFIED_KEY = "dotFirmware3ProbeVerified";
const AXIS_COLORS = {
  x: "#61dfbd",
  y: "#f2c466",
  z: "#c39bff",
};

const DOT = {
  configurationService: "15171000-4947-11e9-8646-d663bd873d93",
  configControl: "15171002-4947-11e9-8646-d663bd873d93",
  deviceInfo: "15171001-4947-11e9-8646-d663bd873d93",
  measurementService: "15172000-4947-11e9-8646-d663bd873d93",
  control: "15172001-4947-11e9-8646-d663bd873d93",
  mediumPayload: "15172003-4947-11e9-8646-d663bd873d93",
  batteryService: "00003000-0000-1000-8000-00805f9b34fb",  // Full 128-bit UUID for requestDevice()
  battery: "00003001-0000-1000-8000-00805f9b34fb",         // Full 128-bit UUID for requestDevice()
  rateQuantitiesMode: 21,
};

const elements = {
  athleteSelect: document.querySelector("#athlete-select"),
  showAddAthlete: document.querySelector("#show-add-athlete"),
  addAthleteForm: document.querySelector("#add-athlete-form"),
  newAthleteName: document.querySelector("#new-athlete-name"),
  saveAthlete: document.querySelector("#save-athlete"),
  cancelAddAthlete: document.querySelector("#cancel-add-athlete"),
  athleteStatus: document.querySelector("#athlete-status"),
  connectionState: document.querySelector("#connection-state"),
  bleDetail: document.querySelector("#ble-detail"),
  sensorIdentity: document.querySelector("#sensor-identity"),
  connect: document.querySelector("#connect-button"),
  disconnect: document.querySelector("#disconnect-button"),
  deviceNameBattery: document.querySelector("#device-name-battery"),
  deviceDisplayName: document.querySelector("#device-display-name"),
  batteryDisplay: document.querySelector("#battery-display"),
  identifyButton: document.querySelector("#identify-button"),
  stopStream: document.querySelector("#stop-stream-button"),
  probeRecoveryPanel: document.querySelector("#probe-recovery-panel"),
  probeRecoveryStatus: document.querySelector("#probe-recovery-status"),
  acknowledgeProbeStop: document.querySelector("#acknowledge-probe-stop-button"),
  firmwareProbePanel: document.querySelector("#firmware-probe-panel"),
  firmwareProbe: document.querySelector("#firmware-probe-button"),
  firmwareProbeStatus: document.querySelector("#firmware-probe-status"),
  startSensor: document.querySelector("#start-sensor-button"),
  startSimulation: document.querySelector("#start-button"),
  stop: document.querySelector("#stop-button"),
  retry: document.querySelector("#retry-button"),
  complete: document.querySelector("#complete-button"),
  newSession: document.querySelector("#new-session-button"),
  deleteSession: document.querySelector("#delete-session-button"),
  sessionNote: document.querySelector("#session-note"),
  recordingState: document.querySelector("#recording-state"),
  elapsed: document.querySelector("#elapsed"),
  sampleCount: document.querySelector("#sample-count"),
  ackCount: document.querySelector("#ack-count"),
  pendingCount: document.querySelector("#pending-count"),
  rate: document.querySelector("#rate"),
  uploadState: document.querySelector("#upload-state"),
  error: document.querySelector("#error-message"),
  sessionId: document.querySelector("#session-id"),
  retrieveId: document.querySelector("#retrieve-id"),
  retrieve: document.querySelector("#retrieve-button"),
  retrieveResult: document.querySelector("#retrieve-result"),
};

const signalCharts = {
  acceleration: {
    field: "acceleration",
    canvas: document.querySelector("#acceleration-signal"),
    axes: document.querySelector("#acceleration-axes"),
    unit: document.querySelector("#acceleration-unit"),
    rangeTrack: document.querySelector("#acceleration-range-track"),
    rangeSelection: document.querySelector("#acceleration-range-selection"),
    startHandle: document.querySelector("#acceleration-range-start"),
    endHandle: document.querySelector("#acceleration-range-end"),
    rangeLabel: document.querySelector("#acceleration-range-label"),
    latest: document.querySelector("#acceleration-latest"),
  },
  gyroscope: {
    field: "gyroscope",
    canvas: document.querySelector("#gyroscope-signal"),
    axes: document.querySelector("#gyroscope-axes"),
    unit: document.querySelector("#gyroscope-unit"),
    rangeTrack: document.querySelector("#gyroscope-range-track"),
    rangeSelection: document.querySelector("#gyroscope-range-selection"),
    startHandle: document.querySelector("#gyroscope-range-start"),
    endHandle: document.querySelector("#gyroscope-range-end"),
    rangeLabel: document.querySelector("#gyroscope-range-label"),
    latest: document.querySelector("#gyroscope-latest"),
  },
};

const state = {
  athletes: [],
  athletesLoaded: false,
  selectedAthleteId: null,
  sessionAthleteId: null,
  captureRestoring: true,
  sessionId: null,
  source: null,
  recording: false,
  stopped: false,
  starting: false,
  sessionSaved: false,
  samples: [],
  display: [],
  chartViews: {
    acceleration: { start: 0, end: 0, followLatest: true, drag: null },
    gyroscope: { start: 0, end: 0, followLatest: true, drag: null },
  },
  sampleIndex: 0,
  acknowledged: 0,
  startedAt: null,
  timer: null,
  flushTimer: null,
  flushPromise: null,
  inFlightBatch: null,
  persistenceChain: Promise.resolve(),
  persistenceError: null,
  sampleTimes: [],
  gapRanges: [],
  incompleteReasons: [],
  sensorDevice: null,
  sensorProductCode: null,
  sensorFirmwareVersion: null,
  sensorFirmwareSupported: false,
  streamMayBeActive: false,
  probeActive: false,
  probeUsed: false,
  probeStartAttempted: false,
  probeStopSent: false,
  probeRecoveryPending: false,
  probeVerified: false,
  probeTimer: null,
  probeFinish: null,
  probeHandler: null,
  controlCharacteristic: null,
  payloadCharacteristic: null,
  batteryCharacteristic: null,
  configControlCharacteristic: null,
  notificationHandler: null,
};

function showError(message) {
  elements.error.textContent = message;
  elements.error.hidden = false;
  elements.recordingState.textContent = "Needs attention";
  elements.recordingState.className = "state-chip state-error";
}

function markIncomplete(reason) {
  if (!state.incompleteReasons.includes(reason)) {
    state.incompleteReasons.push(reason);
  }
  showError(state.incompleteReasons.join(" "));
  updateCounts();
}

function clearError() {
  if (state.gapRanges.length > 0 || state.incompleteReasons.length > 0) return;
  elements.error.textContent = "";
  elements.error.hidden = true;
}

function rememberSession(sessionId) {
  try {
    localStorage.setItem("lastCaptureSessionId", sessionId);
  } catch (error) {
    elements.retrieveResult.textContent =
      `Could not remember the session ID in this browser: ${error.message}`;
  }
}

function lastRememberedSession() {
  try {
    return localStorage.getItem("lastCaptureSessionId") || "";
  } catch (error) {
    elements.retrieveResult.textContent =
      `Browser session history is unavailable: ${error.message}`;
    return "";
  }
}

function renderAthletes() {
  const options = [document.createElement("option")];
  options[0].value = "";
  options[0].textContent = state.athletesLoaded
    ? state.athletes.length
      ? "Select an athlete"
      : "Add an athlete to get started"
    : "Loading athletes...";
  for (const athlete of state.athletes) {
    const option = document.createElement("option");
    option.value = athlete.athleteId;
    option.textContent = athlete.name;
    options.push(option);
  }
  elements.athleteSelect.replaceChildren(...options);
  elements.athleteSelect.value = state.selectedAthleteId || "";
}

function rememberAthlete(athleteId) {
  try {
    if (athleteId) {
      localStorage.setItem("selectedAthleteId", athleteId);
    } else {
      localStorage.removeItem("selectedAthleteId");
    }
    return null;
  } catch (error) {
    return error.message;
  }
}

async function loadAthletes() {
  const result = await requestJson("/api/athletes");
  state.athletes = result.athletes;
  let rememberedId = state.selectedAthleteId;
  if (!rememberedId) {
    try {
      rememberedId = localStorage.getItem("selectedAthleteId");
    } catch (error) {
      elements.athleteStatus.textContent =
        `Could not read the previous athlete selection: ${error.message}`;
    }
  }
  if (state.sessionAthleteId) rememberedId = state.sessionAthleteId;
  state.selectedAthleteId = state.athletes.some(
    (athlete) => athlete.athleteId === rememberedId,
  )
    ? rememberedId
    : null;
  state.athletesLoaded = true;
  if (rememberedId && !state.selectedAthleteId) {
    const rememberError = rememberAthlete(null);
    if (rememberError) {
      elements.athleteStatus.textContent =
        `Could not clear the previous athlete selection: ${rememberError}`;
    }
  }
  renderAthletes();
  if (!elements.athleteStatus.textContent.startsWith("Could not")) {
    elements.athleteStatus.textContent = state.athletes.length
      ? "Choose who is recording. This is a shared label, not a secure login."
      : "No athletes yet. Add an athlete before recording.";
  }
  updateCounts();
}

async function addAthlete(event) {
  event.preventDefault();
  const name = elements.newAthleteName.value.trim();
  if (!name) return;
  elements.saveAthlete.disabled = true;
  elements.athleteStatus.textContent = "Adding athlete...";
  let athlete;
  try {
    athlete = await requestJson("/api/athletes", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  } catch (error) {
    elements.athleteStatus.textContent = `Could not add athlete: ${error.message}`;
    elements.saveAthlete.disabled = false;
    updateCounts();
    return;
  }
  state.athletes.push(athlete);
  state.athletes.sort((left, right) =>
    left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
  );
  state.selectedAthleteId = athlete.athleteId;
  const rememberError = rememberAthlete(athlete.athleteId);
  elements.newAthleteName.value = "";
  elements.addAthleteForm.hidden = true;
  elements.athleteStatus.textContent = rememberError
    ? `${athlete.name} added and selected, but the selection could not be remembered: ${rememberError}`
    : `${athlete.name} added and selected.`;
  renderAthletes();
  elements.saveAthlete.disabled = false;
  updateCounts();
}

function selectAthlete() {
  state.selectedAthleteId = elements.athleteSelect.value || null;
  const rememberError = rememberAthlete(state.selectedAthleteId);
  if (state.sessionId && !state.sessionAthleteId) {
    state.sessionAthleteId = state.selectedAthleteId;
    persistCapture().catch((error) => {
      showError(`Could not save athlete for the pending session: ${error.message}`);
    });
  }
  elements.athleteStatus.textContent = rememberError
    ? `Selected athlete could not be remembered in this browser: ${rememberError}`
    : state.selectedAthleteId
      ? "Selected athlete will be recorded with the completed session."
      : "Choose who is recording. This is a shared label, not a secure login.";
  updateCounts();
}

function setRecordingState(label, kind = "idle") {
  elements.recordingState.textContent = label;
  elements.recordingState.className = `state-chip state-${kind}`;
}

function updateCounts() {
  elements.athleteSelect.disabled =
    !state.athletesLoaded ||
    state.captureRestoring ||
    state.recording ||
    state.starting ||
    Boolean(state.sessionAthleteId);
  elements.showAddAthlete.disabled =
    !state.athletesLoaded ||
    state.captureRestoring ||
    state.recording ||
    state.starting ||
    Boolean(state.sessionId);
  elements.sampleCount.textContent = String(state.sampleIndex);
  elements.ackCount.textContent = String(state.acknowledged);
  elements.pendingCount.textContent = String(state.samples.length);
  elements.retry.disabled = state.samples.length === 0 || state.recording;
  elements.complete.disabled =
    !state.stopped ||
    state.samples.length > 0 ||
    !state.sessionId ||
    !(state.sessionAthleteId || state.selectedAthleteId) ||
    state.gapRanges.length > 0 ||
    state.incompleteReasons.length > 0;
  
  const hasUnsavedSession = state.sessionId && !state.sessionSaved && state.stopped;
  const hasSavedSession = state.sessionId && state.sessionSaved;
  elements.newSession.hidden = !hasSavedSession;
  elements.deleteSession.hidden = !hasUnsavedSession;
  
  elements.stop.disabled = !state.recording;
  elements.startSensor.disabled =
    !state.sensorDevice ||
    !state.sensorFirmwareSupported ||
    !state.athletesLoaded ||
    !state.selectedAthleteId ||
    state.probeRecoveryPending ||
    state.recording ||
    state.starting ||
    Boolean(state.sessionId);
  elements.startSimulation.disabled =
    !state.athletesLoaded ||
    !state.selectedAthleteId ||
    Boolean(state.sensorDevice) ||
    state.probeRecoveryPending ||
    state.recording ||
    state.starting ||
    Boolean(state.sessionId);
  elements.disconnect.disabled =
    !state.sensorDevice || state.recording || state.probeActive;
  elements.stopStream.hidden = !state.streamMayBeActive;
  elements.stopStream.disabled =
    !state.sensorDevice ||
    !state.sensorFirmwareSupported ||
    state.recording ||
    state.probeActive;
  elements.firmwareProbePanel.hidden = state.sensorFirmwareVersion !== "3.0.0";
  elements.probeRecoveryPanel.hidden = !state.probeRecoveryPending;
  elements.firmwareProbe.disabled =
    !state.sensorDevice ||
    state.sensorFirmwareVersion !== "3.0.0" ||
    state.recording ||
    state.starting ||
    state.probeActive ||
    state.probeUsed ||
    state.probeRecoveryPending ||
    state.streamMayBeActive ||
    Boolean(state.sessionId);
  elements.firmwareProbe.textContent = state.probeActive
    ? "Experimental test running..."
    : state.probeUsed
      ? "Test already run - reload to repeat"
      : "Run 5-second experimental test";
  elements.connect.disabled =
    !window.isSecureContext || !("bluetooth" in navigator) || state.probeActive;
}

function markProbeRecoveryPending() {
  try {
    window.localStorage.setItem(FIRMWARE_PROBE_RECOVERY_KEY, "true");
  } catch (error) {
    throw new Error(`Could not save the probe recovery reminder: ${error.message}`);
  }
  state.probeRecoveryPending = true;
  elements.probeRecoveryStatus.textContent =
    "A probe stop is not yet confirmed. Keep the sensor connected until the automatic stop is reported.";
  updateCounts();
}

function clearProbeRecoveryPending() {
  try {
    window.localStorage.removeItem(FIRMWARE_PROBE_RECOVERY_KEY);
  } catch (error) {
    throw new Error(`Could not clear the probe recovery reminder: ${error.message}`);
  }
  state.probeRecoveryPending = false;
}

function isFirmwareCaptureSupported(firmwareVersion) {
  return (
    window.isDocumentedDotFirmware(firmwareVersion) ||
    (firmwareVersion === "3.0.0" && state.probeVerified)
  );
}

function restoreProbeVerification() {
  try {
    state.probeVerified =
      window.localStorage.getItem(FIRMWARE_PROBE_VERIFIED_KEY) === "true";
  } catch (error) {
    state.probeVerified = false;
  }
}

function markProbeVerified(validSampleCount) {
  if (validSampleCount < 1) return;
  try {
    window.localStorage.setItem(FIRMWARE_PROBE_VERIFIED_KEY, "true");
  } catch (error) {
    elements.firmwareProbeStatus.textContent =
      `The probe decoded ${validSampleCount} notifications, but browser confirmation could not be saved: ${error.message}. Reloading will require another probe.`;
  }
  state.probeVerified = true;
  state.sensorFirmwareSupported =
    state.sensorFirmwareVersion === "3.0.0";
}

function restoreProbeRecoveryState() {
  try {
    state.probeRecoveryPending =
      window.localStorage.getItem(FIRMWARE_PROBE_RECOVERY_KEY) === "true";
    if (state.probeRecoveryPending) {
      state.streamMayBeActive = true;
      elements.probeRecoveryStatus.textContent =
        "A previous probe may have left the sensor streaming. Stop it with the official DOT app, then confirm below.";
    }
  } catch (error) {
    state.probeRecoveryPending = true;
    state.streamMayBeActive = true;
    elements.probeRecoveryStatus.textContent =
      `Could not check the previous probe state: ${error.message}. Keep the probe blocked and stop the sensor with the official DOT app.`;
  }
  updateCounts();
}

function acknowledgeProbeStopped() {
  try {
    clearProbeRecoveryPending();
    state.streamMayBeActive = false;
    elements.probeRecoveryStatus.textContent =
      "Recovery reminder cleared after your confirmation.";
  } catch (error) {
    elements.probeRecoveryStatus.textContent =
      `Could not clear the recovery reminder: ${error.message}`;
  }
  updateCounts();
}

function elapsedMilliseconds() {
  return state.startedAt === null ? 0 : performance.now() - state.startedAt;
}

function formatElapsed(milliseconds) {
  const total = Math.floor(milliseconds / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function updateRate() {
  const now = performance.now();
  state.sampleTimes = state.sampleTimes.filter((time) => now - time <= 1000);
  elements.rate.textContent = `${state.sampleTimes.length} samples/s`;
}

function updateChartUnits(source) {
  const isDot = source === "xsens-dot";
  const isSimulation = source === "simulation";
  signalCharts.acceleration.unit.textContent = isDot
    ? "m/s^2; sensor coordinates"
    : isSimulation
      ? "synthetic arbitrary units"
      : "Units depend on data source";
  signalCharts.gyroscope.unit.textContent = isDot
    ? "deg/s; sensor coordinates"
    : isSimulation
      ? "synthetic arbitrary units"
      : "Units depend on data source";
}

function updateChartNavigator(name) {
  const chart = signalCharts[name];
  const view = state.chartViews[name];
  const sampleCount = state.display.length;
  const lastIndex = Math.max(0, sampleCount - 1);
  if (view.followLatest) {
    view.end = lastIndex;
    view.start = Math.max(0, view.end - DEFAULT_CHART_WINDOW + 1);
  } else {
    view.start = Math.min(view.start, lastIndex);
    view.end = Math.min(view.end, lastIndex);
    if (sampleCount > 1 && view.end - view.start < 1) {
      view.start = Math.max(0, view.end - 1);
    }
  }

  const startPercent = sampleCount > 1 ? (view.start / lastIndex) * 100 : 0;
  const endPercent = sampleCount > 1 ? (view.end / lastIndex) * 100 : 100;
  chart.rangeSelection.style.left = `${startPercent}%`;
  chart.rangeSelection.style.width = `${Math.max(0, endPercent - startPercent)}%`;
  chart.startHandle.style.left = `${startPercent}%`;
  chart.endHandle.style.left = `${endPercent}%`;
  chart.latest.disabled = sampleCount === 0 || view.followLatest;

  const firstSample = state.display[view.start];
  const lastSample = state.display[view.end];
  if (sampleCount === 0 || !firstSample || !lastSample) {
    chart.rangeLabel.textContent = "No readings yet";
  } else {
    const firstIndex = Number.isInteger(firstSample.sampleIndex)
      ? firstSample.sampleIndex + 1
      : view.start + 1;
    const lastSampleIndex = Number.isInteger(lastSample.sampleIndex)
      ? lastSample.sampleIndex + 1
      : view.end + 1;
    chart.rangeLabel.textContent =
      `Samples ${firstIndex}-${lastSampleIndex} of ${sampleCount}`;
  }

  const firstValue = Number.isInteger(firstSample?.sampleIndex)
    ? firstSample.sampleIndex + 1
    : view.start + 1;
  const lastValue = Number.isInteger(lastSample?.sampleIndex)
    ? lastSample.sampleIndex + 1
    : view.end + 1;
  chart.startHandle.setAttribute("aria-valuemin", "0");
  chart.startHandle.setAttribute(
    "aria-valuemax",
    String(Math.max(0, view.end - 1)),
  );
  chart.startHandle.setAttribute("aria-valuenow", String(view.start));
  chart.startHandle.setAttribute(
    "aria-valuetext",
    sampleCount ? `Sample ${firstValue} of ${sampleCount}` : "No samples",
  );
  chart.endHandle.setAttribute(
    "aria-valuemin",
    String(Math.min(lastIndex, view.start + 1)),
  );
  chart.endHandle.setAttribute("aria-valuemax", String(lastIndex));
  chart.endHandle.setAttribute("aria-valuenow", String(view.end));
  chart.endHandle.setAttribute(
    "aria-valuetext",
    sampleCount ? `Sample ${lastValue} of ${sampleCount}` : "No samples",
  );
  chart.startHandle.tabIndex = sampleCount > 1 ? 0 : -1;
  chart.endHandle.tabIndex = sampleCount > 1 ? 0 : -1;
}

function resetChartViews() {
  for (const name of Object.keys(signalCharts)) {
    state.chartViews[name].start = 0;
    state.chartViews[name].end = 0;
    state.chartViews[name].followLatest = true;
    state.chartViews[name].drag = null;
    updateChartNavigator(name);
  }
}

function setChartEdge(name, edge, index) {
  const view = state.chartViews[name];
  const lastIndex = state.display.length - 1;
  if (lastIndex < 1) return;
  if (edge === "start") {
    view.start = Math.max(0, Math.min(index, view.end - 1));
  } else {
    view.end = Math.min(lastIndex, Math.max(index, view.start + 1));
  }
  view.followLatest = false;
  updateChartNavigator(name);
  drawChart(name);
}

function indexAtChartPointer(chart, clientX) {
  const lastIndex = state.display.length - 1;
  const bounds = chart.rangeTrack.getBoundingClientRect();
  if (lastIndex < 1 || bounds.width <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width));
  return Math.round(ratio * lastIndex);
}

function drawChart(name) {
  const chart = signalCharts[name];
  const view = state.chartViews[name];
  const canvas = chart.canvas;
  const context = canvas.getContext("2d");
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.strokeStyle = "#293a3d";
  context.lineWidth = 1;
  for (let row = 1; row < 4; row += 1) {
    const y = (height * row) / 4;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }
  const axes =
    chart.axes.value === "all" ? ["x", "y", "z"] : [chart.axes.value];
  const samples = state.display;
  const first = Math.max(0, view.start);
  const last = Math.min(samples.length - 1, view.end);
  if (last < first) return;

  let minimum = Infinity;
  let maximum = -Infinity;
  for (let index = first; index <= last; index += 1) {
    for (const axis of axes) {
      const value = samples[index]?.[chart.field]?.[axis];
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
    }
  }
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) return;
  const range = Math.max(maximum - minimum, 0.001);
  for (const axis of axes) {
    context.strokeStyle = AXIS_COLORS[axis];
    context.fillStyle = AXIS_COLORS[axis];
    context.lineWidth = 2;
    context.beginPath();
    let hasCurrentPoint = false;
    let pointCount = 0;
    let singlePoint = null;
    for (let index = first; index <= last; index += 1) {
      const value = samples[index]?.[chart.field]?.[axis];
      if (typeof value !== "number" || !Number.isFinite(value)) {
        hasCurrentPoint = false;
        continue;
      }
      const x =
        last === first ? width / 2 : ((index - first) / (last - first)) * width;
      const y = height - 8 - ((value - minimum) / range) * (height - 16);
      if (hasCurrentPoint) context.lineTo(x, y);
      else context.moveTo(x, y);
      hasCurrentPoint = true;
      pointCount += 1;
      singlePoint = { x, y };
    }
    context.stroke();
    if (pointCount === 1 && singlePoint) {
      context.beginPath();
      context.arc(singlePoint.x, singlePoint.y, 3, 0, Math.PI * 2);
      context.fill();
    }
  }
}

function drawSignal() {
  for (const name of Object.keys(signalCharts)) drawChart(name);
}

function persistCapture() {
  if (!state.sessionId) return Promise.resolve();
  return CaptureQueueStore.saveCapture({
    sessionId: state.sessionId,
    source: state.source,
    athleteId: state.sessionAthleteId,
    note: elements.sessionNote.value,
    nextSampleIndex: state.sampleIndex,
    acknowledged: state.acknowledged,
    stopped: state.stopped,
    productCode: state.source === "xsens-dot" ? state.sensorProductCode : null,
    firmwareVersion:
      state.source === "xsens-dot" ? state.sensorFirmwareVersion : null,
    streamMayBeActive: state.streamMayBeActive,
  });
}

function persistSample(sample) {
  const sessionId = state.sessionId;
  state.persistenceChain = state.persistenceChain
    .then(() =>
      Promise.all([
        CaptureQueueStore.saveSample(sessionId, sample),
        persistCapture(),
      ]),
    )
    .catch((error) => {
      state.persistenceError = error;
      markIncomplete(`Browser queue persistence failed: ${error.message}`);
      if (state.recording) {
        stopCollection(false);
        if (state.source === "xsens-dot") {
          stopSensorAfterFault().catch((stopError) => {
            markIncomplete(`Could not stop DOT after queue failure: ${stopError.message}`);
          });
        }
      }
    });
}

function markQueueFull() {
  const message =
    "The 2,000-sample upload queue is full. Collection stopped explicitly; do not treat this session as complete.";
  markIncomplete(message);
  stopCollection(false);
  if (state.source === "xsens-dot") {
    stopSensorAfterFault().catch((error) => {
      markIncomplete(`Could not stop DOT after queue overflow: ${error.message}`);
    });
  }
}

function recordSample(sample) {
  const sampleIndex = state.sampleIndex;
  state.sampleIndex += 1;
  if (state.samples.length >= MAX_PENDING_SAMPLES) {
    markQueueFull();
    return false;
  }

  sample.sampleIndex = sampleIndex;
  state.samples.push(sample);
  state.display.push(sample);
  for (const name of Object.keys(signalCharts)) {
    updateChartNavigator(name);
    if (state.chartViews[name].followLatest) drawChart(name);
  }
  state.sampleTimes.push(performance.now());
  persistSample(sample);
  elements.elapsed.textContent = formatElapsed(elapsedMilliseconds());
  updateRate();
  updateCounts();
  if (state.samples.length >= BATCH_SIZE) flushQueue();
  return true;
}

function createSyntheticSample(elapsedMs) {
  const seconds = elapsedMs / 1000;
  return {
    deviceTimestamp: null,
    elapsedMs,
    acceleration: {
      x: Math.sin(seconds * 2 * Math.PI * 0.8) * 0.7 + Math.sin(seconds * 7) * 0.08,
      y: Math.sin(seconds * 1.1) * 0.25,
      z: Math.cos(seconds * 0.5) * 0.2,
    },
    gyroscope: {
      x: Math.cos(seconds * 1.2) * 0.4,
      y: Math.sin(seconds * 0.6) * 0.3,
      z: Math.sin(seconds * 1.7) * 0.2,
    },
    packetMetadata: null,
  };
}

async function requestJson(path, options = {}) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(path, {
      ...options,
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...options.headers },
    });
    const body = await response.json();
    if (!response.ok) {
      const error = new Error(body.message || `Server returned HTTP ${response.status}`);
      error.status = response.status;
      error.body = body;
      throw error;
    }
    return body;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function createSession(source) {
  if (!state.selectedAthleteId) {
    throw new Error("Select an athlete before starting a session");
  }
  const isDot = source === "xsens-dot";
  const session = await requestJson("/api/sessions", {
    method: "POST",
    body: JSON.stringify({
      schemaVersion: 1,
      source,
      measurementSemantics: isDot
        ? {
            accelerationUnit: "m/s^2",
            gyroscopeUnit: "deg/s",
            axisConvention:
              "sensor frame, right-handed; +X up, +Y left, +Z outward (manual Fig. 12)",
            deviceTimestampUnit: "microseconds",
            deviceTimestampMeaning:
              "SampleTimeFine local clock; starts at power-on and wraps; raw bytes retained",
            elapsedMsMeaning: "browser monotonic ms at notification receipt after measurement start",
          }
        : {
            accelerationUnit: "unverified",
            gyroscopeUnit: "unverified",
            axisConvention: "unverified",
            deviceTimestampUnit: "unavailable",
            deviceTimestampMeaning: "not provided by the synthetic simulator",
            elapsedMsMeaning:
              "browser-monotonic elapsed milliseconds at sample generation",
          },
      sensorName: isDot ? state.sensorDevice.name : "Synthetic simulator",
      firmwareVersion: isDot ? state.sensorFirmwareVersion : null,
      productCode: isDot ? state.sensorProductCode : null,
    }),
  });
  state.sessionId = session.sessionId;
  state.source = source;
  state.sessionAthleteId = state.selectedAthleteId;
  state.sampleIndex = 0;
  state.acknowledged = session.acceptedSampleCount;
  state.samples = [];
  state.display = [];
  updateChartUnits(source);
  resetChartViews();
  state.sampleTimes = [];
  state.gapRanges = [];
  state.incompleteReasons = [];
  state.persistenceError = null;
  state.inFlightBatch = null;
  elements.sessionId.textContent = state.sessionId;
  elements.retrieveId.value = state.sessionId;
  rememberSession(state.sessionId);
  await persistCapture();
  updateCounts();
}

function startUploadTimer() {
  if (state.flushTimer !== null) window.clearInterval(state.flushTimer);
  state.flushTimer = window.setInterval(() => {
    if (state.samples.length > 0) flushQueue();
  }, FLUSH_INTERVAL_MS);
}

function startSimulationTimer() {
  state.timer = window.setInterval(() => {
    if (!state.recording) return;
    recordSample(createSyntheticSample(elapsedMilliseconds()));
  }, SAMPLE_INTERVAL_MS);
  startUploadTimer();
}

function stopCollection(canComplete) {
  state.recording = false;
  if (state.timer !== null) window.clearInterval(state.timer);
  if (state.flushTimer !== null) window.clearInterval(state.flushTimer);
  state.timer = null;
  state.flushTimer = null;
  state.stopped = canComplete;
  elements.startSimulation.disabled = true;
  elements.startSensor.disabled = true;
  elements.stop.disabled = true;
  setRecordingState(
    canComplete ? "Stopped - upload pending" : "Capture incomplete",
    canComplete ? "idle" : "error",
  );
  updateCounts();
}

async function persistPendingState() {
  await state.persistenceChain;
  if (state.persistenceError) {
    await persistCapture();
    for (const sample of state.samples) {
      await CaptureQueueStore.saveSample(state.sessionId, sample);
    }
    state.persistenceError = null;
  }
  if (!state.sessionId) {
    throw new Error("No server session exists for the pending samples");
  }
  if (state.inFlightBatch) {
    await CaptureQueueStore.saveBatch(state.sessionId, state.inFlightBatch);
  }
}

async function sendBatch(batch) {
  const body = JSON.stringify({ batchId: batch.batchId, samples: batch.samples });
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await requestJson(`/api/sessions/${state.sessionId}/batches`, {
        method: "POST",
        body,
      });
    } catch (error) {
      lastError = error;
      if (attempt < 2) {
        const delay = 250 * (2 ** attempt);
        await new Promise((resolve) => window.setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

function flushQueue() {
  if (state.flushPromise) return state.flushPromise;
  state.flushPromise = (async () => {
    while (state.samples.length > 0) {
      if (!state.inFlightBatch) {
        state.inFlightBatch = {
          batchId: crypto.randomUUID(),
          samples: state.samples.slice(0, BATCH_SIZE),
        };
      }
      try {
        await persistPendingState();
        elements.uploadState.textContent =
          `Uploading ${state.inFlightBatch.samples.length} sample(s)...`;
        const acknowledgement = await sendBatch(state.inFlightBatch);
        state.acknowledged = acknowledgement.acceptedSampleCount;
        const acknowledgedSamples = state.inFlightBatch.samples;
        try {
          await CaptureQueueStore.acknowledgeBatch(
            state.sessionId,
            acknowledgedSamples.map((sample) => sample.sampleIndex),
            acknowledgement.acceptedSampleCount,
          );
        } catch (error) {
          state.persistenceError = error;
          showError(
            `Server acknowledged the batch, but browser queue cleanup failed: ${error.message}. Retaining the batch for an idempotent retry.`,
          );
          elements.uploadState.textContent =
            "Server acknowledged data; local queue remains until safely cleared.";
          updateCounts();
          return false;
        }
        state.samples.splice(0, acknowledgedSamples.length);
        if (acknowledgement.gaps.length > 0) {
          state.gapRanges.push(...acknowledgement.gaps);
          const ranges = state.gapRanges
            .map((range) => `${range.start}-${range.end}`)
            .join(", ");
          showError(
            `Server detected missing sample indices ${ranges}. This session cannot be reported as complete.`,
          );
        } else {
          clearError();
        }
        state.inFlightBatch = null;
        elements.uploadState.textContent = acknowledgement.idempotent
          ? "Batch retry acknowledged; server already stored it."
          : "Batch persisted and acknowledged by server.";
        updateCounts();
      } catch (error) {
        const detail =
          error.name === "AbortError"
            ? "Upload timed out after 5 seconds."
            : error.message;
        showError(
          `Upload not acknowledged. ${detail} The batch remains queued for a safe retry.`,
        );
        elements.uploadState.textContent =
          "Upload failed; no success is reported.";
        updateCounts();
        return false;
      }
    }
    elements.uploadState.textContent =
      "All queued samples are acknowledged by the server.";
    clearError();
    updateCounts();
    return true;
  })().finally(() => {
    state.flushPromise = null;
    updateCounts();
  });
  return state.flushPromise;
}

async function startSimulation() {
  if (
    !state.selectedAthleteId ||
    state.probeRecoveryPending ||
    state.starting ||
    state.recording ||
    state.sessionId ||
    state.sensorDevice
  ) {
    return;
  }
  state.starting = true;
  updateCounts();
  clearError();
  elements.uploadState.textContent = "Creating a simulated session...";
  try {
    await createSession("simulation");
    state.recording = true;
    state.stopped = false;
    state.startedAt = performance.now();
    updateChartUnits("simulation");
    setRecordingState("Recording synthetic data", "live");
    elements.uploadState.textContent =
      "Synthetic data is being generated and uploaded; this is not sensor data.";
    startSimulationTimer();
  } catch (error) {
    markIncomplete(`Could not start simulation: ${error.message}`);
    elements.uploadState.textContent = "No recording was started.";
  } finally {
    state.starting = false;
    updateCounts();
  }
}

function parseDeviceInfo(view) {
  if (!(view instanceof DataView) || view.byteLength !== 34) {
    throw new Error("DOT device information must be exactly 34 bytes");
  }
  const firmwareVersion = `${view.getUint8(6)}.${view.getUint8(7)}.${view.getUint8(8)}`;
  const productCode = String.fromCharCode(
    ...new Uint8Array(view.buffer, view.byteOffset + 28, 6),
  ).replace(/\0+$/, "");
  if (!["XS-T01", "XS-T02"].includes(productCode)) {
    throw new Error(`Unsupported DOT product code: ${productCode || "unknown"}`);
  }
  return { firmwareVersion, productCode };
}

function setConnectionStatus(label, kind, detail) {
  elements.connectionState.textContent = label;
  elements.connectionState.className = `state-chip state-${kind}`;
  elements.bleDetail.textContent = detail;
}

function handleSensorDisconnected() {
  const wasRecording = state.recording || state.starting;
  if (state.probeActive) {
    if (state.probeStartAttempted && !state.probeStopSent) {
      state.streamMayBeActive = true;
    }
    if (state.probeTimer !== null) window.clearTimeout(state.probeTimer);
    state.probeTimer = null;
    const finishProbe = state.probeFinish;
    state.probeFinish = null;
    if (finishProbe) finishProbe();
  }
  if (wasRecording) state.streamMayBeActive = true;
  state.recording = false;
  state.starting = false;
  state.sensorDevice = null;
  state.controlCharacteristic = null;
  state.payloadCharacteristic = null;
  state.batteryCharacteristic = null;
  state.configControlCharacteristic = null;
  state.notificationHandler = null;
  if (state.timer !== null) window.clearInterval(state.timer);
  if (state.flushTimer !== null) window.clearInterval(state.flushTimer);
  state.timer = null;
  state.flushTimer = null;
  if (wasRecording) {
    state.stopped = false;
    markIncomplete(
      "DOT disconnected during capture. Pending samples can be retried, but the session is not marked complete.",
    );
    elements.uploadState.textContent =
      "Unexpected disconnect: attempting to upload pending samples; session remains incomplete.";
    flushQueue();
    persistCapture().catch((error) => {
      markIncomplete(`Could not persist the interrupted capture state: ${error.message}`);
    });
  }
  const detail = state.streamMayBeActive
    ? state.sensorFirmwareSupported
      ? "DOT can continue streaming after BLE disconnect. Reconnect and use Stop lingering DOT stream."
      : "DOT may still be streaming. Firmware is unverified; use the official DOT app to stop it."
    : "The sensor is not connected.";
  setConnectionStatus("Disconnected", state.streamMayBeActive ? "error" : "idle", detail);
  elements.sensorIdentity.textContent = "No sensor connected.";
  elements.deviceNameBattery.hidden = true;
  elements.identifyButton.hidden = true;
  elements.deviceDisplayName.textContent = "--";
  elements.batteryDisplay.textContent = "--";
  updateCounts();
}

async function connectSensor() {
  if (state.probeActive) return;
  if (!window.isSecureContext || !("bluetooth" in navigator)) {
    showError("Web Bluetooth is unavailable or this page is not a secure context.");
    return;
  }
  elements.connect.disabled = true;
  setConnectionStatus("Selecting sensor...", "idle", "Choose a nearby Xsens/Movella DOT in the browser picker.");
  try {
    const device = await navigator.bluetooth.requestDevice({
      filters: [
        { namePrefix: "Movella Dot" },
        { namePrefix: "Movella DOT" },
        { namePrefix: "Xsens Dot" },
        { namePrefix: "Xsens DOT" },
      ],
      optionalServices: [DOT.configurationService, DOT.measurementService, DOT.batteryService],
    });
    state.sensorDevice = device;
    device.addEventListener("gattserverdisconnected", handleSensorDisconnected);
    setConnectionStatus("Connecting...", "idle", "Opening the documented DOT BLE services.");
    const server = await device.gatt.connect();
    const configuration = await server.getPrimaryService(DOT.configurationService);
    const infoCharacteristic = await configuration.getCharacteristic(DOT.deviceInfo);
    const info = parseDeviceInfo(await infoCharacteristic.readValue());
    const measurement = await server.getPrimaryService(DOT.measurementService);
    state.controlCharacteristic = await measurement.getCharacteristic(DOT.control);
    state.payloadCharacteristic = await measurement.getCharacteristic(DOT.mediumPayload);
    
    try {
      const batteryService = await server.getPrimaryService(DOT.batteryService);
      console.log("Battery service found:", batteryService);
      state.batteryCharacteristic = await batteryService.getCharacteristic(DOT.battery);
      console.log("Battery characteristic found:", state.batteryCharacteristic);
      console.log("Reading battery level...");
      await updateBatteryLevel();
      state.batteryCharacteristic.addEventListener("characteristicvaluechanged", () => {
        console.log("Battery level changed, updating");
        updateBatteryLevel();
      });
      console.log("Starting battery notifications...");
      await state.batteryCharacteristic.startNotifications();
      console.log("Battery notifications started");
    } catch (batteryError) {
      console.log("Battery service not available:", batteryError.message);
      console.log("Battery error details:", batteryError);
      elements.batteryDisplay.textContent = "?";
      
      // Debug: List all available services to find the actual battery service UUID
      try {
        console.log("=== Enumerating all GATT services on sensor ===");
        const allServices = await server.getPrimaryServices();
        console.log(`Found ${allServices.length} services:`);
        for (const svc of allServices) {
          console.log(`  Service: ${svc.uuid} (${svc.uuid.substring(0, 8)})`);
          try {
            const chars = await svc.getCharacteristics();
            for (const char of chars) {
              console.log(`    - Characteristic: ${char.uuid} (${char.uuid.substring(0, 8)})`);
            }
          } catch (charError) {
            console.log(`    - Could not enumerate characteristics: ${charError.message}`);
          }
        }
        console.log("=== End service enumeration ===");
      } catch (enumError) {
        console.log("Could not enumerate services:", enumError.message);
      }
    }
    
    try {
      const configControlCharacteristic = await configuration.getCharacteristic(DOT.configControl);
      state.configControlCharacteristic = configControlCharacteristic;
      elements.identifyButton.disabled = false;
    } catch (configError) {
      console.log("Config control not available:", configError.message);
      elements.identifyButton.disabled = true;
    }
    state.sensorProductCode = info.productCode;
    state.sensorFirmwareVersion = info.firmwareVersion;
    state.sensorFirmwareSupported = isFirmwareCaptureSupported(info.firmwareVersion);
    const deviceName = device.name || "DOT sensor";
    elements.sensorIdentity.textContent =
      `${deviceName} (${info.productCode}), firmware ${info.firmwareVersion}`;
    
    // Display device name and battery info
    elements.deviceDisplayName.textContent = deviceName;
    elements.deviceNameBattery.hidden = false;
    elements.identifyButton.hidden = false;
    
    if (state.probeRecoveryPending) {
      setConnectionStatus(
        "Experimental probe recovery required",
        "error",
        "A previous probe may have left the sensor streaming. Stop it with the official DOT app, then confirm below.",
      );
    } else if (state.streamMayBeActive && state.sensorFirmwareSupported) {
      setConnectionStatus(
        "Reconnected - stream may be active",
        "error",
        "Stop the interrupted DOT stream before leaving this page. The session remains incomplete.",
      );
    } else if (!state.sensorFirmwareSupported) {
      setConnectionStatus(
        "Connected - firmware unverified",
        "error",
        `Firmware ${info.firmwareVersion} is a published version, but its XD0506P revision C BLE command/payload compatibility is unverified; measurement commands are disabled.`,
      );
    } else {
      setConnectionStatus(
        "Connected",
        "live",
        "Connected to the DOT; measurement has not started.",
      );
    }
    clearError();
  } catch (error) {
    if (state.sensorDevice?.gatt?.connected) state.sensorDevice.gatt.disconnect();
    state.sensorDevice = null;
    state.controlCharacteristic = null;
    state.payloadCharacteristic = null;
    state.batteryCharacteristic = null;
    state.configControlCharacteristic = null;
    if (error.name === "NotFoundError") {
      setConnectionStatus("Not connected", "idle", "Sensor selection was cancelled.");
    } else {
      setConnectionStatus("Connection failed", "error", error.message);
      showError(`Could not connect to the DOT: ${error.message}`);
    }
  } finally {
    elements.connect.disabled = !window.isSecureContext || !("bluetooth" in navigator);
    updateCounts();
  }
}

async function writeMeasurementControl(action) {
  if (!state.controlCharacteristic) {
    throw new Error("DOT measurement control is unavailable");
  }
  const value = new Uint8Array([1, action, DOT.rateQuantitiesMode]);
  if (typeof state.controlCharacteristic.writeValueWithResponse === "function") {
    await state.controlCharacteristic.writeValueWithResponse(value);
  } else {
    await state.controlCharacteristic.writeValue(value);
  }
}

async function updateBatteryLevel() {
  console.log("updateBatteryLevel called, characteristic:", state.batteryCharacteristic);
  if (!state.batteryCharacteristic) {
    console.log("Battery characteristic not available");
    return;
  }
  try {
    console.log("Reading battery value...");
    const value = await state.batteryCharacteristic.readValue();
    console.log("Battery value raw:", value);
    console.log("Battery value bytes:", Array.from(value));
    const batteryPercent = value.getUint8(0);  // Byte 0: Battery level (0-100%)
    console.log(`Battery: ${batteryPercent}%`);
    elements.batteryDisplay.textContent = `${batteryPercent}%`;
    console.log("Battery display updated to:", elements.batteryDisplay.textContent);
  } catch (error) {
    console.warn("Could not read battery level:", error.message);
    console.warn("Full error:", error);
    elements.batteryDisplay.textContent = "?";
  }
}

async function identifySensor() {
  if (!state.configControlCharacteristic) {
    alert("Device control is not available on this sensor.");
    return;
  }
  
  elements.identifyButton.disabled = true;
  
  try {
    // Device Control is a 32-byte write-only configuration structure.
    // Visit Index bit 0 selects the identifying field; byte 1 enables it.
    const command = new Uint8Array(32);
    command[0] = 0x01;
    command[1] = 0x01;
    console.log("Sending identify command to sensor");
    await state.configControlCharacteristic.writeValue(command);
  } catch (error) {
    console.error("Failed to identify sensor:", error.message);
    alert(`Failed to identify sensor: ${error.message}`);
  } finally {
    elements.identifyButton.disabled = false;
  }
}

async function runFirmwareProbe() {
  if (
    !state.sensorDevice ||
    state.sensorFirmwareVersion !== "3.0.0" ||
    !state.controlCharacteristic ||
    !state.payloadCharacteristic ||
    state.recording ||
    state.starting ||
    state.probeActive ||
    state.probeUsed ||
    state.probeRecoveryPending ||
    state.streamMayBeActive ||
    state.sessionId
  ) {
    return;
  }

  const payloadCharacteristic = state.payloadCharacteristic;
  state.probeActive = true;
  state.probeStartAttempted = false;
  state.probeStopSent = false;
  let notificationsStarted = false;
  let validSamples = 0;
  let lastSample = null;
  let decodeError = null;
  let startError = null;
  let stopError = null;
  let notificationError = null;
  let recoveryError = null;
  let stopSent = false;
  const notificationHandler = (event) => {
    try {
      lastSample = window.decodeDotRateQuantities(event.target.value);
      validSamples += 1;
      elements.firmwareProbeStatus.textContent =
        `Testing: ${validSamples} valid notification(s) decoded; no data is saved or uploaded.`;
    } catch (error) {
      decodeError = error.message;
      elements.firmwareProbeStatus.textContent =
        `Testing: decoder rejected a notification (${decodeError}). No data is saved or uploaded.`;
    }
  };
  state.probeHandler = notificationHandler;
  elements.firmwareProbeStatus.textContent =
    "Arming the experimental probe. No data will be uploaded or saved.";
  updateCounts();

  try {
    await payloadCharacteristic.startNotifications();
    notificationsStarted = true;
    payloadCharacteristic.addEventListener(
      "characteristicvaluechanged",
      notificationHandler,
    );
    markProbeRecoveryPending();
    state.probeStartAttempted = true;
    state.probeUsed = true;
    state.streamMayBeActive = true;
    await writeMeasurementControl(1);
    setConnectionStatus(
      "Experimental probe running",
      "idle",
      "The revision-C mode-21 start was sent; an automatic stop is scheduled in five seconds.",
    );
    elements.firmwareProbeStatus.textContent =
      "Started. Waiting up to five seconds for decodable notifications...";
    await new Promise((resolve) => {
      state.probeFinish = resolve;
      state.probeTimer = window.setTimeout(
        resolve,
        FIRMWARE_PROBE_DURATION_MS,
      );
    });
  } catch (error) {
    startError = error.message;
  } finally {
    if (state.probeTimer !== null) window.clearTimeout(state.probeTimer);
    state.probeTimer = null;
    state.probeFinish = null;

    if (state.probeStartAttempted) {
      if (state.sensorDevice?.gatt?.connected && state.controlCharacteristic) {
        try {
          await writeMeasurementControl(0);
          stopSent = true;
          state.probeStopSent = true;
          state.streamMayBeActive = false;
          try {
            clearProbeRecoveryPending();
          } catch (error) {
            recoveryError = error.message;
            state.probeRecoveryPending = true;
          }
        } catch (error) {
          stopError = error.message;
          state.streamMayBeActive = true;
        }
      } else {
        stopError =
          "BLE disconnected before the stop command. Use the official DOT app to stop the sensor.";
        state.streamMayBeActive = true;
      }
    }

    if (notificationsStarted) {
      try {
        await payloadCharacteristic.stopNotifications();
      } catch (error) {
        notificationError = error.message;
      }
    }
    payloadCharacteristic.removeEventListener(
      "characteristicvaluechanged",
      notificationHandler,
    );
    state.probeHandler = null;
    state.probeActive = false;
    state.probeStartAttempted = false;

    const sampleSummary = lastSample
      ? ` Last acceleration: ${lastSample.acceleration.x.toFixed(3)}, ${lastSample.acceleration.y.toFixed(3)}, ${lastSample.acceleration.z.toFixed(3)} m/s^2; gyroscope: ${lastSample.gyroscope.x.toFixed(3)}, ${lastSample.gyroscope.y.toFixed(3)}, ${lastSample.gyroscope.z.toFixed(3)} deg/s.`
      : "";
    const decodeSummary = decodeError
      ? ` Decoder rejected a notification: ${decodeError}.`
      : "";
    const startSummary = startError ? ` Start error: ${startError}.` : "";
    const notificationSummary = notificationError
      ? ` Notifications could not be disabled: ${notificationError}.`
      : "";
    if (recoveryError) {
      elements.probeRecoveryStatus.textContent =
        `Stop was sent, but the recovery reminder could not be cleared: ${recoveryError}. Verify that the sensor is stopped before continuing.`;
    } else if (stopError) {
      elements.probeRecoveryStatus.textContent =
        "Stop was not confirmed. Stop the sensor with the official DOT app, then confirm below.";
    }

    if (stopSent) {
      markProbeVerified(validSamples);
      setConnectionStatus(
        state.sensorDevice
          ? "Connected - experimental test stopped"
          : "Disconnected - test stopped",
        state.sensorDevice ? "live" : "idle",
        `Stop command was written. ${validSamples} valid notification(s) decoded; this was not a recording.`,
      );
      elements.firmwareProbeStatus.textContent =
        `Test ended and stop command was sent. ${validSamples} valid notification(s) decoded; no samples were uploaded or saved.${sampleSummary}${decodeSummary}${startSummary}${notificationSummary}`;
    } else if (stopError) {
      setConnectionStatus(
        state.sensorDevice
          ? "Connected - stop unconfirmed"
          : "Disconnected - stop unconfirmed",
        "error",
        `${stopError} Do not treat this test as stopped.`,
      );
      elements.firmwareProbeStatus.textContent =
        `Stop was not confirmed. ${validSamples} valid notification(s) decoded.${sampleSummary} ${stopError}${decodeSummary}${startSummary}${notificationSummary}`;
    } else {
      setConnectionStatus(
        state.sensorDevice
          ? "Connected - test not started"
          : "Disconnected - test not started",
        "error",
        startError || "The experimental test could not be started.",
      );
      elements.firmwareProbeStatus.textContent =
        `Test did not start: ${startError || "unknown error"}. No samples were uploaded or saved.${notificationSummary}`;
    }
    updateCounts();
  }
}

function startPhysicalUploadTimer() {
  startUploadTimer();
  state.timer = window.setInterval(() => {
    if (state.recording) {
      elements.elapsed.textContent = formatElapsed(elapsedMilliseconds());
      if (
        state.sampleIndex === 0 &&
        elapsedMilliseconds() > 3000 &&
        !state.incompleteReasons.some((reason) => reason.startsWith("No DOT notifications"))
      ) {
        markIncomplete(
          "No DOT notifications received yet. Check the sensor and protocol compatibility; this recording is not confirmed.",
        );
      }
    }
  }, 100);
}

function stopSensorAfterFault() {
  return (async () => {
    let stopSent = false;
    try {
      if (!state.controlCharacteristic) {
        throw new Error("DOT measurement control is unavailable");
      }
      await writeMeasurementControl(0);
      stopSent = true;
    } catch (error) {
      markIncomplete(`Automatic DOT stop command failed: ${error.message}`);
    } finally {
      state.streamMayBeActive = !stopSent;
      updateCounts();
      try {
        await persistCapture();
      } catch (error) {
        markIncomplete(`Could not persist DOT stream state: ${error.message}`);
      }
    }
    try {
      if (state.payloadCharacteristic) await state.payloadCharacteristic.stopNotifications();
    } catch (error) {
      markIncomplete(`Could not disable DOT notifications after a capture fault: ${error.message}`);
    }
    if (state.payloadCharacteristic && state.notificationHandler) {
      state.payloadCharacteristic.removeEventListener(
        "characteristicvaluechanged",
        state.notificationHandler,
      );
    }
    state.notificationHandler = null;
    await flushQueue();
  })();
}

function onDotNotification(event) {
  if (!state.recording) return;
  const sampleIndex = state.sampleIndex;
  try {
    const decoded = window.decodeDotRateQuantities(event.target.value);
    const recorded = recordSample({
      deviceTimestamp: decoded.deviceTimestamp,
      elapsedMs: elapsedMilliseconds(),
      acceleration: decoded.acceleration,
      gyroscope: decoded.gyroscope,
      packetMetadata: decoded.packetMetadata,
    });
    if (recorded && state.acknowledged + state.samples.length === 1) {
      setRecordingState("Recording Xsens DOT", "live");
      setConnectionStatus(
        "Connected - streaming",
        "live",
        "DOT notifications are arriving and being queued.",
      );
    }
  } catch (error) {
    state.sampleIndex += 1;
    markIncomplete(
      `Rejected DOT notification at sample index ${sampleIndex}: ${error.message}. The missing index is retained as a gap.`,
    );
    stopCollection(false);
    stopSensorAfterFault().catch((stopError) => {
      markIncomplete(`Could not stop DOT after invalid data: ${stopError.message}`);
    });
  }
}

async function startPhysicalCapture() {
  if (
    !state.selectedAthleteId ||
    !state.sensorDevice ||
    !state.sensorFirmwareSupported ||
    state.probeRecoveryPending ||
    state.starting ||
    state.recording ||
    state.sessionId
  ) {
    return;
  }
  state.starting = true;
  updateCounts();
  clearError();
  elements.uploadState.textContent = "Creating a DOT session...";
  let startCommandAttempted = false;
  try {
    await createSession("xsens-dot");
    await state.payloadCharacteristic.startNotifications();
    state.notificationHandler = onDotNotification;
    state.payloadCharacteristic.addEventListener(
      "characteristicvaluechanged",
      state.notificationHandler,
    );
    state.startedAt = performance.now();
    state.recording = true;
    state.streamMayBeActive = true;
    startCommandAttempted = true;
    await persistCapture();
    await writeMeasurementControl(1);
    updateChartUnits("xsens-dot");
    const hasSamples = state.acknowledged + state.samples.length > 0;
    setRecordingState(
      hasSamples ? "Recording Xsens DOT" : "Start sent - waiting for samples",
      hasSamples ? "live" : "idle",
    );
    setConnectionStatus(
      hasSamples ? "Connected - streaming" : "Connected - waiting for stream",
      hasSamples ? "live" : "idle",
      "Rate quantities mode 21 start command was written.",
    );
    elements.uploadState.textContent =
      "DOT stream started; samples are queued and uploaded in order.";
    startPhysicalUploadTimer();
  } catch (error) {
    state.recording = false;
    state.starting = false;
    state.stopped = false;
    markIncomplete(`Could not start DOT measurement: ${error.message}`);
    elements.uploadState.textContent =
      "The session is incomplete; measurement start was not confirmed.";
    if (state.payloadCharacteristic) {
      if (state.notificationHandler) {
        state.payloadCharacteristic.removeEventListener(
          "characteristicvaluechanged",
          state.notificationHandler,
        );
      }
      try {
        await state.payloadCharacteristic.stopNotifications();
      } catch (stopError) {
        markIncomplete(`Could not disable DOT notifications: ${stopError.message}`);
      }
    }
    if (startCommandAttempted && state.sensorDevice?.gatt?.connected) {
      try {
        await writeMeasurementControl(0);
        state.streamMayBeActive = false;
      } catch (stopError) {
        state.streamMayBeActive = true;
        markIncomplete(`Could not send DOT stop after start failure: ${stopError.message}`);
      }
    } else if (startCommandAttempted) {
      state.streamMayBeActive = true;
    }
    await persistCapture();
    await flushQueue();
  } finally {
    state.starting = false;
    updateCounts();
  }
}

async function stopPhysicalCapture() {
  if (!state.recording) return;
  elements.uploadState.textContent = "Sending DOT stop command...";
  try {
    await writeMeasurementControl(0);
    state.streamMayBeActive = false;
  } catch (error) {
    state.streamMayBeActive = true;
    showError(`DOT stop command failed: ${error.message}. Recording state is not reported as stopped.`);
    elements.uploadState.textContent = "Stop command was not acknowledged by the BLE write.";
    return;
  }

  if (state.payloadCharacteristic) {
    try {
      await state.payloadCharacteristic.stopNotifications();
    } catch (error) {
      markIncomplete(`DOT stopped, but notifications could not be disabled: ${error.message}`);
    }
    if (state.notificationHandler) {
      state.payloadCharacteristic.removeEventListener(
        "characteristicvaluechanged",
        state.notificationHandler,
      );
    }
  }
  stopCollection(true);
  setRecordingState("Stop command sent - flushing", "idle");
  setConnectionStatus(
    "Connected - measurement stopped",
    "live",
    "The stop command was written; pending notifications are being flushed.",
  );
  state.notificationHandler = null;
  try {
    await persistCapture();
  } catch (error) {
    markIncomplete(`Could not persist the stopped state in the browser queue: ${error.message}`);
  }
  elements.uploadState.textContent =
    "Stop command sent. Waiting for all queued samples to be acknowledged...";
  const uploaded = await flushQueue();
  if (uploaded) {
    elements.uploadState.textContent =
      "Queue acknowledged. Finalize to verify and save the complete session.";
  }
  updateCounts();
}

async function stopSimulation() {
  if (!state.recording) return;
  stopCollection(true);
  try {
    await persistCapture();
  } catch (error) {
    markIncomplete(`Could not persist the stopped state in the browser queue: ${error.message}`);
  }
  elements.uploadState.textContent =
    "Waiting for all queued samples to be acknowledged...";
  const uploaded = await flushQueue();
  if (uploaded) {
    elements.uploadState.textContent =
      "Queue acknowledged. Finalize to verify and save the complete session.";
  }
  updateCounts();
}

async function finishSession() {
  if (!state.sessionId || state.recording || !state.stopped) return;
  if (state.gapRanges.length > 0 || state.incompleteReasons.length > 0) return;
  if (state.source === "xsens-dot" && state.sampleIndex === 0) {
    markIncomplete("No DOT samples were received; the session cannot be reported as a successful capture.");
    return;
  }
  const uploaded = await flushQueue();
  if (!uploaded) return;
  try {
    const result = await requestJson(`/api/sessions/${state.sessionId}/complete`, {
      method: "POST",
      body: JSON.stringify({
        expectedSampleCount: state.sampleIndex,
        athleteId: state.sessionAthleteId || state.selectedAthleteId,
        note: elements.sessionNote.value.trim(),
      }),
    });
    state.acknowledged = result.acceptedSampleCount;
    state.sessionSaved = true;
    setRecordingState("Saved", "live");
    elements.uploadState.textContent =
      `Session saved with ${result.acceptedSampleCount} server-acknowledged samples.`;
    try {
      await CaptureQueueStore.clearCapture(state.sessionId);
    } catch (error) {
      showError(`Session is saved on the server, but local queue cleanup failed: ${error.message}`);
    }
    await retrieveSession(state.sessionId);
    updateCounts();
  } catch (error) {
    const missing = error.body?.missingRanges;
    const details = missing?.length
      ? ` Missing indices: ${missing.map((range) => `${range.start}-${range.end}`).join(", ")}.`
      : "";
    markIncomplete(`Session was not marked complete: ${error.message}.${details}`);
    elements.uploadState.textContent = "Session remains incomplete on the server.";
  }
}

async function retrieveSession(sessionId) {
  const result = await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}`);
  const missing = result.missingRanges || [];
  const missingText = missing.length
    ? ` Missing indices: ${missing.map((range) => `${range.start}-${range.end}`).join(", ")}.`
    : "";
  elements.retrieveResult.textContent =
    `${result.status === "complete" ? "Saved" : "Incomplete"} session: ${result.acceptedSampleCount} sample(s) retrieved from the server.${missingText}`;
  elements.retrieveId.value = result.sessionId;
  elements.sessionId.textContent = result.sessionId;
  state.display = result.samples;
  updateChartUnits(result.source);
  resetChartViews();
  drawSignal();
  return result;
}

function resetSessionState() {
  state.sessionId = null;
  state.source = null;
  state.sessionAthleteId = null;
  state.sessionSaved = false;
  state.sampleIndex = 0;
  state.acknowledged = 0;
  state.samples = [];
  state.display = [];
  state.sampleTimes = [];
  state.gapRanges = [];
  state.incompleteReasons = [];
  state.persistenceError = null;
  state.inFlightBatch = null;
  state.recording = false;
  state.stopped = false;
  elements.sessionNote.value = "";
  elements.sessionId.textContent = "Not created";
  elements.uploadState.textContent = "Ready. Simulation is synthetic; DOT capture requires a connected sensor.";
  elements.error.textContent = "";
  elements.error.hidden = true;
  setRecordingState("Not recording", "idle");
  resetChartViews();
  updateCounts();
  drawSignal();
}

function deleteUnsavedSession() {
  if (!state.sessionId || state.sessionSaved) {
    showError("No unsaved session to delete.");
    return;
  }
  CaptureQueueStore.clearCapture(state.sessionId).then(() => {
    resetSessionState();
    elements.uploadState.textContent = "Session deleted. Ready to start a new recording.";
  }).catch((error) => {
    showError(`Could not delete session: ${error.message}`);
  });
}

function startNewSession() {
  if (state.sessionId && !state.sessionSaved) {
    showError("Please finalize or delete the current session before starting a new one.");
    return;
  }
  resetSessionState();
  elements.uploadState.textContent = "Ready to start a new recording.";
}

function updateBleReadiness() {
  const secure = window.isSecureContext;
  const supported = "bluetooth" in navigator;
  if (!supported) {
    elements.connectionState.textContent = "Web Bluetooth unavailable";
    elements.connectionState.className = "state-chip state-error";
    elements.bleDetail.textContent =
      "This browser does not expose Web Bluetooth. Support must be checked on the intended phone/browser.";
  } else if (!secure) {
    elements.connectionState.textContent = "Secure context required";
    elements.connectionState.className = "state-chip state-error";
    elements.bleDetail.textContent =
      "The current origin is not secure. A secure HTTPS origin is required for remote Web Bluetooth access.";
  } else {
    elements.connectionState.textContent = "Browser API available";
    elements.connectionState.className = "state-chip state-live";
    elements.bleDetail.textContent =
      "Web Bluetooth is exposed here. This does not verify DOT access on the intended phone/browser.";
  }
  elements.connect.disabled = !secure || !supported;
}

async function disconnectSensor() {
  if (!state.sensorDevice || state.recording || state.probeActive) return;
  if (state.sensorDevice.gatt?.connected) state.sensorDevice.gatt.disconnect();
}

async function stopReconnectedSensorStream() {
  if (
    !state.sensorDevice ||
    !state.sensorFirmwareSupported ||
    !state.streamMayBeActive ||
    state.recording
  ) {
    return;
  }
  try {
    await writeMeasurementControl(0);
  } catch (error) {
    markIncomplete(`Could not stop the reconnected DOT stream: ${error.message}`);
    setConnectionStatus(
      "Connected - stream may be active",
      "error",
      `The stop command failed: ${error.message}`,
    );
    updateCounts();
    return;
  }
  state.streamMayBeActive = false;
  setConnectionStatus(
    "Connected - stop command sent",
    "live",
    "The interrupted stream was stopped. Its recording remains incomplete.",
  );
  elements.uploadState.textContent =
    "DOT stop command sent after reconnect. The interrupted session cannot be finalized.";
  try {
    await persistCapture();
  } catch (error) {
    markIncomplete(`DOT stop was sent, but local state could not be saved: ${error.message}`);
  }
  updateCounts();
}

async function restorePendingCapture() {
  try {
    const capture = await CaptureQueueStore.loadCapture();
    if (!capture) return;
    state.sessionId = capture.sessionId;
    state.source = capture.source;
    state.sessionAthleteId = capture.athleteId || null;
    state.selectedAthleteId =
      state.sessionAthleteId || state.selectedAthleteId;
    elements.sessionNote.value = capture.note || "";
    state.sensorProductCode = capture.productCode || null;
    state.sensorFirmwareVersion = capture.firmwareVersion || null;
    state.sensorFirmwareSupported = isFirmwareCaptureSupported(
      state.sensorFirmwareVersion || "",
    );
    updateChartUnits(state.source);
    state.streamMayBeActive =
      capture.source === "xsens-dot" &&
      !Boolean(capture.stopped) &&
      capture.streamMayBeActive !== false;
    state.sampleIndex = capture.nextSampleIndex || 0;
    state.acknowledged = capture.acknowledged || 0;
    state.samples = await CaptureQueueStore.loadSamples(capture.sessionId);
    state.sampleIndex = Math.max(
      state.sampleIndex,
      ...state.samples.map((sample) => sample.sampleIndex + 1),
    );
    state.inFlightBatch = await CaptureQueueStore.loadBatch(capture.sessionId);
    state.recording = false;
    state.stopped = Boolean(capture.stopped);
    if (!state.stopped) {
      markIncomplete(
        "Capture was interrupted before a stop was confirmed. Samples remain recoverable, but this session cannot be finalized.",
      );
    }
    state.display = state.samples.slice();
    resetChartViews();
    elements.sessionId.textContent = state.sessionId;
    elements.retrieveId.value = state.sessionId;
    setRecordingState(
      state.stopped ? "Recovered - upload pending" : "Interrupted - incomplete",
      state.stopped ? "idle" : "error",
    );
    elements.uploadState.textContent =
      `${state.samples.length} unacknowledged sample(s) recovered from browser storage.`;
    try {
      const serverSession = await requestJson(`/api/sessions/${state.sessionId}`);
      state.acknowledged = serverSession.acceptedSampleCount;
      const samplesByIndex = new Map(
        (serverSession.samples || []).map((sample) => [
          sample.sampleIndex,
          sample,
        ]),
      );
      for (const sample of state.samples) {
        samplesByIndex.set(sample.sampleIndex, sample);
      }
      state.display = [...samplesByIndex.values()].sort(
        (left, right) => left.sampleIndex - right.sampleIndex,
      );
      resetChartViews();
      if (serverSession.missingRanges?.length > 0) {
        state.gapRanges = serverSession.missingRanges;
        markIncomplete(
          `Server reports missing sample indices ${state.gapRanges.map((range) => `${range.start}-${range.end}`).join(", ")}.`,
        );
      }
      if (serverSession.status === "complete") {
        await CaptureQueueStore.clearCapture(state.sessionId);
        state.sessionId = null;
        state.samples = [];
        state.inFlightBatch = null;
        state.stopped = false;
        elements.uploadState.textContent =
          "The server confirms this recovered session is already complete.";
      }
    } catch (error) {
      showError(`Could not confirm recovered session with server: ${error.message}`);
    }
    updateCounts();
    drawSignal();
  } catch (error) {
    markIncomplete(`Could not restore the browser upload queue: ${error.message}`);
    elements.uploadState.textContent =
      "Local capture queue could not be restored; do not start a new capture.";
  }
}

elements.connect.addEventListener("click", connectSensor);
elements.athleteSelect.addEventListener("change", selectAthlete);
elements.showAddAthlete.addEventListener("click", () => {
  elements.addAthleteForm.hidden = false;
  elements.newAthleteName.focus();
});
elements.addAthleteForm.addEventListener("submit", addAthlete);
elements.cancelAddAthlete.addEventListener("click", () => {
  elements.addAthleteForm.hidden = true;
  elements.newAthleteName.value = "";
});
elements.sessionNote.addEventListener("change", () => {
  persistCapture().catch((error) => {
    showError(`Could not save the session note in the browser queue: ${error.message}`);
  });
});
elements.disconnect.addEventListener("click", disconnectSensor);
elements.identifyButton.addEventListener("click", identifySensor);
elements.stopStream.addEventListener("click", stopReconnectedSensorStream);
elements.firmwareProbe.addEventListener("click", runFirmwareProbe);
elements.acknowledgeProbeStop.addEventListener("click", acknowledgeProbeStopped);
elements.startSensor.addEventListener("click", startPhysicalCapture);
elements.startSimulation.addEventListener("click", startSimulation);
elements.stop.addEventListener("click", () => {
  if (state.source === "xsens-dot") {
    stopPhysicalCapture();
  } else {
    stopSimulation();
  }
});
elements.retry.addEventListener("click", () => flushQueue());
elements.complete.addEventListener("click", finishSession);
elements.newSession.addEventListener("click", startNewSession);
elements.deleteSession.addEventListener("click", deleteUnsavedSession);
elements.retrieve.addEventListener("click", async () => {
  const sessionId = elements.retrieveId.value.trim();
  if (!sessionId) {
    elements.retrieveResult.textContent = "Enter a session ID to retrieve.";
    return;
  }
  elements.retrieve.disabled = true;
  elements.retrieveResult.textContent = "Loading session...";
  try {
    await retrieveSession(sessionId);
  } catch (error) {
    elements.retrieveResult.textContent = `Could not retrieve session: ${error.message}`;
  } finally {
    elements.retrieve.disabled = false;
  }
});

window.addEventListener("resize", drawSignal);
for (const [name, chart] of Object.entries(signalCharts)) {
  chart.axes.addEventListener("change", () => drawChart(name));
  chart.latest.addEventListener("click", () => {
    state.chartViews[name].followLatest = true;
    updateChartNavigator(name);
    drawChart(name);
  });
  chart.rangeTrack.addEventListener("pointerdown", (event) => {
    if (state.display.length < 2) return;
    const target = event.target instanceof Element ? event.target : null;
    const handle = target?.closest("[data-edge]");
    const selection = target?.closest(".chart-range-selection");
    const view = state.chartViews[name];
    let edge = handle?.dataset.edge || null;
    if (!edge && selection) {
      edge = "pan";
    } else if (!edge) {
      const index = indexAtChartPointer(chart, event.clientX);
      edge =
        Math.abs(index - view.start) <= Math.abs(index - view.end)
          ? "start"
          : "end";
      setChartEdge(name, edge, index);
    }
    view.drag = {
      edge,
      pointerId: event.pointerId,
      startX: event.clientX,
      initialStart: view.start,
      initialEnd: view.end,
    };
    chart.rangeTrack.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  chart.rangeTrack.addEventListener("pointermove", (event) => {
    const view = state.chartViews[name];
    const drag = view.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.edge === "pan") {
      const bounds = chart.rangeTrack.getBoundingClientRect();
      const lastIndex = state.display.length - 1;
      const delta =
        bounds.width > 0
          ? Math.round(((event.clientX - drag.startX) / bounds.width) * lastIndex)
          : 0;
      const span = drag.initialEnd - drag.initialStart;
      view.start = Math.max(0, Math.min(lastIndex - span, drag.initialStart + delta));
      view.end = view.start + span;
      view.followLatest = false;
      updateChartNavigator(name);
      drawChart(name);
    } else {
      setChartEdge(name, drag.edge, indexAtChartPointer(chart, event.clientX));
    }
  });
  const endRangeDrag = (event) => {
    const view = state.chartViews[name];
    if (view.drag?.pointerId === event.pointerId) view.drag = null;
  };
  chart.rangeTrack.addEventListener("pointerup", endRangeDrag);
  chart.rangeTrack.addEventListener("pointercancel", endRangeDrag);
  chart.rangeTrack.addEventListener("keydown", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const edge = target?.dataset.edge;
    if (!edge) return;
    const view = state.chartViews[name];
    const lastIndex = state.display.length - 1;
    if (lastIndex < 1) return;
    const step = event.shiftKey
      ? Math.max(1, Math.round((lastIndex + 1) / 10))
      : 1;
    let next;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      next = (edge === "start" ? view.start : view.end) - step;
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      next = (edge === "start" ? view.start : view.end) + step;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = lastIndex;
    } else {
      return;
    }
    event.preventDefault();
    setChartEdge(name, edge, next);
  });
  updateChartNavigator(name);
}

function preserveUIState() {
  try {
    sessionStorage.setItem("captureSessionNote", elements.sessionNote.value);
    sessionStorage.setItem("selectedAthleteId", state.selectedAthleteId || "");
  } catch (error) {
    console.warn("Could not preserve UI state:", error.message);
  }
}

function restoreUIState() {
  try {
    const savedNote = sessionStorage.getItem("captureSessionNote");
    if (savedNote) {
      elements.sessionNote.value = savedNote;
    }
  } catch (error) {
    console.warn("Could not restore UI state:", error.message);
  }
}

window.addEventListener("beforeunload", preserveUIState);

restoreUIState();
updateBleReadiness();
restoreProbeVerification();
restoreProbeRecoveryState();
updateCounts();
loadAthletes().catch((error) => {
  elements.athleteStatus.textContent =
    `Could not load athletes from the server: ${error.message}`;
});
restorePendingCapture().finally(() => {
  state.captureRestoring = false;
  renderAthletes();
  updateCounts();
});
drawSignal();
elements.retrieveId.value = lastRememberedSession();
