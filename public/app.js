const CURRENCIES = { "840": "USD", "356": "INR", "064": "BTN" };
const USD_MERCHANT = "863990035600270";
const INR_MERCHANTS = ["863990026500270", "863990031500270"];

const PRESETS = {
  loadUsd: { merchantId: USD_MERCHANT, currency: "840", amount: "1.00", name: "UAT USD User", email: "usd-uat@example.com" },
  loadInr: { merchantId: "863990026500270", currency: "356", amount: "10.00", name: "UAT INR User", email: "inr-uat@example.com" },
  loadBtn: { currency: "064", amount: "100.00", name: "UAT Bhutan User", email: "btn-uat@example.com" }
};

const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    throw new Error(data.error || text || `Request failed: ${response.status}`);
  }
  return data;
}

function formatMoney(amount, currencyCode) {
  const alpha = CURRENCIES[currencyCode] || currencyCode || "";
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) {
    return `${alpha} —`;
  }
  return `${alpha} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleString("en-GB", {
    timeZone: "Asia/Thimphu",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function statusTone(status) {
  const s = String(status || "").toUpperCase();
  if (s === "SUCCESS") return "success";
  if (["FAILED", "DECLINED", "ERROR", "REJECTED"].includes(s)) return "danger";
  return "pending";
}

function chip(text, tone) {
  const el = document.createElement("span");
  el.className = `chip chip-${tone}`;
  el.textContent = text;
  return el;
}

function setStatus(text, tone = "info") {
  $("statusPill").className = `badge badge-${tone}`;
  $("statusText").textContent = text;
}

function log(message, tone = "info") {
  const item = document.createElement("li");
  item.className = `log-${tone}`;
  const time = document.createElement("time");
  time.textContent = new Date().toLocaleTimeString("en-GB");
  const text = document.createElement("span");
  text.textContent = message;
  item.append(time, text);
  $("flow").prepend(item);
}

function showFormError(message) {
  const box = $("formError");
  box.textContent = message;
  box.hidden = !message;
  $("amountMajor").setAttribute("aria-invalid", message ? "true" : "false");
}

function updateSummary() {
  const currency = $("currency").value;
  $("summaryAmount").textContent = formatMoney($("amountMajor").value, currency);
  $("summaryCurrency").textContent = `${CURRENCIES[currency]} (${currency})`;
  $("merchantPill").textContent = $("merchantId").value;
}

function setActivePreset(id) {
  Object.keys(PRESETS).forEach((key) => {
    $(key).setAttribute("aria-pressed", String(key === id));
  });
}

function renderEnvironment(cfg) {
  const rows = [
    ["mkReq endpoint", cfg.endpoints?.mkReq],
    ["mercReq endpoint", cfg.endpoints?.mercReq],
    ["Inquiry endpoint", cfg.endpoints?.inquiry],
    ["Server callback", cfg.callbackEndpoint],
    ["Browser return", cfg.returnEndpoint],
    ["State store", cfg.durableStateStore === "kv-rest" ? "Durable (KV REST)" : "Ephemeral (instance only)"],
    ["Cardzone public key", cfg.cardzonePublicKeyConfigured ? "Configured" : "Per-transaction key from mkReq"]
  ];
  const list = $("envList");
  list.textContent = "";
  rows.forEach(([label, value]) => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value || "—";
    list.append(dt, dd);
  });
}

async function loadConfig() {
  try {
    const cfg = await api("/api/config");
    const merchantSelect = $("merchantId");
    if (cfg.merchantId && [...merchantSelect.options].some((o) => o.value === cfg.merchantId)) {
      merchantSelect.value = cfg.merchantId;
    }
    $("envPill").lastChild.textContent = cfg.environment || "UAT";
    $("modePill").textContent = `Mode: ${cfg.mode || "–"}`;
    renderEnvironment(cfg);
    $("raw").textContent = JSON.stringify(cfg, null, 2);
    updateSummary();
    setStatus("Ready", "success");
    log(`Configuration loaded · ${cfg.environment} · ${cfg.mode} mode`, "success");
  } catch (error) {
    setStatus("Config unavailable", "danger");
    log(`Could not load configuration: ${error.message}`, "error");
    $("raw").textContent = String(error.message);
  }
}

async function loadRecent() {
  const body = $("recentBody");
  const empty = $("recentEmpty");
  try {
    const { items = [] } = await api("/api/transactions");
    body.textContent = "";
    empty.hidden = items.length > 0;
    empty.textContent = "No transactions yet. Run a test payment to see it here.";
    items.slice(0, 10).forEach((t) => {
      const row = document.createElement("tr");

      const idCell = document.createElement("td");
      const link = document.createElement("a");
      link.href = `/tx.html?txnId=${encodeURIComponent(t.txnId)}`;
      link.className = "mono";
      link.textContent = t.txnId;
      idCell.append(link);

      const createdCell = document.createElement("td");
      createdCell.textContent = formatTime(t.createdAt);

      const amountCell = document.createElement("td");
      amountCell.className = "num";
      amountCell.textContent = formatMoney(t.amountMajor, t.currency);

      const statusCell = document.createElement("td");
      statusCell.append(chip(t.status || "UNKNOWN", statusTone(t.status)));

      const callbackCell = document.createElement("td");
      callbackCell.textContent = t.callback || "—";

      row.append(idCell, createdCell, amountCell, statusCell, callbackCell);
      body.append(row);
    });
  } catch (error) {
    body.textContent = "";
    empty.hidden = false;
    empty.textContent = `Could not load transactions: ${error.message}`;
  }
}

function syncCurrencyToMerchant() {
  const merchantId = $("merchantId").value;
  if (INR_MERCHANTS.includes(merchantId)) {
    $("currency").value = "356";
  } else if (merchantId === USD_MERCHANT) {
    $("currency").value = "840";
  }
}

function syncMerchantToCurrency() {
  const currency = $("currency").value;
  if (currency === "356" && !INR_MERCHANTS.includes($("merchantId").value)) {
    $("merchantId").value = "863990026500270";
  } else if (currency === "840") {
    $("merchantId").value = USD_MERCHANT;
  }
}

function validate() {
  const amount = $("amountMajor").value.trim();
  if (!amount || !$("currency").value) {
    throw new Error("Amount and currency are required.");
  }
  if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
    throw new Error("Amount must be a positive number.");
  }
}

function setSubmitting(isSubmitting) {
  const button = $("redirect3ds");
  button.disabled = isSubmitting;
  button.classList.toggle("is-loading", isSubmitting);
  button.querySelector(".btn-label").textContent = isSubmitting ? "Contacting Cardzone…" : "Pay with 3-D Secure";
}

function bindEvents() {
  $("merchantId").addEventListener("change", () => {
    syncCurrencyToMerchant();
    setActivePreset(null);
    updateSummary();
  });

  $("currency").addEventListener("change", () => {
    syncMerchantToCurrency();
    setActivePreset(null);
    updateSummary();
  });

  $("amountMajor").addEventListener("input", () => {
    showFormError("");
    updateSummary();
  });

  Object.entries(PRESETS).forEach(([id, preset]) => {
    $(id).addEventListener("click", () => {
      if (preset.merchantId) $("merchantId").value = preset.merchantId;
      $("currency").value = preset.currency;
      $("amountMajor").value = preset.amount;
      $("customerName").value = preset.name;
      $("customerEmail").value = preset.email;
      setActivePreset(id);
      showFormError("");
      updateSummary();
      log(`Loaded ${CURRENCIES[preset.currency]} test data`);
    });
  });

  $("checkoutForm").addEventListener("submit", (event) => {
    try {
      validate();
      showFormError("");
      setSubmitting(true);
      setStatus("Contacting Cardzone", "warning");
      log("Submitting payment · running mkReq and signing MPIReq…", "warning");
    } catch (error) {
      event.preventDefault();
      showFormError(error.message);
      setStatus("Check the form", "danger");
      log(`Validation failed: ${error.message}`, "error");
    }
  });

  $("refreshRecent").addEventListener("click", loadRecent);

  // Restore the button when the browser brings the page back from its cache.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      setSubmitting(false);
      setStatus("Ready", "success");
    }
  });
}

window.addEventListener("error", (event) => {
  log(`Script error: ${event.message}`, "error");
});

window.addEventListener("DOMContentLoaded", async () => {
  bindEvents();
  updateSummary();
  await Promise.all([loadConfig(), loadRecent()]);
});
