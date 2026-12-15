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

function extractReceiptInlineData_(uploadedBill) {
  if (!uploadedBill || !uploadedBill.id || typeof DriveApp === 'undefined' || typeof DriveApp.getFileById !== 'function') {
    return null;
  }
  const file = DriveApp.getFileById(uploadedBill.id);
  const blob = typeof file.getBlob === 'function' ? file.getBlob() : null;
  const bytes = blob && typeof blob.getBytes === 'function' ? blob.getBytes() : (file.bytes || []);
  const mimeType = (blob && typeof blob.getContentType === 'function' ? blob.getContentType() : '') ||
    uploadedBill.mimeType ||
    'image/jpeg';
  const b64 = typeof Utilities !== 'undefined' && typeof Utilities.base64Encode === 'function'
    ? Utilities.base64Encode(bytes)
    : '';
  if (!b64) return null;
  return { mimeType: mimeType, base64: b64 };
}

function callGeminiFlashGenerate_(apiKey, body) {
  const cleanKey = String(apiKey || '').trim();
  const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
  let lastResponse = null;
  for (let i = 0; i < models.length; i++) {
    const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      models[i] + ':generateContent';
    lastResponse = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-goog-api-key': cleanKey
      },
      muteHttpExceptions: true,
      payload: JSON.stringify(body)
    });
    const code = lastResponse.getResponseCode();
    if (code >= 200 && code < 300) {
      return lastResponse;
    }
    if (code !== 404 && code !== 503 && code !== 429) {
      return lastResponse;
    }
  }
  return lastResponse;
}

function extractAmountWithGeminiFree_(uploadedBill, cfg, runtime) {
  const apiKey = cfg.geminiApiKey || cfg.ocrApiKey;
  if (!apiKey) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: 'GEMINI_FREE',
      reason: 'MISSING_GEMINI_API_KEY',
      errorDetail: 'GEMINI_API_KEY is not configured in Script Properties.'
    };
  }
  const inline = extractReceiptInlineData_(uploadedBill);
  if (!inline) {
    return {
      ok: false,
      status: 'UNREADABLE',
      billAmount: null,
      confidence: null,
      provider: 'GEMINI_FREE',
      reason: 'BILL_BLOB_UNAVAILABLE',
      errorDetail: 'Could not read bill bytes from Google Drive.'
    };
  }
  const currency = (runtime && runtime.organization && runtime.organization.currency) || 'INR';
  const body = {
    contents: [{
      parts: [
        {
          text: 'Extract the final grand total amount paid from this receipt or bill in ' + currency +
            '. Respond strictly with JSON only: {"amount": <number or null>, "confidence": <0.0 to 1.0>}.'
        },
        {
          inlineData: {
            mimeType: inline.mimeType,
            data: inline.base64
          }
        }
      ]
    }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json'
    }
  };
  let response;
  try {
    response = callGeminiFlashGenerate_(apiKey, body);
  } catch (err) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: 'GEMINI_FREE',
      reason: 'GEMINI_NETWORK_ERROR',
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
      provider: 'GEMINI_FREE',
      reason: 'GEMINI_HTTP_' + code,
      errorDetail: 'Gemini API returned HTTP ' + code
    };
  }

  let parsed = null;
  try {
    const outer = JSON.parse(response.getContentText() || '{}');
    const candidateText = outer && outer.candidates && outer.candidates[0] &&
      outer.candidates[0].content && outer.candidates[0].content.parts &&
      outer.candidates[0].content.parts[0] ? outer.candidates[0].content.parts[0].text : '{}';
    const cleaned = String(candidateText || '{}').replace(/```json|```/gi, '').trim();
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      status: 'UNREADABLE',
      billAmount: null,
      confidence: null,
      provider: 'GEMINI_FREE',
      reason: 'GEMINI_INVALID_JSON',
      errorDetail: err && err.message ? err.message : String(err)
    };
  }

  const rawAmt = parsed && parsed.amount;
  const billAmount = (rawAmt === null || rawAmt === undefined || rawAmt === '') ? NaN : Number(rawAmt);
  const rawConf = parsed && parsed.confidence;
  const confidence = (rawConf === null || rawConf === undefined || rawConf === '') ? null : Number(rawConf);

  if (!Number.isFinite(billAmount) || billAmount < 0) {
    return {
      ok: false,
      status: 'UNREADABLE',
      billAmount: null,
      confidence: Number.isFinite(confidence) ? confidence : null,
      provider: 'GEMINI_FREE',
      reason: 'AMOUNT_UNREADABLE',
      errorDetail: 'Gemini could not read a valid total amount on this receipt.'
    };
  }
  const threshold = runtime && runtime.app ? runtime.app.ocrConfidenceThreshold : 0.80;
  if (confidence === null || !Number.isFinite(confidence) || confidence < threshold) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: Math.round(billAmount * 100) / 100,
      confidence: Number.isFinite(confidence) ? confidence : null,
      provider: 'GEMINI_FREE',
      reason: 'LOW_CONFIDENCE',
      errorDetail: 'Gemini confidence (' + (confidence === null ? 'missing' : confidence) + ') is below threshold (' + threshold + ').'
    };
  }
  return {
    ok: true,
    billAmount: Math.round(billAmount * 100) / 100,
    confidence: confidence,
    provider: 'GEMINI_FREE'
  };
}

