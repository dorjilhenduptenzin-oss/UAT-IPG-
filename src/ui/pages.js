const { config } = require("../config/env");

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const ICON_PATHS = {
  shield: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 9.5C8 19.3 5 15.5 5 11V6l7-3z"/><path d="M9 12l2 2 4-4"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1"/>'
};

function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

function renderShell({ title, body, narrow = true, inlineScript = "", scriptSrc = "" }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/">
        <span class="brand-mark">${icon("shield")}</span>
        <span class="brand-text">
          <span class="brand-title">CARDZONE 3DS / IPG</span>
          <span class="brand-sub">Bank of Bhutan · UAT test console</span>
        </span>
      </a>
      <div class="badges"><span class="badge badge-warning"><span class="dot"></span>${escapeHtml(config.ENVIRONMENT || "UAT")}</span></div>
    </div>
  </header>
  <main class="container${narrow ? " container-narrow" : ""}">
${body}
  </main>
  <footer class="footer">UAT environment · for testing only</footer>
${inlineScript ? `  <script>${inlineScript}</script>\n` : ""}${scriptSrc ? `  <script src="${escapeHtml(scriptSrc)}"></script>\n` : ""}</body>
</html>`;
}

function formatAmount(amountMajor, currencyAlpha) {
  const n = Number(amountMajor);
  if (!Number.isFinite(n)) {
    return "";
  }
  const formatted = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currencyAlpha || ""} ${formatted}`.trim();
}

function statusTone(status) {
  const s = String(status || "").toUpperCase();
  if (s === "SUCCESS") return "success";
  if (["FAILED", "DECLINED", "ERROR", "REJECTED"].includes(s)) return "danger";
  return "pending";
}

const RESULT_VIEW = {
  success: { icon: "check", title: "Payment approved", label: "Approved", chip: "chip-success" },
  danger: { icon: "x", title: "Payment failed", label: "Failed", chip: "chip-danger" },
  pending: { icon: "clock", title: "Payment pending", label: "Pending", chip: "chip-pending" }
};

const RESULT_PAGE_SCRIPT = `
document.querySelectorAll("[data-copy]").forEach(function (button) {
  button.addEventListener("click", function () {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(button.getAttribute("data-copy")).then(function () {
      button.classList.add("copied");
      setTimeout(function () { button.classList.remove("copied"); }, 1200);
    });
  });
});
`;

function valueOrDash(value) {
  return value ? escapeHtml(value) : '<span class="fact-muted">—</span>';
}

function renderReturnPage(txn) {
  const tone = statusTone(txn.status);
  const view = RESULT_VIEW[tone];
  const callback = txn.callback || {};
  const cbFields = callback.fields || {};
  const inquiry = txn.inquiry || {};
  const returnFields = txn.cardzoneReturn?.fields || {};

  const code = callback.responseCode || cbFields.MPI_ERROR_CODE || inquiry.result?.code || returnFields.MPI_ERROR_CODE || "";
  const description =
    callback.responseDescription || cbFields.MPI_ERROR_DESC || inquiry.result?.description || returnFields.MPI_ERROR_DESC || "";
  const rrn = callback.RRN || cbFields.MPI_RRN || returnFields.MPI_RRN || "";
  const txnId = txn.txnId || "";

  const body = `
    <section class="card result-card tone-${tone}">
      <div class="result-head">
        <div class="eyebrow">Payment Result</div>
        <div class="hero-icon">${icon(view.icon)}</div>
        <h1 class="hero-title">${view.title}</h1>
      </div>
      <dl class="result-list">
        <div class="result-row">
          <dt>Transaction ID</dt>
          <dd><code>${escapeHtml(txnId)}</code><button type="button" class="icon-btn" data-copy="${escapeHtml(txnId)}" title="Copy transaction ID" aria-label="Copy transaction ID">${icon("copy")}</button></dd>
        </div>
        <div class="result-row">
          <dt>Status</dt>
          <dd><span class="chip ${view.chip}">${view.label}</span></dd>
        </div>
        <div class="result-row">
          <dt>Response code</dt>
          <dd><code>${valueOrDash(code)}</code>${description ? `<span class="result-desc">${escapeHtml(description)}</span>` : ""}</dd>
        </div>
        <div class="result-row">
          <dt>RRN</dt>
          <dd><code>${valueOrDash(rrn)}</code></dd>
        </div>
      </dl>
    </section>

    <div class="actions">
      <a class="btn btn-primary" href="/">${icon("arrowLeft")} Back to checkout</a>
    </div>`;

  return renderShell({
    title: `Payment Result · ${txnId}`,
    body,
    inlineScript: RESULT_PAGE_SCRIPT
  });
}

function renderErrorPage(message) {
  const body = `
    <section class="card hero tone-danger">
      <div class="eyebrow">Payment initiation</div>
      <div class="hero-icon">${icon("alert")}</div>
      <h1 class="hero-title">Payment could not be started</h1>
      <p class="hero-reason">The request was stopped before the Cardzone payment page was opened. No card details were sent.</p>
      <pre class="code code-danger">${escapeHtml(message || "Initiation failed")}</pre>
    </section>
    <div class="actions">
      <a class="btn btn-primary" href="/">${icon("arrowLeft")} Back to checkout</a>
    </div>`;
  return renderShell({ title: "Payment initiation failed", body });
}

function renderNotFoundPage(txnId) {
  const body = `
    <section class="card result-card tone-pending">
      <div class="result-head">
        <div class="eyebrow">Payment Result</div>
        <div class="hero-icon">${icon("alert")}</div>
        <h1 class="hero-title">${txnId ? "Transaction not found" : "No transaction specified"}</h1>
        <p class="hero-reason">${txnId
          ? `No record of <code>${escapeHtml(txnId)}</code> is held by this server. It may have been started on a different server, or the record has expired.`
          : "Open this page from a payment return link that includes a transaction ID."}</p>
      </div>
    </section>
    <div class="actions">
      <a class="btn btn-primary" href="/">${icon("arrowLeft")} Back to checkout</a>
    </div>`;
  return renderShell({ title: "Transaction not found", body });
}

function renderRedirectPage({ action, inputsHtml, txnId, amount, merchantId }) {
  const body = `
    <section class="card redirect">
      <div class="spinner spinner-lg" aria-hidden="true"></div>
      <h1 class="hero-title">Redirecting to secure payment</h1>
      <p class="hero-reason">You're being taken to the Cardzone 3-D Secure page to enter your card details. Please don't refresh or close this window.</p>
      <dl class="kv">
        ${amount ? `<dt>Amount</dt><dd>${escapeHtml(amount)}</dd>` : ""}
        <dt>Merchant</dt><dd class="mono">${escapeHtml(merchantId)}</dd>
        <dt>Transaction</dt><dd class="mono">${escapeHtml(txnId)}</dd>
      </dl>
      <form id="mercReqForm" method="POST" action="${escapeHtml(action)}">${inputsHtml}
        <noscript><button type="submit" class="btn btn-primary btn-block">Continue to Cardzone</button></noscript>
      </form>
    </section>`;
  return renderShell({ title: "Cardzone UAT Hosted Payment", body, scriptSrc: "/autopost.js" });
}

module.exports = {
  escapeHtml,
  formatAmount,
  renderReturnPage,
  renderErrorPage,
  renderNotFoundPage,
  renderRedirectPage
};
