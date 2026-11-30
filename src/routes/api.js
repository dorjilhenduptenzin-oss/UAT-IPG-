const express = require("express");
const Joi = require("joi");
const {
  createTransaction,
  runMkReq,
  buildMpiReq,
  generateHostedFormHtml,
  processCallback,
  runInquiry,
  getTxDetail,
  getDashboard,
  getConfigView,
  exportSafeDiagnostic,
  saveUatPrivateKeyIfGenerated,
  hydrateDurableState,
  persistDurableState
} = require("../services/transactionService");
const { saveTransaction } = require("../storage/transactions");
const { createPaymentLink } = require("../storage/paymentLinks");
const { config } = require("../config/env");
const { logInfo } = require("../utils/logger");
const { renderReturnPage, renderErrorPage, renderNotFoundPage } = require("../ui/pages");

const router = express.Router();

const InitiatePaymentSchema = Joi.object({
  merchantId: Joi.string().allow("").default(""),
  amountMajor: Joi.number().positive().required(),
  currency: Joi.string().valid("840", "356", "064").required(),
  customerName: Joi.string().allow("").default(""),
  customerEmail: Joi.string().allow("").default(""),
  email: Joi.string().allow("").default(""),
  customerRef: Joi.string().allow("").default(""),
  mobilePhone: Joi.string().allow("").default(""),
  cardHolderName: Joi.string().allow("").default(""),
  responseType: Joi.string().valid("STRING", "JSON").default("STRING"),
  responseUrl: Joi.string().allow("").default(""),
  billingAddress: Joi.object({
    city: Joi.string().allow("").default(""),
    state: Joi.string().allow("").default(""),
    country: Joi.string().allow("").default(""),
    postcode: Joi.string().allow("").default(""),
    line1: Joi.string().allow("").default(""),
    line2: Joi.string().allow("").default(""),
    line3: Joi.string().allow("").default("")
  }).default({}),
  shippingAddress: Joi.object({
    city: Joi.string().allow("").default(""),
    state: Joi.string().allow("").default(""),
    country: Joi.string().allow("").default(""),
    postcode: Joi.string().allow("").default(""),
    line1: Joi.string().allow("").default(""),
    line2: Joi.string().allow("").default(""),
    line3: Joi.string().allow("").default("")
  }).default({})
}).unknown(false);

const CardzoneMPIReqSchema = Joi.object({
  cardNumber: Joi.string().allow("").default(""),
  expiry: Joi.string().allow("").default(""),
  cvv: Joi.string().allow("").default(""),
  cardHolderName: Joi.string().allow("").default(""),
  responseType: Joi.string().valid("STRING", "JSON").default("STRING"),
  originalTxnId: Joi.string().allow("").default(""),
  addrMatch: Joi.string().allow("").default(""),
  homePhone: Joi.string().allow("").default(""),
  homePhoneCc: Joi.string().allow("").default(""),
  workPhone: Joi.string().allow("").default(""),
  workPhoneCc: Joi.string().allow("").default(""),
  mobilePhoneCc: Joi.string().allow("").default(""),
  lineItems: Joi.array().items(
    Joi.object({
      MPI_ITEM_ID: Joi.string().allow("").default(""),
      MPI_ITEM_REMARK: Joi.string().allow("").default(""),
      MPI_ITEM_QUANTITY: Joi.string().allow("").default(""),
      MPI_ITEM_AMOUNT: Joi.string().allow("").default(""),
      MPI_ITEM_CURRENCY: Joi.string().allow("").default("")
    })
  ).default([])
}).unknown(false);

const CardzoneMPIResSchema = Joi.object({
  MPI_MERC_ID: Joi.string().allow("").default(""),
  MPI_TRXN_ID: Joi.string().allow("").default(""),
  MPI_MAC: Joi.string().allow("").default(""),
  MPI_ERROR_CODE: Joi.string().allow("").default(""),
  MPI_ERROR_DESC: Joi.string().allow("").default(""),
  MPI_APPR_CODE: Joi.string().allow("").default(""),
  MPI_RRN: Joi.string().allow("").default(""),
  MPI_BIN: Joi.string().allow("").default(""),
  MPI_REFERRAL_CODE: Joi.string().allow("").default(""),
  MPI_CARDHOLDER_INFO: Joi.string().allow("").default("")
}).unknown(true);

const CallbackSchema = CardzoneMPIResSchema;

const InquirySchema = Joi.object({}).unknown(true);