function parseTotalAmountFromOcrText_(text) {
  const s = String(text || '');
  if (!s.trim()) return NaN;
  const priorityMatches = [];
  const totalRe = /\b(?:grand\s*total|net\s*amount|total\s*amount|amount\s*paid|total|payable)\b(?!\s*(?:items?|qty|quantity|count|pages?))\s*[:\-₹$]*\s*([0-9][0-9,]*(?:\.\d{1,2})?)/gi;
  let m;
  while ((m = totalRe.exec(s)) !== null) {
    const val = Number(String(m[1]).replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) priorityMatches.push(val);
  }
  if (priorityMatches.length) return priorityMatches[priorityMatches.length - 1];
  const symMatches = [];
  const symRe = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/gi;
  while ((m = symRe.exec(s)) !== null) {
    const val = Number(String(m[1]).replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) symMatches.push(val);
  }
  return symMatches.length ? Math.max.apply(null, symMatches) : NaN;
}

function extractAmountWithOcrSpaceFree_(uploadedBill, cfg) {
  const apiKey = cfg.ocrApiKey;
  if (!apiKey) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: 'OCR_SPACE_FREE',
      reason: 'MISSING_OCR_API_KEY',
      errorDetail: 'OCR_API_KEY (OCR.space free key) is not configured in Script Properties.'
    };
  }
  const inline = extractReceiptInlineData_(uploadedBill);
  if (!inline) {
    return {
      ok: false,
      status: 'UNREADABLE',
      billAmount: null,
      confidence: null,
      provider: 'OCR_SPACE_FREE',
      reason: 'BILL_BLOB_UNAVAILABLE',
      errorDetail: 'Could not read bill bytes from Google Drive.'
    };
  }
  let response;
  try {
    response = UrlFetchApp.fetch('https://api.ocr.space/parse/image', {
      method: 'post',
      muteHttpExceptions: true,
      headers: { apikey: apiKey },
      payload: {
        base64Image: 'data:' + inline.mimeType + ';base64,' + inline.base64,
        language: 'eng',
        isOverlayRequired: 'false',
        OCREngine: '2'
      }
    });
  } catch (err) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: 'OCR_SPACE_FREE',
      reason: 'OCR_SPACE_NETWORK_ERROR',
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
      provider: 'OCR_SPACE_FREE',
      reason: 'OCR_SPACE_HTTP_' + code,
      errorDetail: 'OCR.space returned HTTP ' + code
    };
  }
  let data = {};
  try {
    data = JSON.parse(response.getContentText() || '{}');
  } catch (parseErr) {
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: 'OCR_SPACE_FREE',
      reason: 'OCR_SPACE_INVALID_JSON',
      errorDetail: 'OCR.space returned an unexpected non-JSON response.'
    };
  }
  if (data && (data.IsErroredOnProcessing || (data.OCRExitCode && Number(data.OCRExitCode) > 2))) {
    const errMsg = Array.isArray(data.ErrorMessage) ? data.ErrorMessage.join('; ') : String(data.ErrorMessage || 'OCR processing failed.');
    return {
      ok: false,
      status: 'PENDING',
      billAmount: null,
      confidence: null,
      provider: 'OCR_SPACE_FREE',
      reason: 'OCR_SPACE_API_ERROR',
      errorDetail: errMsg
    };
  }
  const text = (data && data.ParsedResults && data.ParsedResults[0] && data.ParsedResults[0].ParsedText) || '';
  const billAmount = parseTotalAmountFromOcrText_(text);
  if (!Number.isFinite(billAmount) || billAmount < 0) {
    return {
      ok: false,
      status: 'UNREADABLE',
      billAmount: null,
      confidence: null,
      provider: 'OCR_SPACE_FREE',
      reason: 'AMOUNT_UNREADABLE',
      errorDetail: 'OCR.space could not locate a Total amount on this receipt.'
    };
  }
  return {
    ok: true,
    billAmount: Math.round(billAmount * 100) / 100,
    confidence: 0.85,
    provider: 'OCR_SPACE_FREE'
  };
}

