const ICONS = {
  done: '<path d="M20 6L9 17l-5-5"/>',
  failed: '<path d="M18 6L6 18M6 6l12 12"/>',
  pending: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  unknown: '<path d="M9.1 9a3 3 0 015.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  idle: '<path d="M6 12h12"/>'
};

const STATE_CHIP = {
  done: ["chip-success", "Passed"],
  failed: ["chip-danger", "Failed"],
  pending: ["chip-pending", "Pending"],
  unknown: ["chip-pending", ""],
  idle: ["", "Not recorded"]
};

function qp(name) {
  return new URLSearchParams(window.location.search).get(name);
}

function stageState(value) {
  const v = String(value || "").toUpperCase();
  if (v === "PASS" || v === "SUCCESS") return "done";
  if (v === "FAIL" || v === "FAILED") return "failed";
  if (v === "PENDING" || v === "PROCESSING") return "pending";
  if (!v || v === "NOT RUN") return "idle";
  return "unknown";
}

function statusTone(status) {
  const s = String(status || "").toUpperCase();
  if (s === "SUCCESS") return "success";
  if (["FAILED", "DECLINED", "ERROR", "REJECTED"].includes(s)) return "danger";
  return "pending";
}

function formatTime(iso) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "—";
  return `${date.toLocaleString("en-GB", {
    timeZone: "Asia/Thimphu",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  })} BTT`;
}

function chip(text, cls) {
  const el = document.createElement("span");
  el.className = `chip ${cls || ""}`.trim();
  el.textContent = text;
  return el;
}

function renderMeta(data) {
  const callback = data.callback || {};
  const fields = callback.fields || {};
  const rows = [
    ["Transaction ID", data.txnId],
    ["Merchant", data.merchantId],
    ["Amount", data.amountMajor ? `${data.currencyAlpha || data.currency || ""} ${data.amountMajor}` : ""],
    ["Created", formatTime(data.createdAt)],
    ["Callback", data.callbackStatus],
    ["Callback MAC", String(data.callbackMacVerified ?? callback.macVerified ?? "NOT RUN")],
    ["Response code", callback.responseCode || fields.MPI_ERROR_CODE],
    ["Description", callback.responseDescription || fields.MPI_ERROR_DESC],
    ["Approval code", callback.approvalCode || fields.MPI_APPR_CODE],
    ["RRN", callback.RRN || fields.MPI_RRN]
  ];
  const list = document.getElementById("meta");
  list.textContent = "";
  rows.forEach(([label, value]) => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value || "—";
    list.append(dt, dd);
  });
}

function renderTimeline(timeline) {
  const items = [
    ["Transaction created", timeline.created],
    ["RSA key generated / loaded", timeline.key],
    ["mkReq sent", timeline.mkreqSent],
    ["mkReq response", timeline.mkreqResponse],
    ["MPIReq created", timeline.mpireqCreated || timeline.mpiBuilt],
    ["MPI_MAC generated", timeline.macGenerated],
    ["Hosted form generated", timeline.hostedFormGenerated],
    ["Hosted form submitted", timeline.hostedFormSubmitted],
    ["Cardzone response received", timeline.cardzoneResponseReceived],
    ["Cardzone card form present", timeline.cardzoneCardFormPresent],
    ["Cardzone redirect", timeline.cardzoneRedirect],
    ["Callback received", timeline.callbackReceived],
    ["Callback MAC verified", timeline.callbackMacVerified],
    ["Inquiry request", timeline.inquiryRequest],
    ["Inquiry result", timeline.inquiryResult],
    ["Inquiry", timeline.inquiry],
    ["Final result", timeline.final]
  ];

  const list = document.getElementById("timeline");
  list.textContent = "";
  items.forEach(([label, value]) => {
    const state = stageState(value);
    const li = document.createElement("li");
    li.className = `step is-${state}`;

    const iconWrap = document.createElement("span");
    iconWrap.className = "step-icon";
    iconWrap.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[state]}</svg>`;

    const labelEl = document.createElement("div");
    labelEl.className = "step-label";
    labelEl.textContent = label;

    const [cls, text] = STATE_CHIP[state];
    li.append(iconWrap, labelEl, chip(text || String(value), cls));
    list.append(li);
  });
}

async function load() {
  const txnId = qp("txnId");
  const sub = document.getElementById("metaSub");
  if (!txnId) {
    sub.textContent = "No transaction ID was given. Open a transaction from the console.";
    return;
  }

  const response = await fetch(`/api/tx/${encodeURIComponent(txnId)}`);
  const data = await response.json();
  if (!response.ok) {
    sub.textContent = data.error || "Failed to load the transaction.";
    return;
  }

  sub.textContent = `Transaction ${data.txnId}`;
  const tone = statusTone(data.status);
  const chipClass = { success: "chip-success", danger: "chip-danger", pending: "chip-pending" }[tone];
  document.getElementById("statusChip").replaceChildren(chip(data.status || "UNKNOWN", chipClass));
  document.getElementById("resultLink").href = `/api/return?txnId=${encodeURIComponent(data.txnId)}`;

  renderMeta(data);
  renderTimeline(data.timeline || {});
  document.getElementById("raw").textContent = JSON.stringify(data, null, 2);
}

load().catch((error) => {
  document.getElementById("metaSub").textContent = `Failed to load: ${error.message}`;
});