router.post("/initiate", async (req, res) => {
  const { error, value } = InitiatePaymentSchema.validate(req.body || {}, { abortEarly: false });
  if (error) {
    return res.status(400).send(renderErrorPage(`Validation failed: ${error.message}`));
  }

  try {
    const submittedMerchantId = String(value.merchantId || "").trim();
    const effectiveMerchantId = submittedMerchantId || config.MERCHANT_ID;
    if (submittedMerchantId && submittedMerchantId !== config.MERCHANT_ID) {
      logInfo("UAT_INITIATE_MERCHANT_OVERRIDE", {
        submittedMerchantId,
        effectiveMerchantId
      });
    }

    const txn = createTransaction({
      merchantId: effectiveMerchantId,
      amountMajor: value.amountMajor,
      currency: value.currency,
      customerName: value.customerName,
      customerEmail: value.customerEmail || value.email || "",
      mobilePhone: value.mobilePhone,
      responseUrl: value.responseUrl
    });

    const afterMk = await runMkReq(txn.txnId);
    const mkErrorCode = afterMk.mkReq?.response?.errorCode || afterMk.mkReq?.response?.ERROR_CODE;
    const mkErrorDesc =
      afterMk.mkReq?.response?.errorDescription ||
      afterMk.mkReq?.response?.ERROR_DESC ||
      "mkReq rejected";

    if (mkErrorCode !== "000") {
      return res.status(400).send(
        renderErrorPage(
          `mkReq failed for transaction ${txn.txnId}: ${mkErrorCode} - ${mkErrorDesc}`
        )
      );
    }

    buildMpiReq(txn.txnId, {
      cardNumber: "",
      expiry: "",
      cvv: "",
      cardHolderName: value.cardHolderName,
      responseType: value.responseType
    });

    const hostedPage = generateHostedFormHtml(txn.txnId);
    await persistDurableState(txn.txnId);
    return res.type("html").send(hostedPage);
  } catch (caught) {
    return res.status(400).send(renderErrorPage(caught.message || "Initiation failed"));
  }
});

router.get("/config", (req, res) => {
  res.json(getConfigView());
});

router.get("/transactions", (req, res) => {
  const filter = req.query.filter || "ALL";
  res.json({ items: getDashboard(filter) });
});

router.get("/tx/:txnId", async (req, res) => {
  await hydrateDurableState(req.params.txnId);
  const txn = getTxDetail(req.params.txnId);
  if (!txn) {
    return res.status(404).json({ error: "Transaction not found" });
  }
  return res.json(txn);
});

router.post("/transactions", async (req, res) => {
  const { error, value } = InitiatePaymentSchema.validate(req.body || {}, { abortEarly: false });
  if (error) {
    return res.status(400).json({ error: error.message });
  }
  const txn = createTransaction({
    ...value
  });
  await persistDurableState(txn.txnId);
  return res.status(201).json(txn);
});