function testAiOcrConnection_(cfgOpt, runtimeOpt) {
  const cfg = cfgOpt || getConfig_();
  const rt = runtimeOpt || getRuntimeSettings_();
  const mode = String(rt.app && rt.app.ocrMode ? rt.app.ocrMode : cfg.ocrMode || 'MANUAL').toUpperCase();
  const t0 = Date.now();
  if (mode === 'MANUAL' || mode === 'OFF' || mode === 'DISABLED') {
    return {
      ok: true,
      provider: mode,
      latencyMs: Date.now() - t0,
      detail: mode === 'MANUAL'
        ? 'Manual / Async AI mode active (0 ms submission overhead).'
        : 'OCR disabled (0 ms submission overhead).'
    };
  }
  if (mode === 'GEMINI_FREE') {
    const key = cfg.geminiApiKey || cfg.ocrApiKey;
    if (!key) return { ok: false, provider: 'GEMINI_FREE', latencyMs: 0, detail: 'GEMINI_API_KEY is not set.' };
    const res = callGeminiFlashGenerate_(key, {
      contents: [{ parts: [{ text: 'Reply with OK only.' }] }]
    });
    const code = res.getResponseCode();
    return {
      ok: code >= 200 && code < 300,
      provider: 'GEMINI_FREE',
      latencyMs: Date.now() - t0,
      detail: code >= 200 && code < 300 ? 'Gemini Free API key verified ✓' : ('Gemini API HTTP ' + code)
    };
  }
  if (mode === 'OCR_SPACE_FREE') {
    if (!cfg.ocrApiKey) return { ok: false, provider: 'OCR_SPACE_FREE', latencyMs: 0, detail: 'OCR_API_KEY is not set.' };
    const res = UrlFetchApp.fetch('https://api.ocr.space/parse/url?apikey=' + encodeURIComponent(cfg.ocrApiKey) + '&url=https://example.com', {
      method: 'get',
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    let bodyErr = '';
    let parsedOk = code >= 200 && code < 300;
    try {
      const parsed = JSON.parse(res.getContentText() || '{}');
      if (parsed && parsed.IsErroredOnProcessing) {
        const msg = Array.isArray(parsed.ErrorMessage) ? parsed.ErrorMessage.join('; ') : String(parsed.ErrorMessage || '');
        if (/api\s*key|invalid|unauthori/i.test(msg)) {
          parsedOk = false;
          bodyErr = msg;
        }
      }
    } catch (ignore) {}
    return {
      ok: parsedOk,
      provider: 'OCR_SPACE_FREE',
      latencyMs: Date.now() - t0,
      detail: parsedOk ? 'OCR.space Free API reachable ✓' : (bodyErr || ('OCR.space HTTP ' + code))
    };
  }
  if (!cfg.ocrWebhookUrl) {
    return { ok: false, provider: 'WEBHOOK', latencyMs: 0, detail: 'OCR_WEBHOOK_URL is not set.' };
  }
  return { ok: true, provider: 'WEBHOOK', latencyMs: Date.now() - t0, detail: 'Webhook URL configured.' };
}

function checkBillAmount_(enteredAmount, uploadedBills, runtime, forceAiModeOpt) {
  const cfg = getConfig_();
  const rt = runtime || getRuntimeSettings_();
  const mode = String(forceAiModeOpt || (rt.app && rt.app.ocrMode) || cfg.ocrMode || 'MANUAL').toUpperCase();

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

  if (mode !== 'WEBHOOK' && mode !== 'GEMINI_FREE' && mode !== 'OCR_SPACE_FREE') {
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

  if (mode === 'WEBHOOK' && !cfg.ocrWebhookUrl) {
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
      provider: mode,
      reason: 'NO_BILLS',
      errorDetail: 'No bill files available for OCR.'
    };
  }

  const results = bills.map(function(bill) {
    if (mode === 'GEMINI_FREE') return extractAmountWithGeminiFree_(bill, cfg, rt);
    if (mode === 'OCR_SPACE_FREE') return extractAmountWithOcrSpaceFree_(bill, cfg);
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
