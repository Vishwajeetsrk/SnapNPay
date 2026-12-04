/**
 * SnapNPay - OCR Adapter & Deterministic Amount Comparison
 *
 * GOLD RULES:
 * - G13: Never report MATCH if OCR is unavailable, unreadable, or below confidence threshold.
 * - G16: OCR/AI extracts data only; deterministic business rules decide MATCH/MISMATCH/PENDING.
 */

function extractSingleBillAmount_(enteredAmount, uploadedBill, cfg, runtime) {
  const providerName = (runtime && runtime.integrations && runtime.integrations.ocr_provider_name) || 'WEBHOOK';
  const payload = {
    fileId: uploadedBill.id,
    fileName: uploadedBill.name,
    mimeType: uploadedBill.mimeType || '',
    enteredAmount: enteredAmount,
    currency: (runtime && runtime.organization && runtime.organization.currency) || 'INR',
    environment: cfg.environment || 'DEV'
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    headers: cfg.ocrApiKey ? { Authorization: 'Bearer ' + cfg.ocrApiKey } : {},
    payload: JSON.stringify(payload)
  };

  let response;
  try {
    response = UrlFetchApp.fetch(cfg.ocrWebhookUrl, options);
  } catch (err) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: providerName,
      reason: 'WEBHOOK_NETWORK_ERROR',
      errorDetail: err && err.message ? err.message : String(err)
    };
  }

  const code = response.getResponseCode();
  if (code < 200 || code >= 300) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: providerName,
      reason: 'WEBHOOK_HTTP_' + code,
      errorDetail: 'OCR webhook returned HTTP ' + code
    };
  }

  let data;
  try {
    data = JSON.parse(response.getContentText() || '{}');
  } catch (err) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: providerName,
      reason: 'WEBHOOK_INVALID_JSON',
      errorDetail: err && err.message ? err.message : String(err)
    };
  }

  const rawAmount = data.amount;
  const billAmount = (rawAmount === null || rawAmount === undefined || rawAmount === '') ? NaN : Number(rawAmount);
  const rawConf = data.confidence;
  const confidence = (rawConf === null || rawConf === undefined || rawConf === '') ? null : Number(rawConf);

  if (!Number.isFinite(billAmount) || billAmount < 0) {
    return {
      ok: false,
      status: 'UNREADABLE',
      billAmount: null,
      confidence: Number.isFinite(confidence) ? confidence : null,
      provider: data.provider || providerName,
      reason: 'AMOUNT_UNREADABLE',
      errorDetail: 'OCR could not extract a valid non-negative amount.'
    };
  }

  const threshold = runtime && runtime.app ? runtime.app.ocrConfidenceThreshold : 0.80;
  if (confidence === null || !Number.isFinite(confidence) || confidence < threshold) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: Math.round(billAmount * 100) / 100,
      confidence: Number.isFinite(confidence) ? confidence : null,
      provider: data.provider || providerName,
      reason: 'LOW_CONFIDENCE',
      errorDetail: 'OCR confidence (' + (confidence === null ? 'missing' : confidence) + ') is below threshold (' + threshold + ').'
    };
  }

  return {
    ok: true,
    billAmount: Math.round(billAmount * 100) / 100,
    confidence: confidence,
    provider: data.provider || providerName
  };
}

function checkBillAmount_(enteredAmount, uploadedBills, runtime) {
  const cfg = getConfig_();
  const rt = runtime || getRuntimeSettings_();
  const mode = (rt.app && rt.app.ocrMode) || cfg.ocrMode || 'MANUAL';

  if (mode === 'MANUAL') {
    return {
      status: 'PENDING',
      billAmount: null,
      difference: null,
      confidence: null,
      provider: 'MANUAL',
      reason: 'MANUAL_MODE',
      errorDetail: ''
    };
  }

  if (mode !== 'WEBHOOK') {
    return {
      status: 'PENDING',
      billAmount: null,
      difference: null,
      confidence: null,
      provider: mode || 'DISABLED',
      reason: 'OCR_DISABLED',
      errorDetail: ''
    };
  }

  if (!cfg.ocrWebhookUrl) {
    return {
      status: 'PENDING',
      billAmount: null,
      difference: null,
      confidence: null,
      provider: 'WEBHOOK_NOT_CONFIGURED',
      reason: 'MISSING_WEBHOOK_URL',
      errorDetail: 'OCR_MODE is WEBHOOK but OCR_WEBHOOK_URL is not configured.'
    };
  }

  const bills = Array.isArray(uploadedBills) ? uploadedBills : (uploadedBills ? [uploadedBills] : []);
  if (!bills.length) {
    return {
      status: 'PENDING',
      billAmount: null,
      difference: null,
      confidence: null,
      provider: 'WEBHOOK',
      reason: 'NO_BILLS',
      errorDetail: 'No bill files available for OCR.'
    };
  }

  const results = bills.map(function(bill) {
    return extractSingleBillAmount_(enteredAmount, bill, cfg, rt);
  });

  // All bills must extract cleanly and meet confidence threshold before reporting MATCH/MISMATCH.
  const firstFailure = results.find(function(r) { return !r.ok; });
  if (firstFailure) {
    const partialBillAmount = bills.length === 1 ? firstFailure.billAmount : null;
    const partialDiff = partialBillAmount !== null ? Math.round((enteredAmount - partialBillAmount) * 100) / 100 : null;
    return {
      status: firstFailure.status || 'PENDING',
      billAmount: partialBillAmount,
      difference: partialDiff,
      confidence: firstFailure.confidence,
      provider: firstFailure.provider,
      reason: bills.length > 1 && firstFailure.status === 'UNREADABLE' ? 'PARTIAL_MULTI_BILL_UNREADABLE' : firstFailure.reason,
      errorDetail: firstFailure.errorDetail || ''
    };
  }

  const totalExtracted = Math.round(results.reduce(function(acc, r) {
    return acc + r.billAmount;
  }, 0) * 100) / 100;

  const minConfidence = results.reduce(function(minC, r) {
    return Math.min(minC, r.confidence);
  }, 1);

  const difference = Math.round((enteredAmount - totalExtracted) * 100) / 100;
  const tolerance = rt.app && Number.isFinite(rt.app.ocrToleranceInr) ? rt.app.ocrToleranceInr : 0.01;
  const isMatch = Math.abs(difference) <= tolerance;

  return {
    status: isMatch ? 'MATCH' : 'MISMATCH',
    billAmount: totalExtracted,
    difference: difference,
    confidence: minConfidence,
    provider: results[0].provider,
    reason: isMatch ? 'EXACT_OR_WITHIN_TOLERANCE' : 'AMOUNT_DIFFERENCE',
    errorDetail: ''
  };
}