router.post("/transactions/:txnId/mkreq", async (req, res) => {
  try {
    const txn = await runMkReq(req.params.txnId);
    return res.json({
      txnId: txn.txnId,
      mkReq: txn.mkReq,
      timeline: txn.timeline
    });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

router.post("/transactions/:txnId/mpireq", async (req, res) => {
  try {
    const { error, value } = CardzoneMPIReqSchema.validate(req.body || {}, { abortEarly: false });
    if (error) {
      return res.status(400).json({ error: error.message });
    }

    await hydrateDurableState(req.params.txnId);
    const txn = buildMpiReq(req.params.txnId, value);
    await persistDurableState(txn.txnId);
    return res.json({
      txnId: txn.txnId,
      purchaseIdEqualsMpiTrxnId: txn.txnId === txn.mpiReq.fieldsSafe.MPI_TRXN_ID,
      keyMatch: txn.security.keyMatch,
      localMacVerification: txn.security.localMacVerification,
      mpiReq: txn.mpiReq,
      timeline: txn.timeline
    });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

router.get("/transactions/:txnId/hosted-form", async (req, res) => {
  try {
    await hydrateDurableState(req.params.txnId);
    const html = generateHostedFormHtml(req.params.txnId);
    await persistDurableState(req.params.txnId);
    return res.type("html").send(html);
  } catch (error) {
    return res.status(400).send(error.message);
  }
});

async function handleCallbackRequest(req, res) {
  try {
    console.log("[INFO] CALLBACK_ROUTE_HIT=true");
    const mergedPayload = {
      ...(req.query || {}),
      ...(req.body || {})
    };

    logInfo("MERCHANT_RESULT_ROUTE_HIT", {
      routeHit: true,
      method: req.method,
      contentType: req.headers["content-type"] || "",
      bodyKeys: Object.keys(mergedPayload),
      ip: req.ip || ""
    });

    logInfo("CALLBACK_ROUTE_HIT", {
      routeHit: true,
      method: req.method,
      contentType: req.headers["content-type"] || "",
      bodyKeys: Object.keys(mergedPayload),
      ip: req.ip || ""
    });
    logInfo("CALLBACK_METHOD", { method: req.method });
    logInfo("CALLBACK_CONTENT_TYPE", { contentType: req.headers["content-type"] || "" });

    // Allow harmless test/diagnostic ping requests
    if (mergedPayload.ping || mergedPayload.test) {
      return res.json({ ok: true, ping: true, message: "Callback endpoint reachable" });
    }

    const { error, value } = CallbackSchema.validate(mergedPayload, { abortEarly: false });
    if (error) {
      return res.status(400).json({ error: error.message });
    }

    const userAgent = String(req.headers["user-agent"] || "");
    const isBrowser = /Mozilla\//.test(userAgent) || Boolean(req.headers["sec-fetch-mode"]);

    const candidateTxnId = String(
      value.MPI_TRXN_ID || value.txnId || value.transactionId || value.purchaseId || ""
    ).trim();
    await hydrateDurableState(candidateTxnId);

    const txn = processCallback(value, {
      contentType: req.headers["content-type"] || "",
      source: req.ip || "",
      fromBrowser: isBrowser,
      query: req.query || {}
    });
    await persistDurableState(txn.txnId);

    if (isBrowser) {
      return res.redirect(303, `/api/return?txnId=${encodeURIComponent(txn.txnId)}`);
    }
    return res.json({ ok: true, txnId: txn.txnId, accepted: true });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
}

router.post("/callback", handleCallbackRequest);
router.get("/callback", handleCallbackRequest);

router.post("/transactions/:txnId/hosted-form-submitted", async (req, res) => {
  await hydrateDurableState(req.params.txnId);
  const txn = getTxDetail(req.params.txnId);
  if (!txn) {
    return res.status(404).json({ error: "Transaction not found" });
  }

  const browserPurchaseDate = String(req.body?.finalHtmlMpiPurchDate || "");
  const browserPurchaseId = String(req.body?.finalHtmlPurchaseId || "");
  const browserMerchantId = String(req.body?.finalHtmlMerchantId || "");

  logInfo("UAT_BROWSER_PRE_SUBMIT_FORM_VALUES", {
    transactionId: req.params.txnId,
    BROWSER_FINAL_HTML_MPI_PURCH_DATE: browserPurchaseDate,
    BROWSER_FINAL_HTML_MPI_PURCH_DATE_URLENCODED: encodeURIComponent(browserPurchaseDate),
    BROWSER_FINAL_HTML_PURCHASE_ID: browserPurchaseId,
    BROWSER_FINAL_HTML_MERCHANT_ID: browserMerchantId
  });

  txn.timeline.hostedFormSubmitted = "PASS";
  txn.timeline.hostedSubmitted = "PASS";
  txn.timestamps.hostedFormSubmittedAt = new Date().toISOString();
  saveTransaction(txn);
  await persistDurableState(txn.txnId);

  return res.status(204).end();
});

router.get("/return", async (req, res) => {
  const txnId = req.query.txnId;
  logInfo("RETURN_ROUTE_HIT", {
    method: "GET",
    txnId
  });

  if (!txnId) {
    return res.status(400).send(renderNotFoundPage(""));
  }

  logInfo("RETURN_TXN_ID", {
    transactionId: txnId
  });

  await hydrateDurableState(txnId);
  let txn = getTxDetail(txnId);
  if (!txn) {
    return res.status(404).send(renderNotFoundPage(String(txnId)));
  }

  // Track browser return stage for audit timeline.
  txn.timeline.returnViewed = "PASS";
  txn.timestamps.returnViewedAt = new Date().toISOString();
  saveTransaction(txn);

  const isCallbackReceived = Boolean(txn.callbackReceived || txn.callback?.receivedAt);
  const isCallbackVerified = Boolean(txn.callbackMacVerified || txn.callback?.macVerified);

  logInfo("RETURN_CALLBACK_RECEIVED", {
    transactionId: txnId,
    callbackReceived: isCallbackReceived
  });

  logInfo("RETURN_CALLBACK_MAC_VERIFIED", {
    transactionId: txnId,
    callbackMacVerified: isCallbackVerified
  });

  if (!isCallbackVerified) {
    try {
      await runInquiry(txnId);
      txn = getTxDetail(txnId) || txn;
    } catch {
      // Keep best-known transaction state if inquiry is unavailable.
    }
  }

  const isInquiryVerified = Boolean(txn.inquiry?.macVerified || (txn.inquiry?.result?.outcome && txn.inquiry?.result?.outcome !== "PROCESSING"));
  const trustedSource = isCallbackVerified
    ? "callback"
    : isInquiryVerified
    ? "inquiry"
    : (txn.finalResult?.source || "none");

  logInfo("RETURN_TRUSTED_RESULT_SOURCE", {
    transactionId: txnId,
    source: trustedSource,
    status: txn.status
  });

  await persistDurableState(txnId);
  return res.type("html").send(renderReturnPage(txn));
});

router.post("/return", async (req, res) => {
  const txnId = req.body.txnId || req.query.txnId || req.body.MPI_TRXN_ID;
  logInfo("RETURN_ROUTE_HIT", {
    method: "POST",
    txnId,
    contentType: req.headers["content-type"] || ""
  });

  if (!txnId) {
    return res.status(400).json({ error: "Missing txnId" });
  }

  logInfo("RETURN_TXN_ID", {
    transactionId: txnId
  });

  await hydrateDurableState(txnId);
  const txn = getTxDetail(txnId);
  if (txn) {
    const fields = {
      MPI_MERC_ID: req.body.MPI_MERC_ID || "",
      MPI_TRXN_ID: req.body.MPI_TRXN_ID || txnId || "",
      MPI_MAC: req.body.MPI_MAC || "",
      MPI_ERROR_CODE: req.body.MPI_ERROR_CODE || "",
      MPI_ERROR_DESC: req.body.MPI_ERROR_DESC || "",
      MPI_APPR_CODE: req.body.MPI_APPR_CODE || "",
      MPI_RRN: req.body.MPI_RRN || "",
      MPI_BIN: req.body.MPI_BIN || "",
      MPI_REFERRAL_CODE: req.body.MPI_REFERRAL_CODE || "",
      MPI_CARDHOLDER_INFO: req.body.MPI_CARDHOLDER_INFO || ""
    };

    txn.cardzoneReturn = {
      receivedAt: new Date().toISOString(),
      contentType: req.headers["content-type"] || "",
      source: req.ip || "",
      fields
    };

    txn.diagnostics = txn.diagnostics || {};
    txn.diagnostics.browserReturn = {
      untrusted: true,
      receivedAt: txn.cardzoneReturn.receivedAt,
      fields
    };

    const referer = String(req.headers.referer || "");
    const secFetchSite = String(req.headers["sec-fetch-site"] || "");
    if (referer.includes("uatczsecure.bob.bt") || secFetchSite === "cross-site") {
      txn.timeline.cardzoneResponseReceived = "PASS";
      txn.timeline.cardzoneRedirect = "PASS";
      txn.timeline.cardzonePageLoaded = "UNKNOWN";
      txn.timestamps.cardzoneResponseReceivedAt = new Date().toISOString();
    }

    saveTransaction(txn);
    await persistDurableState(txn.txnId);
  }

  return res.redirect(303, `/api/return?txnId=${encodeURIComponent(txnId)}`);
});

router.post("/transactions/:txnId/inquiry", async (req, res) => {
  try {
    const { error } = InquirySchema.validate(req.body || {}, { abortEarly: false });
    if (error) {
      return res.status(400).json({ error: error.message });
    }

    const txn = await runInquiry(req.params.txnId);
    return res.json({
      txnId: txn.txnId,
      inquiry: txn.inquiry,
      timeline: txn.timeline,
      finalStatus: txn.status
    });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

router.get("/transactions/:txnId/diagnostic", async (req, res) => {
  try {
    await hydrateDurableState(req.params.txnId);
    const report = exportSafeDiagnostic(req.params.txnId);
    return res.json(report);
  } catch (error) {
    return res.status(404).json({ error: error.message });
  }
});

router.post("/transactions/:txnId/persist-key", (req, res) => {
  try {
    const keyPath = saveUatPrivateKeyIfGenerated(req.params.txnId);
    if (!keyPath) {
      return res.status(404).json({ error: "Key not found in runtime" });
    }
    return res.json({
      message: "Private key saved for local UAT only",
      keyPath
    });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

router.post("/payment-links", (req, res) => {
  const txnId = req.body.txnId;
  if (!txnId) return res.status(400).json({ error: "txnId required" });
  const ttlMinutes = Number(req.body.ttlMinutes || 30);
  const link = createPaymentLink(txnId, ttlMinutes);
  return res.status(201).json(link);
});

module.exports = router;
