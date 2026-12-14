// ../backend/src/app.ts
import http from "node:http";

// ../backend/src/config/env.ts
var DEV_JWT_FALLBACK = "snapnpay-dev-only-jwt-secret-change-me";
var DEV_BRIDGE_FALLBACK = "snapnpay-dev-bridge-secret";
function isPlaceholderValue(value) {
  const v = value.trim().toLowerCase();
  if (!v) return true;
  return v.includes("replace-with") || v.startsWith("your-") || v.includes("your_deployment_id") || v === "unconfigured";
}
function validateProductionEnv(env) {
  if (env.environment !== "PRODUCTION") return;
  const errors = [];
  if (isPlaceholderValue(env.jwtSecret) || env.jwtSecret === DEV_JWT_FALLBACK || env.jwtSecret.length < 32) {
    errors.push("JWT_SECRET must be a strong non-default secret (at least 32 characters) in PRODUCTION.");
  }
  if (!env.allowedDomains.length || env.allowedDomains.includes("example.org")) {
    errors.push("ALLOWED_DOMAINS must specify your real organization domain(s), not example.org, in PRODUCTION.");
  }
  if (env.dbDriver === "apps_script") {
    if (isPlaceholderValue(env.bridgeSharedSecret) || env.bridgeSharedSecret === DEV_BRIDGE_FALLBACK || env.bridgeSharedSecret.length < 32) {
      errors.push("BRIDGE_SHARED_SECRET must be a strong non-default secret (at least 32 characters) in PRODUCTION.");
    }
  }
  if (errors.length > 0) {
    throw new Error(`Invalid PRODUCTION configuration:
- ${errors.join("\n- ")}`);
  }
}
function loadEnv() {
  const envName = (process.env.ENVIRONMENT || "DEV").toUpperCase();
  const environment = envName === "PRODUCTION" || envName === "STAGING" ? envName : "DEV";
  const driverRaw = (process.env.DB_DRIVER || "memory").toLowerCase();
  const dbDriver = driverRaw === "apps_script" || driverRaw === "google_workspace" || driverRaw === "postgres" ? driverRaw : "memory";
  const parsePositiveInt = (raw, fallback) => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };
  const env = {
    port: parsePositiveInt(process.env.PORT, 4e3),
    environment,
    jwtSecret: process.env.JWT_SECRET || DEV_JWT_FALLBACK,
    bridgeSharedSecret: process.env.BRIDGE_SHARED_SECRET || DEV_BRIDGE_FALLBACK,
    allowedDomains: (process.env.ALLOWED_DOMAINS || "example.org").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean),
    googleClientId: process.env.GOOGLE_CLIENT_ID || "",
    dbDriver,
    appsScriptBridgeUrl: process.env.APPS_SCRIPT_BRIDGE_URL || "",
    bridgeServiceActorEmail: (process.env.BRIDGE_SERVICE_ACTOR_EMAIL || "").trim().toLowerCase(),
    corsAllowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean),
    firebaseProjectId: (process.env.FIREBASE_PROJECT_ID || "snapnpay-30e78").trim(),
    firebaseClientEmail: (process.env.FIREBASE_CLIENT_EMAIL || "").trim(),
    firebasePrivateKey: process.env.FIREBASE_PRIVATE_KEY || "",
    devAdminEmail: (process.env.DEV_ADMIN_EMAIL || "").trim().toLowerCase(),
    googleSpreadsheetId: process.env.GOOGLE_SPREADSHEET_ID || "",
    googleRootDriveFolderId: process.env.GOOGLE_ROOT_DRIVE_FOLDER_ID || "",
    databaseUrl: process.env.DATABASE_URL || "",
    maxFileMb: parsePositiveInt(process.env.MAX_FILE_MB, 8),
    maxFilesPerSubmission: parsePositiveInt(process.env.MAX_FILES_PER_SUBMISSION, 5)
  };
  validateProductionEnv(env);
  return env;
}

// ../backend/src/services/firebaseService.ts
import crypto from "node:crypto";
var FIREBASE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var cachedCerts = null;
var firebaseAppInitialized = false;
var firebaseAdminAuth = null;
var firebaseAdminMessaging = null;
async function ensureFirebaseAdmin(env) {
  if (firebaseAppInitialized) return Boolean(firebaseAdminAuth);
  firebaseAppInitialized = true;
  const hasCert = Boolean(env.firebaseProjectId && env.firebaseClientEmail && env.firebasePrivateKey);
  const hasAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  if (!hasCert && !hasAdc) return false;
  try {
    const appMod = await import("firebase-admin/app");
    const authMod = await import("firebase-admin/auth");
    const msgMod = await import("firebase-admin/messaging");
    if (!appMod.getApps().length) {
      if (hasCert) {
        appMod.initializeApp({
          credential: appMod.cert({
            projectId: env.firebaseProjectId,
            clientEmail: env.firebaseClientEmail,
            privateKey: env.firebasePrivateKey.replace(/\\n/g, "\n")
          }),
          projectId: env.firebaseProjectId
        });
      } else {
        appMod.initializeApp({ projectId: env.firebaseProjectId || void 0 });
      }
    }
    firebaseAdminAuth = authMod.getAuth();
    firebaseAdminMessaging = msgMod.getMessaging();
    return true;
  } catch (err) {
    console.warn("[firebase] Admin SDK initialization skipped:", err instanceof Error ? err.message : err);
    return false;
  }
}
async function fetchFirebasePublicCerts() {
  if (cachedCerts && cachedCerts.expiresAt > Date.now()) {
    return cachedCerts.keys;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8e3);
  try {
    const res = await fetch(FIREBASE_CERTS_URL, { signal: controller.signal });
    if (!res.ok) {
      throw new AuthError(503, "SNP-AUTH-FB00", "Unable to fetch Firebase public signing certificates.");
    }
    const keys = await res.json();
    const cc = res.headers.get("cache-control") || "";
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const ttlMs = maxAgeMatch ? Math.min(36e5, Math.max(6e4, Number(maxAgeMatch[1]) * 1e3)) : 3e5;
    cachedCerts = { keys, expiresAt: Date.now() + ttlMs };
    return keys;
  } finally {
    clearTimeout(timer);
  }
}
function decodeBase64UrlJson(segment) {
  const json = Buffer.from(segment, "base64url").toString("utf8");
  return JSON.parse(json);
}
async function verifyFirebaseTokenWithPublicCerts(idToken, projectId) {
  const parts = String(idToken || "").trim().split(".");
  if (parts.length !== 3) {
    throw new AuthError(401, "SNP-AUTH-FB01", "Malformed Firebase ID token.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = decodeBase64UrlJson(headerB64);
    payload = decodeBase64UrlJson(payloadB64);
  } catch {
    throw new AuthError(401, "SNP-AUTH-FB01", "Invalid Firebase ID token payload.");
  }
  if (header.alg !== "RS256" || !header.kid) {
    throw new AuthError(401, "SNP-AUTH-FB01", "Unsupported Firebase token algorithm.");
  }
  const certs = await fetchFirebasePublicCerts();
  const pem = certs[header.kid];
  if (!pem) {
    throw new AuthError(401, "SNP-AUTH-FB01", "Unknown Firebase signing key.");
  }
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = Buffer.from(sigB64, "base64url");
  if (!verifier.verify(pem, signature)) {
    throw new AuthError(401, "SNP-AUTH-FB01", "Invalid Firebase token signature.");
  }
  const nowSec = Math.floor(Date.now() / 1e3);
  const exp = Number(payload.exp || 0);
  const authTime = Number(payload.auth_time || 0);
  const iat = Number(payload.iat || 0);
  const sub = String(payload.sub || "").trim();
  const aud = String(payload.aud || "").trim();
  const iss = String(payload.iss || "").trim();
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (!projectId || aud !== projectId || iss !== expectedIss || !sub) {
    throw new AuthError(401, "SNP-AUTH-FB02", "Firebase token project or issuer mismatch.");
  }
  if (!exp || exp <= nowSec || iat > nowSec + 300 || authTime > nowSec + 300) {
    throw new AuthError(401, "SNP-AUTH-FB03", "Firebase session expired. Please sign in again.");
  }
  const email = String(payload.email || "").trim().toLowerCase();
  const emailVerified = payload.email_verified === true;
  if (!email || !emailVerified) {
    throw new AuthError(401, "SNP-AUTH-FB04", "Please verify your email address before signing in.");
  }
  const firebaseMeta = payload.firebase || {};
  return {
    uid: sub,
    email,
    emailVerified,
    name: payload.name ? String(payload.name) : void 0,
    picture: payload.picture ? String(payload.picture) : void 0,
    provider: firebaseMeta.sign_in_provider
  };
}
async function verifyFirebaseIdToken(idToken, env) {
  const hasAdmin = await ensureFirebaseAdmin(env);
  if (hasAdmin && firebaseAdminAuth) {
    try {
      const decoded = await firebaseAdminAuth.verifyIdToken(idToken, true);
      const email = String(decoded.email || "").trim().toLowerCase();
      const emailVerified = decoded.email_verified === true;
      if (!email || !emailVerified) {
        throw new AuthError(401, "SNP-AUTH-FB04", "Please verify your email address before signing in.");
      }
      const fb = decoded.firebase || {};
      return {
        uid: String(decoded.uid || decoded.sub || ""),
        email,
        emailVerified,
        name: decoded.name ? String(decoded.name) : void 0,
        picture: decoded.picture ? String(decoded.picture) : void 0,
        provider: fb.sign_in_provider
      };
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError(401, "SNP-AUTH-FB01", err instanceof Error ? err.message : "Firebase token invalid.");
    }
  }
  const projectId = env.firebaseProjectId;
  if (!projectId) {
    throw new AuthError(401, "SNP-AUTH-FB05", "FIREBASE_PROJECT_ID is not configured on backend.");
  }
  return verifyFirebaseTokenWithPublicCerts(idToken, projectId);
}
async function syncFirebaseAuthUser(env, email, name, active, _role) {
  const hasAdmin = await ensureFirebaseAdmin(env);
  if (!hasAdmin || !firebaseAdminAuth) return { synced: false };
  try {
    try {
      const existing = await firebaseAdminAuth.getUserByEmail(email);
      await firebaseAdminAuth.updateUser(existing.uid, {
        displayName: name,
        disabled: !active
      });
      return { synced: true, uid: existing.uid };
    } catch (lookupErr) {
      const code = lookupErr?.code || "";
      if (code === "auth/user-not-found") {
        const created = await firebaseAdminAuth.createUser({
          email,
          displayName: name,
          disabled: !active,
          emailVerified: false
        });
        return { synced: true, uid: created.uid };
      }
      throw lookupErr;
    }
  } catch (err) {
    console.warn("[firebase] syncFirebaseAuthUser skipped:", err instanceof Error ? err.message : err);
    return { synced: false };
  }
}
async function generateFirebasePasswordResetLink(env, email, name, role) {
  const hasAdmin = await ensureFirebaseAdmin(env);
  if (!hasAdmin || !firebaseAdminAuth) {
    return { adminConfigured: false };
  }
  await syncFirebaseAuthUser(env, email, name, true, role);
  const resetUrl = await firebaseAdminAuth.generatePasswordResetLink(email.trim().toLowerCase());
  return { adminConfigured: true, resetUrl };
}
async function dispatchFcmNotification(env, tokens, data, notification) {
  const cleanTokens = Array.from(new Set(tokens.map((t) => t.trim()).filter(Boolean)));
  if (!cleanTokens.length) return { sent: 0, failed: 0 };
  const hasAdmin = await ensureFirebaseAdmin(env);
  if (!hasAdmin || !firebaseAdminMessaging) {
    return { sent: 0, failed: 0 };
  }
  try {
    const res = await firebaseAdminMessaging.sendEachForMulticast({
      tokens: cleanTokens,
      data,
      ...notification ? { notification } : {}
    });
    return { sent: res.successCount, failed: res.failureCount };
  } catch (err) {
    console.warn("[firebase] FCM dispatch failed:", err instanceof Error ? err.message : err);
    return { sent: 0, failed: cleanTokens.length };
  }
}

// ../backend/src/utils/crypto.ts
import crypto2 from "node:crypto";
function newUuid() {
  return crypto2.randomUUID();
}
function newReimbursementId(timeZone = "Asia/Kolkata") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(/* @__PURE__ */ new Date());
  const d = parts.replace(/-/g, "");
  const rand = crypto2.randomBytes(4).toString("hex").toUpperCase();
  return `RNP-${d}-${rand}`;
}
function normalizeAppName(val) {
  const s = String(val ?? "").trim();
  const lower = s.toLowerCase();
  if (!s || lower === "null" || lower === "undefined" || lower === "[object object]" || /^[\.\-_\s]+$/.test(s)) {
    return "SnapNPay";
  }
  return s;
}
function sanitizeHexColor(val, fallback = "#fdbf08") {
  const s = String(val ?? "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : fallback;
}
function signJwt(payload, secret, ttlSeconds = 86400) {
  const now = Math.floor(Date.now() / 1e3);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const bodyB64 = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto2.createHmac("sha256", secret).update(`${headerB64}.${bodyB64}`).digest("base64url");
  return `${headerB64}.${bodyB64}.${sig}`;
}
function verifyJwt(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sig] = parts;
  const expected = crypto2.createHmac("sha256", secret).update(`${headerB64}.${bodyB64}`).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto2.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf8"));
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1e3)) return null;
    return decoded;
  } catch {
    return null;
  }
}
function hmacSignature(body, secret) {
  return crypto2.createHmac("sha256", secret).update(body).digest("hex");
}

// ../backend/src/middleware/auth.ts
var AuthError = class extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
async function authenticateRequest(authHeader, env, repo, firebaseVerifier) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AuthError(401, "SNP-AUTH-001", "Missing or invalid Authorization header.");
  }
  const token = authHeader.slice(7).trim();
  let email = "";
  const jwtClaims = verifyJwt(token, env.jwtSecret);
  if (jwtClaims) {
    email = String(jwtClaims.email || "").trim().toLowerCase();
  } else {
    let tokenAlg = "";
    try {
      const firstSeg = token.split(".")[0] || "";
      if (firstSeg) {
        const hdr = JSON.parse(Buffer.from(firstSeg, "base64url").toString("utf8"));
        tokenAlg = String(hdr.alg || "").toUpperCase();
      }
    } catch {
      tokenAlg = "";
    }
    if (tokenAlg === "HS256") {
      throw new AuthError(401, "SNP-AUTH-002", "Session expired or invalid. Refreshing your sign-in\u2026");
    }
    try {
      const fbClaims = firebaseVerifier ? await firebaseVerifier(token) : await verifyFirebaseIdToken(token, env);
      email = String(fbClaims.email || "").trim().toLowerCase();
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError(401, "SNP-AUTH-002", "Session expired or invalid token.");
    }
  }
  if (!email) {
    throw new AuthError(401, "SNP-AUTH-002", "Token did not contain a valid email.");
  }
  const domain = email.split("@")[1] || "";
  if (env.allowedDomains.length && !env.allowedDomains.includes(domain)) {
    throw new AuthError(403, "SNP-AUTH-003", "Only official work email accounts are allowed.");
  }
  const user = await repo.findUserByEmail(email);
  if (!user || !user.active) {
    throw new AuthError(403, "SNP-AUTH-004", "User account is missing or inactive.");
  }
  return user;
}
function requireRole(user, allowed) {
  if (!allowed.includes(user.role)) {
    throw new AuthError(403, "SNP-AUTH-005", "Insufficient permissions for this operation.");
  }
}
function isPrivilegedRole(role) {
  return role === "ADMIN" || role === "FINANCE";
}

// ../backend/src/middleware/rateLimit.ts
var RateLimiter = class {
  hits = /* @__PURE__ */ new Map();
  maxRequests;
  windowMs;
  checks = 0;
  constructor(maxRequests = 120, windowMs = 6e4) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }
  pruneExpired(now) {
    for (const [k, list] of this.hits.entries()) {
      const fresh = list.filter((ts) => now - ts < this.windowMs);
      if (fresh.length === 0) this.hits.delete(k);
      else this.hits.set(k, fresh);
    }
  }
  allow(key) {
    const now = Date.now();
    this.checks++;
    if (this.checks % 250 === 0 || this.hits.size > 5e3) {
      this.pruneExpired(now);
    }
    const recent = (this.hits.get(key) || []).filter((ts) => now - ts < this.windowMs);
    if (recent.length >= this.maxRequests) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
};

// ../backend/src/repositories/appsScriptBridgeRepository.ts
import crypto3 from "node:crypto";

// ../backend/src/schemas/apiSchemas.ts
import { z } from "zod";
var emailSchema = z.string().trim().toLowerCase().email("A valid email address is required.");
var expenseCreateSchema = z.object({
  clientRequestId: z.string().trim().min(1, "clientRequestId is required."),
  expenseDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "expenseDate must be YYYY-MM-DD."),
  enteredAmount: z.coerce.number().finite("enteredAmount must be a finite number.").positive("enteredAmount must be greater than 0.").max(1e5, "enteredAmount cannot exceed 100,000."),
  expenseType: z.string().trim().min(1, "expenseType is required."),
  location: z.string().trim().min(1, "location is required."),
  cciName: z.string().trim().optional().default(""),
  modeOfTransport: z.string().trim().optional().default(""),
  projectAdmin: z.string().trim().optional().default(""),
  expenseDetails: z.string().trim().min(3, "expenseDetails must be at least 3 characters."),
  comments: z.string().trim().optional().default("")
});
var documentUploadSchema = z.object({
  filename: z.string().trim().min(1).default("receipt.bin"),
  mimeType: z.string().trim().min(1),
  base64Content: z.string().min(1),
  recordId: z.string().trim().optional().default("UNLINKED"),
  kind: z.enum(["BILL", "GPAY", "REPORT"]).optional().default("BILL")
});
var brandingPatchSchema = z.object({
  appName: z.string().trim().optional(),
  organizationName: z.string().trim().optional(),
  shortName: z.string().trim().optional(),
  tagline: z.string().trim().optional(),
  supportEmail: z.string().trim().optional(),
  logoUrl: z.string().trim().optional(),
  primaryColor: z.string().trim().optional(),
  secondaryColor: z.string().trim().optional()
});

// ../backend/src/services/validationService.ts
var ValidationError = class extends Error {
  code = "SNP-VALID-001";
  status = 400;
  details;
  constructor(message, details = []) {
    super(message);
    this.details = details;
  }
};
function validateEmail(email) {
  const res = emailSchema.safeParse(email);
  if (!res.success) {
    throw new ValidationError(res.error.issues[0]?.message || "A valid email address is required.");
  }
  return res.data;
}
function validateExpensePayload(input, activeLists, branding) {
  const parsed = expenseCreateSchema.safeParse(input);
  const errors = parsed.success ? [] : parsed.error.issues.map((i) => i.message);
  if (parsed.success) {
    const maxAmt = branding?.maxAmountInr || 1e5;
    if (parsed.data.enteredAmount > maxAmt) {
      errors.push(`enteredAmount cannot exceed ${maxAmt}.`);
    }
    if (branding && !branding.allowFutureDates) {
      const todayIst = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(/* @__PURE__ */ new Date());
      if (parsed.data.expenseDate > todayIst) {
        errors.push("Expense date cannot be in the future.");
      }
    }
    if (activeLists.has("type of expense") && !activeLists.get("type of expense").has(parsed.data.expenseType.toLowerCase())) {
      errors.push(`Unsupported Type of Expense "${parsed.data.expenseType}".`);
    }
    if (activeLists.has("location") && !activeLists.get("location").has(parsed.data.location.toLowerCase())) {
      errors.push(`Unsupported Location "${parsed.data.location}".`);
    }
    if (branding?.requireCciForTravel && /intercity|intracity|travel/i.test(parsed.data.expenseType) && !parsed.data.cciName) {
      errors.push("CCI Name is required for travel expenses.");
    }
    if (branding?.requireProjectAdmin && !parsed.data.projectAdmin) {
      errors.push("Project / Admin is required.");
    }
  }
  if (errors.length || !parsed.success) {
    throw new ValidationError(errors.join(" "), errors);
  }
  return parsed.data;
}
function sanitizeUploadFilename(filename) {
  const base = String(filename || "").replace(/\\/g, "/").split("/").pop() || "";
  const cleaned = base.replace(/\.\.+/g, ".").replace(/[\x00-\x1f<>:"|?*]/g, "_").trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new ValidationError("Invalid upload filename.");
  }
  const lower = cleaned.toLowerCase();
  if (/\.(html?|xhtml|svg|xml|js|mjs|cjs|exe|bat|cmd|ps1|sh|php|py|dll|apk|jar|vbs|scr)$/i.test(lower)) {
    throw new ValidationError("Executable, archive/script, or HTML/SVG file types are not permitted.");
  }
  return cleaned;
}
function validateUploadedFile(filename, mimeType, base64Content, branding) {
  const safeFilename = sanitizeUploadFilename(filename);
  const cleanMime = String(mimeType || "").trim().toLowerCase();
  const supported = /* @__PURE__ */ new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "application/pdf",
    ...branding.allowedMimeTypes.map((m) => m.toLowerCase()),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ]);
  if (!supported.has(cleanMime)) {
    throw new ValidationError(`Unsupported file type "${mimeType}".`);
  }
  const cleanB64 = String(base64Content || "").replace(/^data:[^;]+;base64,/, "");
  const buffer = Buffer.from(cleanB64, "base64");
  if (!buffer.length) {
    throw new ValidationError(`Empty file "${safeFilename}".`);
  }
  const maxBytes = branding.maxFileMb * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw new ValidationError(`File "${safeFilename}" exceeds ${branding.maxFileMb} MB limit.`);
  }
  const headHex = buffer.subarray(0, 12).toString("hex").toLowerCase();
  const headAscii = buffer.subarray(0, 5).toString("ascii");
  if (cleanMime === "application/pdf" && headAscii !== "%PDF-") {
    throw new ValidationError("File content does not match PDF signature.");
  }
  if (cleanMime === "image/png" && !headHex.startsWith("89504e47")) {
    throw new ValidationError("File content does not match PNG signature.");
  }
  if (cleanMime === "image/jpeg" && !headHex.startsWith("ffd8ff")) {
    throw new ValidationError("File content does not match JPEG signature.");
  }
  if (cleanMime === "image/webp" && (buffer.subarray(0, 4).toString("ascii") !== "RIFF" || buffer.subarray(8, 12).toString("ascii") !== "WEBP")) {
    throw new ValidationError("File content does not match WEBP signature.");
  }
  if ((cleanMime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || cleanMime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") && !headHex.startsWith("504b0304")) {
    throw new ValidationError("File content does not match Office OpenXML signature.");
  }
  return { buffer, mimeType: cleanMime, fileSize: buffer.length, safeFilename };
}

// ../backend/src/repositories/memoryRepository.ts
var NOW = () => (/* @__PURE__ */ new Date()).toISOString();
var MemoryRepository = class {
  driverName = "memory";
  users = [];
  records = [];
  documents = [];
  lists = [];
  notifications = [];
  audits = [];
  nextSheetRowByTab = /* @__PURE__ */ new Map();
  branding;
  constructor() {
    const t = NOW();
    this.branding = {
      appName: "SnapNPay",
      organizationName: "Guardians of Dreams",
      shortName: "GoD",
      tagline: "Internal Expense & Reimbursement Portal",
      supportEmail: "support@godreams.org",
      websiteUrl: "https://godreams.org/",
      logoUrl: "",
      primaryColor: "#fdbf08",
      secondaryColor: "#314d7c",
      currency: "INR",
      currencySymbol: "\u20B9",
      maxFileMb: 8,
      maxFilesPerSubmission: 5,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
      gpayPolicy: "OPTIONAL",
      ocrMode: "MANUAL",
      environment: "DEV",
      configVersion: "1",
      updatedAt: t,
      allowFutureDates: false,
      maxAmountInr: 1e5,
      requireCciForTravel: false,
      requireProjectAdmin: false
    };
    this.users = [
      {
        userId: "usr-dev-vishwajeet",
        email: "vishwajeetsrk@gmail.com",
        name: "Vishwajeet",
        role: "ADMIN",
        active: true,
        sheetName: "Vishwajeet",
        driveFolderId: "DRV_VISHWAJEET",
        defaultProject: "CAP",
        createdAt: t,
        updatedAt: t
      },
      {
        userId: "usr-dev-liya",
        email: "liya@godreams.org",
        name: "Liya",
        role: "ADMIN",
        active: true,
        sheetName: "Liya",
        driveFolderId: "DRV_LIYA",
        defaultProject: "CAP",
        createdAt: t,
        updatedAt: t
      },
      {
        userId: "usr-dev-gloria",
        email: "globe1012@gmail.com",
        name: "Gloria",
        role: "EMPLOYEE",
        active: true,
        sheetName: "Gloria",
        driveFolderId: "DRV_GLORIA",
        defaultProject: "CAP",
        createdAt: t,
        updatedAt: t
      },
      {
        userId: "usr-admin-1",
        email: "admin@example.org",
        name: "Portal Admin",
        role: "ADMIN",
        active: true,
        sheetName: "Portal Admin",
        driveFolderId: "DRV_ROOT_ADMIN",
        defaultProject: "CAP",
        createdAt: t,
        updatedAt: t
      },
      {
        userId: "usr-emp-1",
        email: "alice@example.org",
        name: "Alice",
        role: "EMPLOYEE",
        active: true,
        sheetName: "Alice",
        driveFolderId: "DRV_ALICE",
        defaultProject: "CAP",
        createdAt: t,
        updatedAt: t
      },
      {
        userId: "usr-emp-2",
        email: "bob@example.org",
        name: "Bob",
        role: "EMPLOYEE",
        active: true,
        sheetName: "Bob",
        driveFolderId: "DRV_BOB",
        defaultProject: "General",
        createdAt: t,
        updatedAt: t
      }
    ];
    const seed = [
      ["Type of expense", "Intracity"],
      ["Type of expense", "Food"],
      ["Type of expense", "Stationery"],
      ["Location", "BLR"],
      ["Location", "MUM"],
      ["CCI Name", "Hope Home"],
      ["Mode of transport", "Auto"],
      ["Mode of transport", "Metro"],
      ["Project/Admin", "CAP"],
      ["Project/Admin", "General"]
    ];
    this.lists = seed.map(([field, value], i) => ({
      id: `LST-${i + 1}`,
      field,
      value,
      displayLabel: value,
      active: true,
      sortOrder: i + 1,
      source: "ADMIN",
      isSystemOption: false,
      notes: "",
      usageCount: 0,
      createdAt: t,
      updatedAt: t
    }));
  }
  async findUserByEmail(email) {
    const clean = email.trim().toLowerCase();
    return this.users.find((u) => u.email.toLowerCase() === clean) || null;
  }
  async findUserById(userId) {
    return this.users.find((u) => u.userId === userId) || null;
  }
  async listUsers() {
    return [...this.users];
  }
  async upsertUser(user, _actorEmail) {
    const idx = this.users.findIndex((u) => u.email.toLowerCase() === user.email.toLowerCase() || u.userId === user.userId);
    if (idx >= 0) {
      this.users[idx] = { ...this.users[idx], ...user, updatedAt: NOW() };
      return this.users[idx];
    }
    const created = { ...user, createdAt: NOW(), updatedAt: NOW() };
    this.users.push(created);
    return created;
  }
  async deleteUser(userIdOrEmail) {
    const clean = userIdOrEmail.trim().toLowerCase();
    const idx = this.users.findIndex(
      (u) => u.userId.toLowerCase() === clean || u.email.toLowerCase() === clean
    );
    if (idx >= 0) {
      this.users.splice(idx, 1);
      return true;
    }
    return false;
  }
  async findRecordById(reimbursementId, _actorEmail) {
    return this.records.find((r) => r.reimbursementId === reimbursementId) || null;
  }
  async findRecordByClientRequestId(clientRequestId, _actorEmail) {
    if (!clientRequestId) return null;
    return this.records.find((r) => r.clientRequestId === clientRequestId) || null;
  }
  async listRecords(filter, _actorEmail) {
    const q = (filter.query || "").trim().toLowerCase();
    const matched = this.records.filter((r) => {
      if (filter.userId && r.userId !== filter.userId) return false;
      if (filter.status && r.status !== filter.status) return false;
      if (filter.category && r.expenseType !== filter.category) return false;
      if (filter.dateFrom && r.expenseDate < filter.dateFrom) return false;
      if (filter.dateTo && r.expenseDate > filter.dateTo) return false;
      if (q) {
        const hay = [r.reimbursementId, r.expenseType, r.location, r.expenseDetails, r.name, r.email].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const pageRaw = Number(filter.page);
    const sizeRaw = Number(filter.pageSize);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const pageSize = Number.isFinite(sizeRaw) && sizeRaw >= 1 ? Math.min(500, Math.floor(sizeRaw)) : 20;
    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;
    const items = matched.slice(start, start + pageSize);
    return { items, total, page, pageSize, totalPages };
  }
  async createRecord(record) {
    const created = { ...record, createdAt: NOW(), updatedAt: NOW() };
    this.records.unshift(created);
    this.lists.forEach((opt) => {
      if (opt.field.toLowerCase() === "type of expense" && opt.value.toLowerCase() === (record.expenseType || "").toLowerCase() || opt.field.toLowerCase() === "location" && opt.value.toLowerCase() === (record.location || "").toLowerCase() || opt.field.toLowerCase() === "cci name" && opt.value.toLowerCase() === (record.cciName || "").toLowerCase() || opt.field.toLowerCase() === "mode of transport" && opt.value.toLowerCase() === (record.modeOfTransport || "").toLowerCase() || opt.field.toLowerCase() === "project/admin" && opt.value.toLowerCase() === (record.projectAdmin || "").toLowerCase()) {
        opt.usageCount = (opt.usageCount || 0) + 1;
      }
    });
    return created;
  }
  async updateRecord(reimbursementId, patch) {
    const idx = this.records.findIndex((r) => r.reimbursementId === reimbursementId);
    if (idx < 0) return null;
    this.records[idx] = { ...this.records[idx], ...patch, updatedAt: NOW() };
    return this.records[idx];
  }
  async deleteRecord(reimbursementId) {
    const idx = this.records.findIndex((r) => r.reimbursementId === reimbursementId);
    if (idx < 0) return false;
    this.records.splice(idx, 1);
    return true;
  }
  async storeDocument(file) {
    const fileId = `DRV_FILE_${newUuid().slice(0, 8)}`;
    const now = NOW();
    const doc = {
      documentId: `DOC-${newUuid().slice(0, 8)}`,
      userId: file.userId,
      recordId: file.recordId,
      kind: file.kind,
      originalFilename: file.originalFilename,
      folderId: file.folderId || "ROOT",
      mimeType: file.mimeType,
      fileSize: file.fileSize,
      driveFileId: fileId,
      driveUrl: `https://drive.google.com/open?id=${fileId}`,
      status: "UPLOADED",
      createdAt: now,
      uploadedAt: now
    };
    this.documents.unshift(doc);
    return doc;
  }
  async listDocuments(filter) {
    return this.documents.filter((d) => {
      if (filter.userId && d.userId !== filter.userId) return false;
      if (filter.recordId && d.recordId !== filter.recordId) return false;
      return true;
    });
  }
  async findDocumentById(documentId) {
    return this.documents.find((d) => d.documentId === documentId) || null;
  }
  async deleteDocument(documentId) {
    const idx = this.documents.findIndex((d) => d.documentId === documentId);
    if (idx < 0) return false;
    this.documents.splice(idx, 1);
    return true;
  }
  async listDropdowns(includeInactive = false) {
    if (includeInactive) return [...this.lists];
    return this.lists.filter((x) => x.active);
  }
  bumpVersion() {
    const cur = parseInt(this.branding.configVersion || "1", 10) || 1;
    this.branding.configVersion = String(cur + 1);
    this.branding.updatedAt = NOW();
  }
  async upsertDropdown(opt) {
    const idx = this.lists.findIndex((x) => x.id === opt.id || x.field.toLowerCase() === opt.field.toLowerCase() && x.value.toLowerCase() === opt.value.toLowerCase());
    if (idx >= 0) {
      this.lists[idx] = { ...this.lists[idx], ...opt, updatedAt: NOW() };
      this.bumpVersion();
      return this.lists[idx];
    }
    const created = { ...opt, createdAt: NOW(), updatedAt: NOW() };
    this.lists.push(created);
    this.bumpVersion();
    return created;
  }
  async editDropdown(id, patch) {
    const idx = this.lists.findIndex((x) => x.id === id);
    if (idx < 0) return null;
    this.lists[idx] = { ...this.lists[idx], ...patch, updatedAt: NOW() };
    this.bumpVersion();
    return this.lists[idx];
  }
  async reorderDropdown(id, direction) {
    const idx = this.lists.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    const target = direction === "UP" ? idx - 1 : idx + 1;
    if (target < 0 || target >= this.lists.length) return false;
    const tmp = this.lists[idx];
    this.lists[idx] = this.lists[target];
    this.lists[target] = tmp;
    this.lists.forEach((item, i) => {
      item.sortOrder = i + 1;
    });
    this.bumpVersion();
    return true;
  }
  async deleteDropdown(id) {
    const idx = this.lists.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    this.lists.splice(idx, 1);
    this.bumpVersion();
    return true;
  }
  async getBranding() {
    return { ...this.branding };
  }
  async updateBranding(patch) {
    this.branding = { ...this.branding, ...patch };
    this.bumpVersion();
    return { ...this.branding };
  }
  async listNotifications(userId) {
    return this.notifications.filter((n) => n.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async createNotification(note) {
    const created = { ...note, createdAt: NOW() };
    this.notifications.unshift(created);
    return created;
  }
  async markNotificationRead(notificationId, userId) {
    const idx = this.notifications.findIndex((n) => n.notificationId === notificationId && n.userId === userId);
    if (idx < 0) return false;
    this.notifications[idx].read = true;
    return true;
  }
  async appendAudit(entry) {
    this.audits.unshift({ ...entry, timestamp: NOW() });
  }
  async listAudits(page = 1, pageSize = 20, query) {
    const q = (query || "").trim().toLowerCase();
    const filtered = this.audits.filter((a) => {
      if (!q) return true;
      return [a.action, a.actorEmail, a.entity, a.entityId, a.metadata].join(" ").toLowerCase().includes(q);
    });
    const p = Number.isFinite(Number(page)) && Number(page) >= 1 ? Math.floor(Number(page)) : 1;
    const sz = Number.isFinite(Number(pageSize)) && Number(pageSize) >= 1 ? Math.min(100, Math.floor(Number(pageSize))) : 20;
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / sz));
    const start = (p - 1) * sz;
    const items = filtered.slice(start, start + sz);
    return { items, total, page: p, pageSize: sz, totalPages };
  }
};

// ../backend/src/repositories/appsScriptBridgeRepository.ts
var USER_CACHE_TTL_MS = 6e4;
var DROPDOWN_CACHE_TTL_MS = 3e5;
var BRANDING_CACHE_TTL_MS = 12e4;
var RECORDS_CACHE_TTL_MS = 2e4;
var AUDITS_CACHE_TTL_MS = 15e3;
var BRIDGE_ROLES = {
  ADMIN: "ADMIN",
  SUPER_ADMIN: "ADMIN",
  FINANCE: "FINANCE",
  MANAGER: "MANAGER",
  EMPLOYEE: "EMPLOYEE",
  VIEWER: "VIEWER"
};
var BridgeError = class extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
var AppsScriptBridgeRepository = class extends MemoryRepository {
  driverName = "apps_script";
  bridgeUrl;
  sharedSecret;
  serviceActorEmail;
  userCache = /* @__PURE__ */ new Map();
  usersCache = null;
  dropdownCache = /* @__PURE__ */ new Map();
  brandingCache = null;
  recordsCache = /* @__PURE__ */ new Map();
  auditsCache = /* @__PURE__ */ new Map();
  constructor(bridgeUrl, sharedSecret, serviceActorEmail = "") {
    super();
    this.bridgeUrl = bridgeUrl;
    this.sharedSecret = sharedSecret;
    this.serviceActorEmail = serviceActorEmail.trim().toLowerCase();
  }
  mapBridgeException(code, message) {
    const cleanCode = String(code || "").trim();
    if (/SNP-AUTH-00[12]|SNP-BRIDGE-AUTH/i.test(cleanCode) || /SNP-AUTH-00[12]|SNP-BRIDGE-AUTH/i.test(message)) {
      return new AuthError(401, cleanCode || "SNP-AUTH-001", message);
    }
    if (/SNP-AUTH-00[3456]|SNP-MAINT/i.test(cleanCode) || /SNP-AUTH-00[3456]|Administrator/i.test(message)) {
      return new AuthError(403, cleanCode || "SNP-AUTH-005", message);
    }
    if (/SNP-VALID|Validation|required|Unsupported|must be/i.test(cleanCode) || /is required|exceed|Unsupported/i.test(message)) {
      return new ValidationError(message);
    }
    return new BridgeError(502, cleanCode || "SNP-BRIDGE-ERR", message);
  }
  async callBridge(action, payload, actorEmail = "") {
    if (!this.bridgeUrl) {
      throw new BridgeError(503, "SNP-BRIDGE-CONFIG", "APPS_SCRIPT_BRIDGE_URL is not configured.");
    }
    const ts = Date.now();
    const nonce = crypto3.randomUUID();
    const cleanActor = actorEmail.trim().toLowerCase();
    const payloadString = JSON.stringify(payload || {});
    const canonical = `${ts}:${nonce}:${action}:${payloadString}:${cleanActor}`;
    const sig = hmacSignature(canonical, this.sharedSecret);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35e3);
    try {
      const res = await fetch(this.bridgeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload, payloadString, actorEmail: cleanActor, ts, nonce, sig }),
        signal: controller.signal
      });
      if (!res.ok) {
        throw new BridgeError(502, "SNP-BRIDGE-HTTP", `Apps Script bridge HTTP ${res.status}`);
      }
      const json = await res.json();
      if (!json.ok) {
        throw this.mapBridgeException(json.errorCode, json.error || "Apps Script bridge returned error.");
      }
      return json.data;
    } catch (err) {
      if (err instanceof BridgeError || err instanceof AuthError || err instanceof ValidationError) {
        throw err;
      }
      throw new BridgeError(503, "SNP-BRIDGE-NET", err instanceof Error ? err.message : "Apps Script bridge unreachable.");
    } finally {
      clearTimeout(timer);
    }
  }
  mapBridgeUser(raw) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const email = String(raw.email || "").trim().toLowerCase();
    const roleRaw = String(raw.role || "EMPLOYEE").trim().toUpperCase();
    const activeRaw = raw.active;
    const active = activeRaw === true || String(activeRaw).trim().toUpperCase() === "TRUE";
    return {
      userId: String(raw.userId || "").trim() || email,
      email,
      name: String(raw.name || "").trim() || email.split("@")[0],
      role: BRIDGE_ROLES[roleRaw] || "EMPLOYEE",
      active,
      sheetName: String(raw.sheetName || "").trim(),
      driveFolderId: String(raw.driveFolderId || "").trim(),
      defaultProject: String(raw.defaultProject || "").trim(),
      sheetUrl: String(raw.sheetUrl || "").trim() || void 0,
      driveFolderUrl: String(raw.driveFolderUrl || "").trim() || void 0,
      avatarUrl: String(raw.avatarUrl || "").trim() || void 0,
      createdAt: String(raw.createdAt || now),
      updatedAt: String(raw.updatedAt || now)
    };
  }
  mapBridgeRecord(raw) {
    const email = String(raw.email || "").trim().toLowerCase();
    const rawTarget = raw.targetRow;
    const parsedTarget = rawTarget !== void 0 && rawTarget !== null && rawTarget !== "" ? Number(rawTarget) : null;
    const rawDate = String(raw.expenseDate || "").trim();
    const expenseDate = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : rawDate;
    return {
      reimbursementId: String(raw.reimbursementId || ""),
      clientRequestId: String(raw.clientRequestId || ""),
      userId: String(raw.userId || email).trim().toLowerCase(),
      email,
      name: String(raw.name || ""),
      sheetName: String(raw.sheetName || ""),
      targetRow: Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : null,
      sheetUrl: String(raw.sheetUrl || "") || void 0,
      driveFolderUrl: String(raw.driveFolderUrl || "") || void 0,
      duplicateRowConflict: Boolean(raw.duplicateRowConflict),
      duplicateIds: Array.isArray(raw.duplicateIds) ? raw.duplicateIds.map(String) : void 0,
      expenseDate,
      expenseType: String(raw.expenseType || ""),
      location: String(raw.location || ""),
      cciName: String(raw.cciName || ""),
      modeOfTransport: String(raw.modeOfTransport || ""),
      expenseDetails: String(raw.expenseDetails || ""),
      projectAdmin: String(raw.projectAdmin || ""),
      enteredAmount: Number(raw.enteredAmount || 0),
      ocrAmount: raw.ocrAmount !== null && raw.ocrAmount !== void 0 && raw.ocrAmount !== "" ? Number(raw.ocrAmount) : null,
      difference: raw.difference !== null && raw.difference !== void 0 && raw.difference !== "" ? Number(raw.difference) : null,
      amountCheck: String(raw.amountCheck || "PENDING").toUpperCase(),
      comments: String(raw.comments || ""),
      status: String(raw.status || "PROCESSING").toUpperCase(),
      driveFileId: String(raw.driveFileId || ""),
      driveUrl: String(raw.driveUrl || ""),
      gpayFileId: String(raw.gpayFileId || ""),
      gpayUrl: String(raw.gpayUrl || ""),
      commentFileId: String(raw.commentFileId || "") || void 0,
      commentUrl: String(raw.commentUrl || "") || void 0,
      errorCode: String(raw.errorCode || ""),
      errorMessage: String(raw.errorMessage || ""),
      retryCount: Number(raw.retryCount || 0),
      emailNotificationStatus: raw.emailNotificationStatus ? String(raw.emailNotificationStatus).toUpperCase() : void 0,
      emailNotificationDetail: raw.emailNotificationDetail ? String(raw.emailNotificationDetail) : void 0,
      createdAt: String(raw.createdAt || ""),
      updatedAt: String(raw.updatedAt || "")
    };
  }
  mapBridgeDropdown(raw) {
    const srcRaw = String(raw.source || raw.sourceDetail || "ADMIN").toUpperCase();
    const source = srcRaw === "WORKBOOK" || srcRaw === "IMPORT" || srcRaw === "SYSTEM" ? srcRaw : "ADMIN";
    return {
      id: String(raw.id || (raw.rowNumber ? `ROW-${raw.rowNumber}` : "")),
      field: String(raw.field || ""),
      value: String(raw.value || ""),
      displayLabel: String(raw.displayLabel || raw.value || ""),
      active: raw.active === true || String(raw.active).toUpperCase() === "TRUE",
      sortOrder: Number(raw.sortOrder || 0),
      source,
      isSystemOption: Boolean(raw.isSystemOption),
      notes: String(raw.notes || ""),
      usageCount: Number(raw.usageCount || 0),
      createdAt: String(raw.createdAt || ""),
      updatedAt: String(raw.updatedAt || "")
    };
  }
  mapPublicConfigToBranding(cfg) {
    const org = cfg.organization || {};
    const ed = cfg.emailDesign || {};
    const ocrRaw = String(cfg.ocrMode || "MANUAL").toUpperCase();
    const envRaw = String(cfg.environment || "PRODUCTION").toUpperCase();
    const gpayRaw = String(cfg.gpayPolicy || "OPTIONAL").toUpperCase();
    const layoutRaw = String(ed.layoutStyle || "MODERN_CARD").toUpperCase();
    const layoutStyle = layoutRaw === "BANNER_HEADER" || layoutRaw === "COMPACT_EXEC" ? layoutRaw : "MODERN_CARD";
    return {
      appName: normalizeAppName(cfg.appName),
      organizationName: String(org.name || "Guardians of Dreams"),
      shortName: String(org.shortName || "GoD"),
      tagline: String(org.tagline || "Internal Expense & Reimbursement Portal"),
      supportEmail: String(org.supportEmail || ""),
      websiteUrl: String(org.websiteUrl || "https://godreams.org/"),
      logoUrl: String(org.logo || ""),
      primaryColor: sanitizeHexColor(org.brandPrimaryColor, "#fdbf08"),
      secondaryColor: sanitizeHexColor(org.brandPrimaryDark, "#314d7c"),
      currency: String(org.currency || "INR"),
      currencySymbol: String(org.currencySymbol || "\u20B9"),
      maxFileMb: Number(cfg.maxFileMb || 8),
      maxFilesPerSubmission: Number(cfg.maxFilesPerSubmission || 5),
      allowedMimeTypes: Array.isArray(cfg.allowedMimeTypes) ? cfg.allowedMimeTypes.map(String) : ["image/jpeg", "image/png", "image/webp", "application/pdf"],
      gpayPolicy: gpayRaw === "REQUIRED_ON_MISMATCH" || gpayRaw === "ALWAYS_REQUIRED" ? gpayRaw : "OPTIONAL",
      ocrMode: ocrRaw === "GEMINI_FREE" || ocrRaw === "OCR_SPACE_FREE" || ocrRaw === "WEBHOOK" || ocrRaw === "OFF" ? ocrRaw : "MANUAL",
      environment: envRaw === "DEV" || envRaw === "STAGING" ? envRaw : "PRODUCTION",
      configVersion: String(cfg.configVersion || "1"),
      allowFutureDates: Boolean(cfg.allowFutureDates),
      maxAmountInr: Number(cfg.maxAmountInr || 1e5),
      requireCciForTravel: Boolean(cfg.requireCciForTravel),
      requireProjectAdmin: Boolean(cfg.requireProjectAdmin),
      spreadsheetUrl: String(cfg.spreadsheetUrl || "") || void 0,
      rootDriveFolderUrl: String(cfg.rootDriveFolderUrl || "") || void 0,
      workspaceSpreadsheetId: String(cfg.workspaceSpreadsheetId || "").trim() || void 0,
      workspaceSpreadsheetName: String(cfg.workspaceSpreadsheetName || "").trim() || void 0,
      workspaceDriveFolderId: String(cfg.workspaceDriveFolderId || "").trim() || void 0,
      workspaceDriveFolderName: String(cfg.workspaceDriveFolderName || "").trim() || void 0,
      emailDesign: {
        layoutStyle,
        headerColor: sanitizeHexColor(ed.headerColor, "#151e2d"),
        buttonColor: sanitizeHexColor(ed.buttonColor, "#fdbf08"),
        accentColor: sanitizeHexColor(ed.accentColor, "#5a7ca5"),
        canvasColor: sanitizeHexColor(ed.canvasColor, "#f4f7fa"),
        footerNote: String(
          ed.footerNote || "Retrying failed uploads or sheet syncs from SnapNPay never creates duplicate rows or duplicate Reimbursement IDs."
        ),
        logoUrl: String(ed.logoUrl || ""),
        showLogo: ed.showLogo === void 0 ? true : Boolean(ed.showLogo),
        showQuickLinks: ed.showQuickLinks === void 0 ? true : Boolean(ed.showQuickLinks),
        adminNotificationEmails: String(ed.adminNotificationEmails || ""),
        financeNotificationEmails: String(ed.financeNotificationEmails || ""),
        failureNotificationEmails: String(ed.failureNotificationEmails || ""),
        notifyEmployeeOnSync: ed.notifyEmployeeOnSync === void 0 ? true : Boolean(ed.notifyEmployeeOnSync),
        notifyAdminOnMismatch: ed.notifyAdminOnMismatch === void 0 ? true : Boolean(ed.notifyAdminOnMismatch),
        notifyOnFailure: ed.notifyOnFailure === void 0 ? true : Boolean(ed.notifyOnFailure)
      }
    };
  }
  rememberUser(user) {
    this.userCache.set(user.email, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    if (this.usersCache) {
      const next = this.usersCache.users.filter((u) => u.email !== user.email);
      next.push(user);
      this.usersCache = { users: next, expiresAt: this.usersCache.expiresAt };
    }
  }
  getServiceActor(fallbackEmail) {
    const cleanFallback = String(fallbackEmail || "").trim().toLowerCase();
    if (cleanFallback) return cleanFallback;
    if (this.serviceActorEmail) return this.serviceActorEmail;
    throw new BridgeError(503, "SNP-BRIDGE-ACTOR", "BRIDGE_SERVICE_ACTOR_EMAIL is required.");
  }
  async findUserByEmail(email) {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;
    const raw = await this.lookupBridgeUser(clean);
    const user = raw ? this.mapBridgeUser(raw) : null;
    this.userCache.set(clean, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    if (user) this.rememberUser(user);
    return user;
  }
  async lookupBridgeUser(email) {
    try {
      return await this.callBridge("resolveUser", { email });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/unsupported bridge action/i.test(message)) throw err;
    }
    try {
      const boot = await this.callBridge("bootstrap", {}, email);
      return boot?.user || null;
    } catch (err) {
      if (err instanceof AuthError && /SNP-AUTH-00[34]/.test(err.code)) return null;
      throw err;
    }
  }
  async findUserById(userId) {
    const clean = String(userId || "").trim();
    if (!clean) return null;
    if (clean.includes("@")) return this.findUserByEmail(clean);
    const users = await this.listUsers();
    return users.find((u) => u.userId === clean) || null;
  }
  async listUsers(actorEmail) {
    if (this.usersCache && this.usersCache.expiresAt > Date.now()) return this.usersCache.users;
    const raw = await this.callBridge("listUsers", {}, this.getServiceActor(actorEmail));
    const users = (raw || []).map((u) => this.mapBridgeUser(u)).filter((u) => u.email);
    this.usersCache = { users, expiresAt: Date.now() + USER_CACHE_TTL_MS };
    for (const user of users) {
      this.userCache.set(user.email, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    }
    return users;
  }
  async upsertUser(user, actorEmail) {
    const saved = await this.callBridge(
      "saveUser",
      { user },
      actorEmail || this.getServiceActor()
    );
    this.userCache.delete(user.email.toLowerCase());
    this.usersCache = null;
    const mapped = this.mapBridgeUser({ ...user, ...saved });
    this.rememberUser(mapped);
    return mapped;
  }
  async findRecordById(reimbursementId, actorEmail) {
    try {
      const raw = await this.callBridge(
        "getRecord",
        { reimbursementId },
        actorEmail || this.getServiceActor()
      );
      return raw ? this.mapBridgeRecord(raw) : null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/not found/i.test(message)) return null;
      throw err;
    }
  }
  async findRecordByClientRequestId(clientRequestId, actorEmail) {
    if (!clientRequestId) return null;
    const raw = await this.callBridge(
      "findRecordByClientRequestId",
      { clientRequestId },
      actorEmail || this.getServiceActor()
    );
    return raw ? this.mapBridgeRecord(raw) : null;
  }
  invalidateRecordCaches() {
    this.recordsCache.clear();
    this.auditsCache.clear();
    this.bootstrapCache.clear();
    this.dropdownCache.clear();
  }
  async listRecords(filter, actorEmail) {
    const actor = String(actorEmail || "").trim().toLowerCase() || (filter.userId && filter.userId.includes("@") ? filter.userId.trim().toLowerCase() : this.getServiceActor());
    const cacheKey = `${actor}|${JSON.stringify(filter)}`;
    const cached = this.recordsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
    const res = await this.callBridge(
      "listRecords",
      { filter },
      actor
    );
    const mapped = {
      ...res,
      items: (res.items || []).map((item) => this.mapBridgeRecord(item))
    };
    this.recordsCache.set(cacheKey, { result: mapped, expiresAt: Date.now() + RECORDS_CACHE_TTL_MS });
    return mapped;
  }
  async createRecord(record) {
    const raw = await this.callBridge("createRecord", { record }, record.email);
    this.invalidateRecordCaches();
    return this.mapBridgeRecord({ ...record, ...raw });
  }
  async updateRecord(reimbursementId, patch, actorEmail) {
    const raw = await this.callBridge(
      "updateRecord",
      { reimbursementId, patch },
      actorEmail || this.getServiceActor()
    );
    this.invalidateRecordCaches();
    return raw ? this.mapBridgeRecord(raw) : null;
  }
  async justifyBridgeRecord(actorEmail, reimbursementId, payload) {
    const res = await this.callBridge(
      "justifyRecord",
      { reimbursementId, ...payload },
      actorEmail
    );
    if (!res?.record) throw new BridgeError(502, "SNP-BRIDGE-ERR", "Justify did not return updated record.");
    this.invalidateRecordCaches();
    return this.mapBridgeRecord(res.record);
  }
  async retryBridgeRecord(actorEmail, reimbursementId) {
    const res = await this.callBridge(
      "retryRecord",
      { reimbursementId },
      actorEmail
    );
    if (!res?.record) throw new BridgeError(502, "SNP-BRIDGE-ERR", "Retry did not return updated record.");
    this.invalidateRecordCaches();
    return this.mapBridgeRecord(res.record);
  }
  async runAiCheck(actorEmail, reimbursementId) {
    const res = await this.callBridge("runAiCheck", { reimbursementId }, actorEmail);
    this.invalidateRecordCaches();
    return res;
  }
  async resolveHealthNotes(actorEmail, options) {
    return this.callBridge("resolveNotes", options, actorEmail);
  }
  async getConfigVersion(actorEmail) {
    return this.callBridge(
      "getConfigVersion",
      {},
      this.getServiceActor(actorEmail)
    );
  }
  bootstrapCache = /* @__PURE__ */ new Map();
  async getBootstrapForUser(actorEmail) {
    const cleanActor = String(actorEmail || "").trim().toLowerCase();
    const cached = this.bootstrapCache.get(cleanActor);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data;
    }
    try {
      const boot = await this.callBridge("bootstrap", {}, this.getServiceActor(cleanActor));
      const branding = this.mapPublicConfigToBranding(boot?.config || {});
      this.brandingCache = { branding, expiresAt: Date.now() + BRANDING_CACHE_TTL_MS };
      const lists = (boot?.lists || []).map((x) => this.mapBridgeDropdown(x));
      this.dropdownCache.set(false, { options: lists, expiresAt: Date.now() + DROPDOWN_CACHE_TTL_MS });
      const mappedUser = boot?.user ? this.mapBridgeUser(boot.user) : void 0;
      if (mappedUser) {
        this.userCache.set(mappedUser.email, { user: mappedUser, expiresAt: Date.now() + USER_CACHE_TTL_MS });
        this.rememberUser(mappedUser);
      }
      const data = { user: mappedUser, branding, lists };
      this.bootstrapCache.set(cleanActor, { data, expiresAt: Date.now() + 3e5 });
      return data;
    } catch (err) {
      if (cached) return cached.data;
      throw err;
    }
  }
  async storeDocument(file) {
    const owner = file.userId.includes("@") ? await this.findUserByEmail(file.userId) : await this.findUserById(file.userId);
    const cleanB64 = String(file.base64Content || "").replace(/^data:[^;]+;base64,/i, "");
    const remote = await this.callBridge(
      "storeDocument",
      { file: { ...file, base64Content: cleanB64 } },
      owner?.email || this.getServiceActor()
    );
    if (!remote.driveFileId || !remote.driveUrl || String(remote.driveFileId).startsWith("DRV_")) {
      throw new BridgeError(502, "SNP-DRIVE-VERIFY-001", "Apps Script bridge did not return a verified Drive file ID and URL.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    return {
      documentId: `DOC-${remote.driveFileId}`,
      userId: file.userId,
      recordId: file.recordId,
      kind: file.kind,
      originalFilename: file.originalFilename,
      driveFileId: String(remote.driveFileId),
      driveUrl: String(remote.driveUrl),
      folderId: String(remote.folderId || file.folderId),
      mimeType: file.mimeType,
      fileSize: Number(remote.fileSize || file.fileSize),
      status: "UPLOADED",
      createdAt: now
    };
  }
  async listDropdowns(includeInactive = false, actorEmail) {
    const cached = this.dropdownCache.get(includeInactive);
    if (cached && cached.expiresAt > Date.now()) return cached.options;
    const raw = await this.callBridge(
      "listDropdowns",
      { includeInactive },
      this.getServiceActor(actorEmail)
    );
    const options = (raw || []).map((x) => this.mapBridgeDropdown(x));
    this.dropdownCache.set(includeInactive, { options, expiresAt: Date.now() + DROPDOWN_CACHE_TTL_MS });
    return options;
  }
  async upsertDropdown(opt, actorEmail) {
    const res = await this.callBridge(
      "upsertDropdown",
      { item: opt },
      this.getServiceActor(actorEmail)
    );
    this.dropdownCache.clear();
    this.brandingCache = null;
    return { ...opt, id: String(res.id || opt.id) };
  }
  async editDropdown(id, patch, actorEmail) {
    const all = await this.listDropdowns(true, actorEmail);
    const found = all.find((x) => x.id === id);
    if (!found) return null;
    const rowNumberMatch = found.id.match(/^ROW-(\d+)$/);
    const rowNumber = rowNumberMatch ? Number(rowNumberMatch[1]) : all.indexOf(found) + 2;
    await this.callBridge("editDropdown", { rowNumber, patch }, this.getServiceActor(actorEmail));
    this.dropdownCache.clear();
    this.brandingCache = null;
    return { ...found, ...patch, updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
  }
  async reorderDropdown(id, direction, actorEmail) {
    const all = await this.listDropdowns(true, actorEmail);
    const found = all.find((x) => x.id === id);
    if (!found) return false;
    const rowNumberMatch = found.id.match(/^ROW-(\d+)$/);
    const rowNumber = rowNumberMatch ? Number(rowNumberMatch[1]) : all.indexOf(found) + 2;
    await this.callBridge("reorderDropdown", { rowNumber, direction }, this.getServiceActor(actorEmail));
    this.dropdownCache.clear();
    this.brandingCache = null;
    return true;
  }
  async deleteDropdown(id, actorEmail) {
    const all = await this.listDropdowns(true, actorEmail);
    const found = all.find((x) => x.id === id);
    if (!found) return false;
    const rowNumberMatch = found.id.match(/^ROW-(\d+)$/);
    const rowNumber = rowNumberMatch ? Number(rowNumberMatch[1]) : all.indexOf(found) + 2;
    await this.callBridge("deleteDropdown", { rowNumber }, this.getServiceActor(actorEmail));
    this.dropdownCache.clear();
    this.brandingCache = null;
    return true;
  }
  async getBranding(actorEmail) {
    if (this.brandingCache && this.brandingCache.expiresAt > Date.now()) {
      return this.brandingCache.branding;
    }
    const boot = await this.callBridge(
      "bootstrap",
      {},
      this.getServiceActor(actorEmail)
    );
    const branding = this.mapPublicConfigToBranding(boot?.config || {});
    this.brandingCache = { branding, expiresAt: Date.now() + BRANDING_CACHE_TTL_MS };
    return branding;
  }
  async updateBranding(patch, actorEmail) {
    const cfg = await this.callBridge(
      "updateBranding",
      { patch },
      this.getServiceActor(actorEmail)
    );
    const branding = this.mapPublicConfigToBranding(cfg || {});
    this.brandingCache = { branding, expiresAt: Date.now() + BRANDING_CACHE_TTL_MS };
    return branding;
  }
  async listAudits(page = 1, pageSize = 20, query = "", actorEmail) {
    const actor = this.getServiceActor(actorEmail);
    const key = `${actor}|${page}|${pageSize}|${query}`;
    const cached = this.auditsCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.result;
    const result = await this.callBridge(
      "listAudits",
      { filter: { query }, page, pageSize },
      actor
    );
    this.auditsCache.set(key, { result, expiresAt: Date.now() + AUDITS_CACHE_TTL_MS });
    return result;
  }
  async checkBridgeHealth(actorEmail, full = false) {
    return this.callBridge("healthCheck", { full }, this.getServiceActor(actorEmail));
  }
  async repairSheets(actorEmail, options = {}) {
    const res = await this.callBridge("repairSheets", options, this.getServiceActor(actorEmail));
    this.invalidateRecordCaches();
    return res;
  }
  async listEmailTemplates(actorEmail) {
    return this.callBridge("listEmailTemplates", {}, this.getServiceActor(actorEmail));
  }
  async saveEmailTemplate(actorEmail, template) {
    this.brandingCache = null;
    return this.callBridge("saveEmailTemplate", { template }, this.getServiceActor(actorEmail));
  }
  async sendTestEmail(actorEmail) {
    return this.callBridge("sendTestEmail", {}, this.getServiceActor(actorEmail));
  }
  async pingBridge() {
    return this.callBridge("ping", {}, "");
  }
  async verifyDuplicates(actorEmail) {
    return this.callBridge("verifyDuplicates", {}, actorEmail);
  }
  async fixDuplicates(actorEmail) {
    const res = await this.callBridge("fixDuplicates", {}, actorEmail);
    this.invalidateRecordCaches();
    return res;
  }
  async sendPasswordResetEmail(email, name, resetUrl) {
    return this.callBridge("sendPasswordResetEmail", { email, name, resetUrl }, this.getServiceActor(email));
  }
  async updateUserProfile(actorEmail, patch) {
    const cleanActor = actorEmail.trim().toLowerCase();
    try {
      const raw = await this.callBridge(
        "updateProfile",
        patch,
        cleanActor
      );
      this.userCache.delete(cleanActor);
      this.usersCache = null;
      const mapped = this.mapBridgeUser(raw);
      this.rememberUser(mapped);
      return mapped;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/unsupported bridge action/i.test(message)) {
        const existing = await this.findUserByEmail(cleanActor);
        if (existing) {
          const updated = {
            ...existing,
            ...patch.name ? { name: patch.name } : {},
            ...patch.avatarUrl !== void 0 ? { avatarUrl: patch.avatarUrl } : {},
            updatedAt: (/* @__PURE__ */ new Date()).toISOString()
          };
          this.userCache.set(cleanActor, { user: updated, expiresAt: Date.now() + 6e5 });
          this.rememberUser(updated);
          return updated;
        }
      }
      throw err;
    }
  }
};

// ../backend/src/repositories/googleWorkspaceRepository.ts
var GoogleWorkspaceRepository = class extends MemoryRepository {
  driverName = "google_workspace";
  spreadsheetId;
  rootDriveFolderId;
  constructor(spreadsheetId, rootDriveFolderId) {
    super();
    this.spreadsheetId = spreadsheetId;
    this.rootDriveFolderId = rootDriveFolderId;
  }
};

// ../backend/src/repositories/postgresRepository.ts
var PostgresRepository = class extends MemoryRepository {
  driverName = "postgres";
  connectionString;
  constructor(connectionString) {
    super();
    this.connectionString = connectionString;
  }
};

// ../backend/src/repositories/index.ts
function createRepository(env) {
  if (env.dbDriver === "apps_script") {
    if (!env.appsScriptBridgeUrl && env.environment === "PRODUCTION") {
      throw new Error("APPS_SCRIPT_BRIDGE_URL is required when DB_DRIVER=apps_script.");
    }
    if (env.appsScriptBridgeUrl) {
      return new AppsScriptBridgeRepository(
        env.appsScriptBridgeUrl,
        env.bridgeSharedSecret,
        env.bridgeServiceActorEmail
      );
    }
  }
  if (env.dbDriver === "google_workspace") {
    if (env.environment === "PRODUCTION") {
      throw new Error("DB_DRIVER=google_workspace direct adapter is not yet implemented for PRODUCTION; use DB_DRIVER=apps_script.");
    }
    if (env.googleSpreadsheetId) {
      return new GoogleWorkspaceRepository(env.googleSpreadsheetId, env.googleRootDriveFolderId);
    }
  }
  if (env.dbDriver === "postgres") {
    if (env.environment === "PRODUCTION") {
      throw new Error("DB_DRIVER=postgres SQL adapter is not yet implemented for PRODUCTION; use DB_DRIVER=apps_script.");
    }
    if (env.databaseUrl) {
      return new PostgresRepository(env.databaseUrl);
    }
  }
  return new MemoryRepository();
}

// ../backend/src/services/adminService.ts
function parseBoolInput(val, fallback) {
  if (val === void 0 || val === null || val === "") return fallback;
  if (typeof val === "boolean") return val;
  const s = String(val).trim().toLowerCase();
  if (s === "false" || s === "0" || s === "no") return false;
  if (s === "true" || s === "1" || s === "yes") return true;
  return Boolean(val);
}
function escapeCsvCell(val) {
  let s = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
var AdminService = class {
  repo;
  env;
  constructor(repo, env) {
    this.repo = repo;
    this.env = env;
  }
  async listUsers(actor) {
    requireRole(actor, ["ADMIN", "FINANCE"]);
    return this.repo.listUsers(actor.email);
  }
  async saveUser(actor, payload) {
    requireRole(actor, ["ADMIN"]);
    const email = validateEmail(payload.email);
    const domain = email.split("@")[1] || "";
    if (this.env?.allowedDomains.length && !this.env.allowedDomains.includes(domain)) {
      throw new ValidationError(`Email domain "${domain}" is not in ALLOWED_DOMAINS.`);
    }
    const name = String(payload.name ?? "").trim();
    if (!name) throw new ValidationError("Full name is required.");
    const roleRaw = String(payload.role || "EMPLOYEE").trim().toUpperCase();
    const validRoles = ["ADMIN", "FINANCE", "MANAGER", "EMPLOYEE", "VIEWER"];
    if (!validRoles.includes(roleRaw)) {
      throw new ValidationError(`Invalid role "${roleRaw}".`);
    }
    const active = parseBoolInput(payload.active, true);
    const existing = await this.repo.findUserByEmail(email);
    if (this.env) {
      await syncFirebaseAuthUser(this.env, email, name, active, roleRaw);
    }
    const saved = await this.repo.upsertUser({
      userId: existing?.userId || email,
      email,
      name,
      phone: String(payload.phone ?? existing?.phone ?? ""),
      role: roleRaw,
      active,
      sheetName: String(payload.sheetName ?? existing?.sheetName ?? name).trim(),
      driveFolderId: String(payload.driveFolderId ?? existing?.driveFolderId ?? "").trim(),
      defaultProject: String(payload.defaultProject ?? existing?.defaultProject ?? "").trim(),
      avatarUrl: existing?.avatarUrl,
      expoPushToken: existing?.expoPushToken,
      fcmToken: existing?.fcmToken,
      createdAt: existing?.createdAt || (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: actor.userId,
        actorEmail: actor.email,
        action: existing ? "USER_UPDATED" : "USER_CREATED",
        entity: "USERS",
        entityId: saved.email,
        oldStatus: existing?.role || "",
        newStatus: saved.role,
        metadata: JSON.stringify({ active: saved.active }),
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (ignore) {
    }
    return saved;
  }
  async saveDropdownOption(actor, payload) {
    requireRole(actor, ["ADMIN", "FINANCE"]);
    const field = String(payload.field || "").trim();
    const value = String(payload.value || "").trim();
    if (!field || !value) throw new ValidationError("Field and Value are required.");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const list = await this.repo.listDropdowns(true, actor.email);
    const maxOrder = list.reduce((m, x) => Math.max(m, x.sortOrder), 0);
    const opt = await this.repo.upsertDropdown({
      id: String(payload.id || `LST-${Date.now().toString(36).toUpperCase()}`),
      field,
      value,
      displayLabel: String(payload.displayLabel || value).trim(),
      active: parseBoolInput(payload.active, true),
      sortOrder: payload.sortOrder !== void 0 ? Number(payload.sortOrder) : maxOrder + 1,
      source: "ADMIN",
      isSystemOption: parseBoolInput(payload.isSystemOption, false),
      notes: String(payload.notes || ""),
      usageCount: 0,
      createdAt: now,
      updatedAt: now
    }, actor.email);
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: actor.userId,
        actorEmail: actor.email,
        action: "LIST_ITEM_UPSERTED",
        entity: "LISTS",
        entityId: opt.id,
        oldStatus: "",
        newStatus: opt.active ? "ACTIVE" : "DISABLED",
        metadata: `${opt.field}=${opt.value}`,
        timestamp: now
      });
    } catch (ignore) {
    }
    return opt;
  }
  async editDropdownOption(actor, id, patch) {
    requireRole(actor, ["ADMIN", "FINANCE"]);
    const all = await this.repo.listDropdowns(true, actor.email);
    const cur = all.find((x) => x.id === id);
    if (!cur) throw new ValidationError("Dropdown option not found.");
    const nextVal = patch.value !== void 0 ? String(patch.value).trim() : cur.value;
    if (cur.usageCount > 0 && nextVal !== cur.value && !patch.confirmHistoricalRename) {
      throw new ValidationError(`Option "${cur.value}" is used by ${cur.usageCount} reimbursements. Disabling is safer than renaming.`);
    }
    const updated = await this.repo.editDropdown(id, {
      field: patch.field !== void 0 ? String(patch.field).trim() : cur.field,
      value: nextVal,
      displayLabel: patch.displayLabel !== void 0 ? String(patch.displayLabel).trim() : cur.displayLabel,
      active: patch.active !== void 0 ? parseBoolInput(patch.active, cur.active) : cur.active,
      sortOrder: patch.sortOrder !== void 0 ? Number(patch.sortOrder) : cur.sortOrder,
      notes: patch.notes !== void 0 ? String(patch.notes) : cur.notes
    }, actor.email);
    return updated;
  }
  async deleteDropdownOption(actor, id) {
    requireRole(actor, ["ADMIN"]);
    const all = await this.repo.listDropdowns(true, actor.email);
    const cur = all.find((x) => x.id === id);
    if (!cur) throw new ValidationError("Dropdown option not found.");
    if (cur.usageCount > 0 || cur.isSystemOption) {
      throw new ValidationError("Cannot delete used or system option. Disable it instead.");
    }
    return this.repo.deleteDropdown(id, actor.email);
  }
  async reorderDropdownOption(actor, id, direction) {
    requireRole(actor, ["ADMIN", "FINANCE"]);
    if (direction !== "UP" && direction !== "DOWN") {
      throw new ValidationError("Direction must be UP or DOWN.");
    }
    return this.repo.reorderDropdown(id, direction, actor.email);
  }
  async exportDropdowns(actor, format) {
    requireRole(actor, ["ADMIN", "FINANCE"]);
    const rows = await this.repo.listDropdowns(true, actor.email);
    if (format === "JSON") {
      return { format: "JSON", content: JSON.stringify({ count: rows.length, lists: rows }, null, 2) };
    }
    const header = "ID,Field,Value,DisplayLabel,Active,SortOrder,Source,UsageCount";
    const lines = rows.map(
      (r) => [r.id, r.field, r.value, r.displayLabel, r.active, r.sortOrder, r.source, r.usageCount].map(escapeCsvCell).join(",")
    );
    return { format: "CSV", content: [header, ...lines].join("\n") };
  }
  async listAudits(actor, page = 1, pageSize = 20, query = "") {
    requireRole(actor, ["ADMIN", "FINANCE"]);
    return this.repo.listAudits(page, pageSize, query, actor.email);
  }
  async updateBranding(actor, patch) {
    requireRole(actor, ["ADMIN"]);
    const nextPatch = {};
    if (patch.appName !== void 0) {
      const raw = String(patch.appName).trim();
      if (raw && /^[\.\-_!?,:;\/\\]+$/.test(raw)) {
        throw new ValidationError("App Name cannot be punctuation or placeholder.");
      }
      nextPatch.appName = normalizeAppName(raw);
    }
    if (patch.organizationName !== void 0) nextPatch.organizationName = String(patch.organizationName).trim() || "Guardians of Dreams";
    if (patch.shortName !== void 0) nextPatch.shortName = String(patch.shortName).trim() || "GoD";
    if (patch.tagline !== void 0) nextPatch.tagline = String(patch.tagline).trim() || "Internal Expense & Reimbursement Portal";
    if (patch.supportEmail !== void 0) nextPatch.supportEmail = String(patch.supportEmail).trim();
    if (patch.websiteUrl !== void 0) {
      const site = String(patch.websiteUrl).trim();
      if (site && !/^https?:\/\//i.test(site)) throw new ValidationError("Website URL must start with http:// or https://");
      nextPatch.websiteUrl = site;
    }
    if (patch.logoUrl !== void 0) {
      const logo = String(patch.logoUrl).trim();
      if (logo && !/^https:\/\//i.test(logo) && !/^data:image\//i.test(logo)) {
        throw new ValidationError("Logo URL must be HTTPS or an image data URI.");
      }
      nextPatch.logoUrl = logo;
    }
    if (patch.currency !== void 0) nextPatch.currency = String(patch.currency).trim().toUpperCase() || "INR";
    if (patch.currencySymbol !== void 0) nextPatch.currencySymbol = String(patch.currencySymbol).trim() || "\u20B9";
    if (patch.gpayPolicy !== void 0) {
      const gp = String(patch.gpayPolicy).trim().toUpperCase();
      if (gp === "OPTIONAL" || gp === "REQUIRED_ON_MISMATCH" || gp === "ALWAYS_REQUIRED") nextPatch.gpayPolicy = gp;
    }
    if (patch.ocrMode !== void 0) {
      const om = String(patch.ocrMode).trim().toUpperCase();
      if (om === "MANUAL" || om === "GEMINI_FREE" || om === "OCR_SPACE_FREE" || om === "WEBHOOK" || om === "OFF") {
        nextPatch.ocrMode = om;
      }
    }
    if (patch.allowFutureDates !== void 0) nextPatch.allowFutureDates = parseBoolInput(patch.allowFutureDates, false);
    if (patch.requireCciForTravel !== void 0) nextPatch.requireCciForTravel = parseBoolInput(patch.requireCciForTravel, false);
    if (patch.requireProjectAdmin !== void 0) nextPatch.requireProjectAdmin = parseBoolInput(patch.requireProjectAdmin, false);
    if (patch.maxFileMb !== void 0 && Number(patch.maxFileMb) > 0) nextPatch.maxFileMb = Number(patch.maxFileMb);
    if (patch.maxFilesPerSubmission !== void 0 && Number(patch.maxFilesPerSubmission) > 0) {
      nextPatch.maxFilesPerSubmission = Number(patch.maxFilesPerSubmission);
    }
    if (patch.maxAmountInr !== void 0 && Number(patch.maxAmountInr) > 0) {
      nextPatch.maxAmountInr = Number(patch.maxAmountInr);
    }
    if (patch.primaryColor !== void 0) {
      const c = String(patch.primaryColor).trim();
      if (c && !/^#[0-9a-fA-F]{6}$/.test(c)) throw new ValidationError("Primary Color must be a 6-digit HEX color.");
      nextPatch.primaryColor = sanitizeHexColor(c);
    }
    if (patch.secondaryColor !== void 0) {
      const c = String(patch.secondaryColor).trim();
      if (c && !/^#[0-9a-fA-F]{6}$/.test(c)) throw new ValidationError("Secondary Color must be a 6-digit HEX color.");
      nextPatch.secondaryColor = sanitizeHexColor(c, "#314d7c");
    }
    if (patch.emailDesign && typeof patch.emailDesign === "object") {
      const ed = patch.emailDesign;
      const layoutRaw = String(ed.layoutStyle || "MODERN_CARD").toUpperCase();
      nextPatch.emailDesign = {
        layoutStyle: layoutRaw === "BANNER_HEADER" || layoutRaw === "COMPACT_EXEC" ? layoutRaw : "MODERN_CARD",
        headerColor: sanitizeHexColor(ed.headerColor, "#151e2d"),
        buttonColor: sanitizeHexColor(ed.buttonColor, "#fdbf08"),
        accentColor: sanitizeHexColor(ed.accentColor, "#5a7ca5"),
        canvasColor: sanitizeHexColor(ed.canvasColor, "#f4f7fa"),
        footerNote: String(ed.footerNote || "").trim(),
        logoUrl: String(ed.logoUrl || "").trim(),
        showLogo: parseBoolInput(ed.showLogo, true),
        showQuickLinks: parseBoolInput(ed.showQuickLinks, true),
        adminNotificationEmails: String(ed.adminNotificationEmails || "").trim(),
        financeNotificationEmails: String(ed.financeNotificationEmails || "").trim(),
        failureNotificationEmails: String(ed.failureNotificationEmails || "").trim(),
        notifyEmployeeOnSync: parseBoolInput(ed.notifyEmployeeOnSync, true),
        notifyAdminOnMismatch: parseBoolInput(ed.notifyAdminOnMismatch, true),
        notifyOnFailure: parseBoolInput(ed.notifyOnFailure, true)
      };
    }
    const saved = await this.repo.updateBranding(nextPatch, actor.email);
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: actor.userId,
        actorEmail: actor.email,
        action: "CONFIG_SAVED",
        entity: "BRANDING",
        entityId: saved.environment,
        oldStatus: "",
        newStatus: "UPDATED",
        metadata: JSON.stringify(nextPatch),
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (ignore) {
    }
    return saved;
  }
  async getHealthReport(actor, full = false) {
    requireRole(actor, ["ADMIN", "FINANCE"]);
    const bridgeCapable = this.repo;
    if (typeof bridgeCapable.checkBridgeHealth === "function") {
      return bridgeCapable.checkBridgeHealth(actor.email, full);
    }
    const branding = await this.repo.getBranding(actor.email);
    const users = await this.repo.listUsers(actor.email);
    const lists = await this.repo.listDropdowns(false, actor.email);
    const records = await this.repo.listRecords({ page: 1, pageSize: 100 }, actor.email);
    return {
      status: "PASS",
      driver: this.repo.driverName,
      categories: [
        { name: "Configuration", status: "PASS", detail: `App: ${branding.appName} | Env: ${branding.environment}` },
        { name: "Data Repository", status: "PASS", detail: `Driver: ${this.repo.driverName}` },
        { name: "Users", status: "PASS", detail: `${users.filter((u) => u.active).length} active user(s)` },
        { name: "Dropdowns", status: lists.length ? "PASS" : "WARNING", detail: `${lists.length} active options` },
        { name: "Records", status: "PASS", detail: `${records.total} tracked reimbursement(s)` }
      ]
    };
  }
  async getReportsSummary(actor) {
    const scope = isPrivilegedRole(actor.role) ? { page: 1, pageSize: 500 } : { userId: actor.userId, page: 1, pageSize: 500 };
    const { items, total } = await this.repo.listRecords(scope, actor.email);
    const byCategory = {};
    for (const r of items) {
      if (!byCategory[r.expenseType]) byCategory[r.expenseType] = { count: 0, amount: 0 };
      byCategory[r.expenseType].count += 1;
      byCategory[r.expenseType].amount += r.enteredAmount;
    }
    return {
      totalRecords: total,
      sampledRecords: items.length,
      totalAmount: items.reduce((s, r) => s + r.enteredAmount, 0),
      byCategory
    };
  }
};

// ../backend/src/services/authService.ts
async function defaultGoogleTokenVerifier(idToken) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8e3);
  try {
    const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new AuthError(401, "SNP-AUTH-G01", "Google ID token verification failed.");
    }
    const data = await res.json();
    return {
      email: String(data.email || "").trim().toLowerCase(),
      emailVerified: String(data.email_verified || "") === "true",
      aud: String(data.aud || ""),
      iss: String(data.iss || ""),
      exp: Number(data.exp || 0),
      hd: data.hd ? String(data.hd).toLowerCase() : void 0,
      picture: data.picture ? String(data.picture) : void 0,
      name: data.name ? String(data.name) : void 0
    };
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError(503, "SNP-AUTH-G00", "Unable to verify Google ID token right now.");
  } finally {
    clearTimeout(timer);
  }
}
var AuthService = class {
  env;
  repo;
  verifyGoogleToken;
  verifyFirebaseToken;
  constructor(env, repo, verifyGoogleToken = defaultGoogleTokenVerifier, verifyFirebaseToken) {
    this.env = env;
    this.repo = repo;
    this.verifyGoogleToken = verifyGoogleToken;
    this.verifyFirebaseToken = verifyFirebaseToken || ((tok) => verifyFirebaseIdToken(tok, env));
  }
  async login(body) {
    let email;
    let avatarPicture;
    let authMethod = "DEV_EMAIL";
    const firebaseIdToken = typeof body.firebaseIdToken === "string" ? body.firebaseIdToken.trim() : "";
    const googleIdToken = typeof body.idToken === "string" ? body.idToken.trim() : "";
    if (firebaseIdToken) {
      const claims = await this.verifyFirebaseToken(firebaseIdToken);
      if (!claims.email || !claims.emailVerified) {
        throw new AuthError(401, "SNP-AUTH-FB04", "Please verify your email address before signing in.");
      }
      email = validateEmail(claims.email);
      avatarPicture = claims.picture;
      authMethod = claims.provider === "google.com" ? "FIREBASE_GOOGLE" : "FIREBASE_EMAIL";
    } else if (googleIdToken) {
      const claims = await this.verifyGoogleToken(googleIdToken);
      const nowSec = Math.floor(Date.now() / 1e3);
      const validIss = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
      if (!claims.email || !claims.emailVerified) {
        throw new AuthError(401, "SNP-AUTH-G02", "Google account email is missing or unverified.");
      }
      if (!validIss) {
        throw new AuthError(401, "SNP-AUTH-G03", "Invalid Google token issuer.");
      }
      if (!claims.exp || claims.exp <= nowSec) {
        throw new AuthError(401, "SNP-AUTH-G04", "Google ID token has expired.");
      }
      const allowedClientIds = this.env.googleClientId.split(",").map((id) => id.trim()).filter(Boolean);
      if (this.env.environment !== "DEV" && !allowedClientIds.length) {
        throw new AuthError(401, "SNP-AUTH-G05", "Google client ID verification is not configured.");
      }
      if (allowedClientIds.length && !allowedClientIds.includes(claims.aud)) {
        throw new AuthError(401, "SNP-AUTH-G05", "Google ID token audience mismatch.");
      }
      if (claims.hd && this.env.allowedDomains.length && !this.env.allowedDomains.includes(claims.hd)) {
        throw new AuthError(403, "SNP-AUTH-003", "Only official work email accounts are allowed.");
      }
      email = validateEmail(claims.email);
      avatarPicture = claims.picture;
      authMethod = "GOOGLE_OIDC";
    } else {
      if (this.env.environment !== "DEV") {
        throw new AuthError(401, "SNP-AUTH-001", "Firebase ID token or Google Sign-In idToken is required.");
      }
      email = validateEmail(body.email);
    }
    const domain = email.split("@")[1] || "";
    if (this.env.allowedDomains.length && !this.env.allowedDomains.includes(domain)) {
      throw new AuthError(403, "SNP-AUTH-003", "Only official work email accounts are allowed.");
    }
    let user = await this.repo.findUserByEmail(email);
    if (!user || !user.active) {
      throw new AuthError(403, "SNP-AUTH-004", "Access Denied: Only users created and authorized by Admin can access SnapNPay.");
    }
    if (avatarPicture && avatarPicture !== user.avatarUrl) {
      try {
        user = await this.repo.upsertUser({ ...user, avatarUrl: avatarPicture });
      } catch (err) {
        console.warn("[AuthService] Avatar sync skipped:", err instanceof Error ? err.message : err);
      }
    }
    const token = signJwt({ sub: user.userId, email: user.email, role: user.role }, this.env.jwtSecret);
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: user.userId,
        actorEmail: user.email,
        action: "USER_LOGIN",
        entity: "AUTH",
        entityId: user.userId,
        oldStatus: "",
        newStatus: authMethod,
        metadata: "",
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (ignore) {
    }
    return { token, user, authMethod };
  }
};

// ../backend/src/services/recordService.ts
var NotFoundError = class extends Error {
  status = 404;
  code = "SNP-NOT-FOUND";
  constructor(message) {
    super(message);
  }
};
var RecordService = class {
  repo;
  constructor(repo) {
    this.repo = repo;
  }
  assertCanWrite(user) {
    if (user.role === "VIEWER") {
      throw new AuthError(403, "SNP-AUTH-005", "Viewer accounts are read-only and cannot modify submissions.");
    }
  }
  isRecordOwner(rec, user) {
    const recUser = (rec.userId || rec.email || "").trim().toLowerCase();
    const recEmail = (rec.email || "").trim().toLowerCase();
    return recUser === user.userId.toLowerCase() || recEmail === user.email.toLowerCase();
  }
  async submitExpense(user, rawInput) {
    this.assertCanWrite(user);
    const bridgeRepo = this.repo;
    const reqId = String(rawInput.clientRequestId || "").trim();
    if (reqId) {
      const existing = await bridgeRepo.findRecordByClientRequestId(reqId, user.email);
      if (existing) {
        if (!this.isRecordOwner(existing, user) && !isPrivilegedRole(user.role)) {
          throw new AuthError(403, "SNP-AUTH-006", "Unauthorized clientRequestId.");
        }
        return {
          duplicate: true,
          record: existing,
          emailNotificationStatus: existing.emailNotificationStatus || "SKIPPED"
        };
      }
    }
    const activeDropdowns = await this.repo.listDropdowns(false, user.email);
    const activeMap = /* @__PURE__ */ new Map();
    for (const opt of activeDropdowns) {
      const k = opt.field.toLowerCase();
      if (!activeMap.has(k)) activeMap.set(k, /* @__PURE__ */ new Set());
      activeMap.get(k).add(opt.value.toLowerCase());
    }
    const branding = await this.repo.getBranding(user.email);
    const valid = validateExpensePayload(rawInput, activeMap, branding);
    const gpayUrl = String(rawInput.gpayUrl || "").trim();
    if (branding.gpayPolicy === "ALWAYS_REQUIRED" && !gpayUrl) {
      throw new ValidationError("Payment proof screenshot is required by organization policy.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const reimbursementId = newReimbursementId();
    const record = {
      reimbursementId,
      clientRequestId: valid.clientRequestId,
      userId: user.userId,
      email: user.email,
      name: user.name,
      sheetName: user.sheetName || user.name,
      targetRow: null,
      expenseDate: valid.expenseDate,
      expenseType: valid.expenseType,
      location: valid.location,
      cciName: valid.cciName,
      modeOfTransport: valid.modeOfTransport,
      expenseDetails: valid.expenseDetails,
      projectAdmin: valid.projectAdmin,
      enteredAmount: valid.enteredAmount,
      ocrAmount: null,
      difference: null,
      amountCheck: "PENDING",
      comments: valid.comments,
      status: "SYNCED",
      driveFileId: String(rawInput.driveFileId || ""),
      driveUrl: String(rawInput.driveUrl || ""),
      gpayFileId: String(rawInput.gpayFileId || ""),
      gpayUrl,
      commentFileId: String(rawInput.commentFileId || "") || void 0,
      commentUrl: String(rawInput.commentUrl || "") || void 0,
      errorCode: "",
      errorMessage: "",
      retryCount: 0,
      createdAt: now,
      updatedAt: now
    };
    const created = await this.repo.createRecord(record);
    try {
      await this.repo.createNotification({
        notificationId: newUuid(),
        userId: user.userId,
        recordId: created.reimbursementId,
        title: `Expense ${created.reimbursementId} Saved`,
        message: `${created.expenseType} (${branding.currencySymbol}${created.enteredAmount}) recorded.`,
        type: created.status === "NEEDS_JUSTIFICATION" ? "MISMATCH" : "SYNCED",
        read: false,
        createdAt: now
      });
    } catch (ignore) {
    }
    return {
      duplicate: false,
      record: created,
      emailNotificationStatus: created.emailNotificationStatus || "SKIPPED"
    };
  }
  async listForUser(user, filter) {
    const scopedFilter = isPrivilegedRole(user.role) ? filter : { ...filter, userId: user.userId };
    return this.repo.listRecords(scopedFilter, user.email);
  }
  async getById(user, reimbursementId) {
    const bridgeRepo = this.repo;
    const rec = await bridgeRepo.findRecordById(reimbursementId, user.email);
    if (!rec) throw new NotFoundError(`Record ${reimbursementId} not found.`);
    if (!this.isRecordOwner(rec, user) && !isPrivilegedRole(user.role)) {
      throw new AuthError(403, "SNP-AUTH-006", "You cannot access another employee record.");
    }
    return rec;
  }
  async updateForUser(user, reimbursementId, patch) {
    this.assertCanWrite(user);
    const cur = await this.getById(user, reimbursementId);
    const allowed = {};
    if (typeof patch.expenseDetails === "string" && patch.expenseDetails.trim().length >= 3) {
      allowed.expenseDetails = patch.expenseDetails.trim();
    }
    if (typeof patch.comments === "string") allowed.comments = patch.comments.trim();
    if (patch.enteredAmount !== void 0) {
      const amt = Number(patch.enteredAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new ValidationError("Invalid amount.");
      allowed.enteredAmount = amt;
    }
    const bridgeRepo = this.repo;
    const updated = await bridgeRepo.updateRecord(reimbursementId, allowed, user.email);
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: user.userId,
        actorEmail: user.email,
        action: "RECORD_UPDATED",
        entity: "RECORDS",
        entityId: reimbursementId,
        oldStatus: cur.status,
        newStatus: updated?.status || cur.status,
        metadata: JSON.stringify(allowed),
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (ignore) {
    }
    return updated;
  }
  async deleteForUser(user, reimbursementId) {
    this.assertCanWrite(user);
    const cur = await this.getById(user, reimbursementId);
    if (!isPrivilegedRole(user.role) && !this.isRecordOwner(cur, user)) {
      throw new AuthError(403, "SNP-AUTH-005", "Unauthorized delete.");
    }
    const ok = await this.repo.deleteRecord(reimbursementId);
    if (ok) {
      try {
        await this.repo.appendAudit({
          logId: newUuid(),
          userId: user.userId,
          actorEmail: user.email,
          action: "RECORD_DELETED",
          entity: "RECORDS",
          entityId: reimbursementId,
          oldStatus: cur.status,
          newStatus: "DELETED",
          metadata: "",
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
      } catch (ignore) {
      }
    }
    return ok;
  }
  async justifyRecord(user, reimbursementId, payload) {
    this.assertCanWrite(user);
    const cur = await this.getById(user, reimbursementId);
    const comments = String(payload.comments || "").trim();
    if (!comments) {
      throw new ValidationError("Comments are required for an amount mismatch.");
    }
    if (cur.status === "SYNCED") return cur;
    const bridgeRepo = this.repo;
    if (typeof bridgeRepo.justifyBridgeRecord === "function") {
      return bridgeRepo.justifyBridgeRecord(user.email, reimbursementId, {
        comments,
        gpayProof: payload.gpayProof || null
      });
    }
    const updated = await this.repo.updateRecord(reimbursementId, {
      comments: cur.comments ? `${cur.comments}
[Justification] ${comments}` : `[Justification] ${comments}`,
      gpayFileId: payload.gpayFileId || cur.gpayFileId,
      gpayUrl: payload.gpayUrl || cur.gpayUrl,
      status: "SYNCED"
    });
    await this.repo.appendAudit({
      logId: newUuid(),
      userId: user.userId,
      actorEmail: user.email,
      action: "MISMATCH_JUSTIFIED",
      entity: "RECORDS",
      entityId: reimbursementId,
      oldStatus: cur.status,
      newStatus: "SYNCED",
      metadata: comments,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return updated;
  }
  async retryRecord(user, reimbursementId) {
    this.assertCanWrite(user);
    const cur = await this.getById(user, reimbursementId);
    if (cur.status === "SYNCED") return cur;
    const bridgeRepo = this.repo;
    if (typeof bridgeRepo.retryBridgeRecord === "function") {
      return bridgeRepo.retryBridgeRecord(user.email, reimbursementId);
    }
    const updated = await this.repo.updateRecord(reimbursementId, {
      status: "SYNCED",
      retryCount: (cur.retryCount || 0) + 1,
      errorCode: "",
      errorMessage: ""
    });
    await this.repo.appendAudit({
      logId: newUuid(),
      userId: user.userId,
      actorEmail: user.email,
      action: "RECORD_RETRIED",
      entity: "RECORDS",
      entityId: reimbursementId,
      oldStatus: cur.status,
      newStatus: "SYNCED",
      metadata: `retryCount=${updated?.retryCount || 1}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return updated;
  }
  async getDashboardSummary(user) {
    const list = await this.listForUser(user, { page: 1, pageSize: 200 });
    const notes = await this.repo.listNotifications(user.userId);
    const docs = await this.repo.listDocuments(isPrivilegedRole(user.role) ? {} : { userId: user.userId });
    const items = list.items;
    const byCategory = {};
    for (const r of items) {
      if (!byCategory[r.expenseType]) byCategory[r.expenseType] = { count: 0, amount: 0 };
      byCategory[r.expenseType].count += 1;
      byCategory[r.expenseType].amount += r.enteredAmount;
    }
    return {
      totalCount: list.total,
      totalAmount: items.reduce((s, r) => s + (r.enteredAmount || 0), 0),
      syncedCount: items.filter((r) => r.status === "SYNCED").length,
      pendingCount: items.filter((r) => r.amountCheck === "PENDING").length,
      mismatchCount: items.filter((r) => r.status === "NEEDS_JUSTIFICATION").length,
      failedCount: items.filter((r) => r.status === "FAILED_RETRYABLE").length,
      unreadNotifications: notes.filter((n) => !n.read).length,
      byCategory,
      recentRecords: items.slice(0, 5),
      recentDocuments: docs.slice(0, 5)
    };
  }
};

// ../backend/src/app.ts
function resolveCorsHeaders(req, env) {
  const origin = String(req.headers.origin || "").trim();
  const base = {
    "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Requested-With,X-Request-Id",
    "Access-Control-Max-Age": "86400"
  };
  if (origin) {
    base["Access-Control-Allow-Origin"] = origin;
    base.Vary = "Origin";
  } else {
    base["Access-Control-Allow-Origin"] = "*";
  }
  return base;
}
function sendJson(res, status, body, requestId, cacheControl, corsHeaders) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    ...corsHeaders || {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Requested-With,X-Request-Id"
    }
  };
  if (cacheControl) headers["Cache-Control"] = cacheControl;
  if (requestId) headers["X-Request-Id"] = requestId;
  res.writeHead(status, headers);
  if (status === 204 || status === 304) {
    res.end();
    return;
  }
  res.end(JSON.stringify(body));
}
var MAX_JSON_BODY_BYTES = 6 * 1024 * 1024;
async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_JSON_BODY_BYTES) {
      throw new ValidationError("Request payload exceeds maximum 6 MB limit.");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ValidationError("Request body must be a JSON object.");
    }
    return parsed;
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError("Request body must be valid JSON.");
  }
}
function createAppServer(env, repo, googleTokenVerifier, firebaseTokenVerifier) {
  const authSvc = new AuthService(env, repo, googleTokenVerifier, firebaseTokenVerifier);
  const recordsSvc = new RecordService(repo);
  const adminSvc = new AdminService(repo, env);
  const limiter = new RateLimiter(180, 6e4);
  const authLimiter = new RateLimiter(40, 6e4);
  async function notifyConfigUpdate(scope, actorEmail) {
    try {
      const users = await repo.listUsers(actorEmail);
      const tokens = users.filter((u) => u.active && u.fcmToken).map((u) => String(u.fcmToken));
      if (tokens.length) {
        await dispatchFcmNotification(env, tokens, {
          type: "CONFIG_UPDATED",
          scope,
          ts: String(Date.now())
        });
      }
    } catch {
    }
  }
  async function notifyRecordUpdate(userId, reimbursementId, status) {
    try {
      const target = userId.includes("@") ? await repo.findUserByEmail(userId) : await repo.findUserById(userId);
      if (target?.fcmToken) {
        await dispatchFcmNotification(
          env,
          [target.fcmToken],
          {
            type: "REIMBURSEMENT_UPDATED",
            reimbursementId,
            status,
            ts: String(Date.now())
          },
          {
            title: `Expense ${reimbursementId}`,
            body: `Status updated to ${status}`
          }
        );
      }
    } catch {
    }
  }
  return http.createServer(async (req, res) => {
    const requestId = newUuid();
    const cors = resolveCorsHeaders(req, env);
    const respond = (status, body, cacheControl) => sendJson(res, status, body, requestId, cacheControl, cors);
    if (req.method === "OPTIONS") {
      respond(204, {});
      return;
    }
    const clientIp = req.socket.remoteAddress || "unknown";
    if (!limiter.allow(clientIp)) {
      respond(429, { ok: false, errorCode: "SNP-RATE-001", message: "Too many requests.", requestId }, "no-store");
      return;
    }
    try {
      let url;
      try {
        url = new URL(req.url || "/", "http://localhost");
      } catch {
        throw new ValidationError("Malformed request URL.");
      }
      const path = url.pathname;
      const method = req.method || "GET";
      if (method === "GET" && path === "/health") {
        const deep = url.searchParams.get("deep") === "1";
        let bridge;
        if (deep) {
          const configFlags = {
            bridgeUrlConfigured: Boolean(env.appsScriptBridgeUrl),
            bridgeSecretConfigured: Boolean(env.bridgeSharedSecret && env.bridgeSharedSecret.length >= 32),
            firebaseProjectConfigured: Boolean(env.firebaseProjectId),
            allowedDomainsConfigured: env.allowedDomains.length > 0 && !env.allowedDomains.includes("example.org")
          };
          if (env.dbDriver === "apps_script") {
            try {
              const bridgeCapable = repo;
              const pong = typeof bridgeCapable.pingBridge === "function" ? await bridgeCapable.pingBridge() : null;
              bridge = {
                ok: Boolean(pong && pong.service),
                ...configFlags,
                bridgeService: pong?.service || "snapnpay-apps-script-bridge",
                bridgeEnv: pong?.env || ""
              };
            } catch (err) {
              const errCode = err instanceof BridgeError || err instanceof AuthError ? err.code : "SNP-BRIDGE-ERR";
              console.error(
                `[snapnpay] Deep health bridge check failed requestId=${requestId} code=${errCode}`,
                err instanceof Error ? err.message : err
              );
              bridge = {
                ok: false,
                ...configFlags,
                errorCode: errCode
              };
            }
          } else {
            bridge = { ok: true, ...configFlags };
          }
        }
        const healthy = bridge ? Boolean(bridge.ok) : true;
        respond(healthy ? 200 : 503, {
          ok: healthy,
          service: "snapnpay-backend",
          driver: repo.driverName,
          environment: env.environment,
          version: "1.0.0",
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          ...bridge ? { bridge } : {}
        }, "no-store");
        return;
      }
      if (method === "GET" && (path === "/" || path === "/api" || path === "/api/")) {
        respond(200, {
          ok: true,
          service: "snapnpay-backend",
          environment: env.environment,
          health: "/health",
          login: "POST /api/auth/login",
          auth: 'Send "Authorization: Bearer <token>" for all /api routes except /api and /api/auth/login.'
        }, "public, max-age=300, s-maxage=300");
        return;
      }
      if (method === "POST" && path === "/api/auth/login") {
        if (!authLimiter.allow(`auth:${clientIp}`)) {
          respond(429, { ok: false, errorCode: "SNP-RATE-AUTH", message: "Too many sign-in attempts. Wait 60 seconds.", requestId }, "no-store");
          return;
        }
        const body = await readJsonBody(req);
        const result = await authSvc.login(body);
        respond(200, { ok: true, ...result }, "no-store");
        return;
      }
      if (method === "POST" && path === "/api/auth/password-reset") {
        if (!authLimiter.allow(`reset:${clientIp}`)) {
          respond(429, { ok: false, errorCode: "SNP-RATE-AUTH", message: "Too many password reset attempts. Wait 60 seconds.", requestId }, "no-store");
          return;
        }
        const body = await readJsonBody(req);
        const cleanEmail = validateEmail(body.email);
        const hasAdminConfig = Boolean(env.firebaseProjectId && (env.firebaseClientEmail && env.firebasePrivateKey || process.env.GOOGLE_APPLICATION_CREDENTIALS));
        let clientTriggerRequired = !hasAdminConfig;
        try {
          const targetUser = await repo.findUserByEmail(cleanEmail);
          if (targetUser && targetUser.active && hasAdminConfig) {
            const linkRes = await generateFirebasePasswordResetLink(
              env,
              targetUser.email,
              targetUser.name,
              targetUser.role
            );
            const mailer = repo;
            if (linkRes.adminConfigured && linkRes.resetUrl && typeof mailer.sendPasswordResetEmail === "function") {
              await mailer.sendPasswordResetEmail(targetUser.email, targetUser.name, linkRes.resetUrl);
              clientTriggerRequired = false;
            } else {
              clientTriggerRequired = true;
            }
          }
        } catch (resetErr) {
          console.warn("[auth] Password reset helper skipped:", resetErr instanceof Error ? resetErr.message : resetErr);
          clientTriggerRequired = true;
        }
        respond(200, {
          ok: true,
          clientTriggerRequired,
          message: "If an authorized account exists for this email, password reset instructions have been sent."
        }, "no-store");
        return;
      }
      if (!path.startsWith("/api/") && path !== "/admin/health") {
        respond(404, { ok: false, errorCode: "SNP-NOT-FOUND", message: "Endpoint not found.", requestId });
        return;
      }
      const user = await authenticateRequest(req.headers.authorization, env, repo, firebaseTokenVerifier);
      if (method === "GET" && path === "/admin/health") {
        respond(200, { ok: true, health: await adminSvc.getHealthReport(user) }, "no-store");
        return;
      }
      if (method === "GET" && path === "/api/users/me") {
        respond(200, { ok: true, user });
        return;
      }
      if (method === "DELETE" && path === "/api/users/me") {
        await repo.upsertUser({ ...user, active: false });
        respond(200, { ok: true, deactivated: true });
        return;
      }
      if (method === "GET" && path === "/api/config/version") {
        const bridgeCapable = repo;
        if (typeof bridgeCapable.getConfigVersion === "function") {
          const cv = await bridgeCapable.getConfigVersion(user.email);
          respond(200, { ok: true, ...cv }, "no-store");
          return;
        }
        const branding = await repo.getBranding(user.email);
        respond(200, {
          ok: true,
          version: branding.configVersion || branding.updatedAt || "1",
          updatedAt: branding.updatedAt,
          appName: branding.appName
        }, "no-store");
        return;
      }
      if (method === "GET" && path === "/api/bootstrap") {
        const bridgeCapable = repo;
        let resolvedUser = user;
        let branding;
        let lists;
        if (typeof bridgeCapable.getBootstrapForUser === "function") {
          const boot = await bridgeCapable.getBootstrapForUser(user.email);
          resolvedUser = boot.user || user;
          branding = boot.branding;
          lists = boot.lists;
        } else {
          branding = await repo.getBranding(user.email);
          lists = await repo.listDropdowns(false, user.email);
        }
        const enrichedUser = {
          ...resolvedUser,
          driveFolderUrl: resolvedUser.driveFolderUrl || (resolvedUser.driveFolderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(resolvedUser.driveFolderId)}` : "")
        };
        respond(200, { ok: true, user: enrichedUser, branding, lists }, "no-store");
        return;
      }
      if (method === "PATCH" && path === "/api/profile") {
        const body = await readJsonBody(req);
        const nextName = body.name !== void 0 ? String(body.name || "").trim() : void 0;
        const nextAvatar = body.avatarUrl !== void 0 ? String(body.avatarUrl || "").trim() : void 0;
        if (nextName !== void 0 && nextName.length < 2) {
          throw new ValidationError("Display name must be at least 2 characters.");
        }
        if (nextAvatar !== void 0 && nextAvatar !== "" && !/^https:\/\//i.test(nextAvatar) && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(nextAvatar)) {
          throw new ValidationError("Profile photo must be an https:// URL or PNG/JPEG image.");
        }
        if (nextAvatar && nextAvatar.length > 48e3) {
          throw new ValidationError("Profile photo is too large (max ~35 KB compressed thumbnail).");
        }
        const profileCapable = repo;
        const updatedUser = typeof profileCapable.updateUserProfile === "function" ? await profileCapable.updateUserProfile(user.email, { name: nextName, avatarUrl: nextAvatar }) : await repo.upsertUser({
          ...user,
          ...nextName !== void 0 ? { name: nextName } : {},
          ...nextAvatar !== void 0 ? { avatarUrl: nextAvatar } : {}
        });
        respond(200, { ok: true, user: updatedUser });
        return;
      }
      if (method === "GET" && path === "/api/lists") {
        const lists = await repo.listDropdowns(false, user.email);
        respond(200, { ok: true, items: lists }, "no-store");
        return;
      }
      if (method === "GET" && path === "/api/dashboard") {
        const summary = await recordsSvc.getDashboardSummary(user);
        respond(200, { ok: true, summary }, "no-store");
        return;
      }
      if (method === "GET" && path === "/api/records") {
        const result = await recordsSvc.listForUser(user, {
          query: url.searchParams.get("query") || "",
          status: url.searchParams.get("status") || "",
          category: url.searchParams.get("category") || "",
          dateFrom: url.searchParams.get("dateFrom") || "",
          dateTo: url.searchParams.get("dateTo") || "",
          page: Number(url.searchParams.get("page") || 1),
          pageSize: Number(url.searchParams.get("pageSize") || 20)
        });
        respond(200, { ok: true, ...result }, "no-store");
        return;
      }
      if (method === "POST" && path === "/api/records") {
        const body = await readJsonBody(req);
        const result = await recordsSvc.submitExpense(user, body);
        void notifyRecordUpdate(user.userId, result.record.reimbursementId, result.record.status);
        respond(result.duplicate ? 200 : 201, { ok: true, ...result });
        return;
      }
      const recMatch = path.match(/^\/api\/records\/([^/]+)$/);
      if (recMatch) {
        const id = decodeURIComponent(recMatch[1]);
        if (method === "GET") {
          const record = await recordsSvc.getById(user, id);
          respond(200, { ok: true, record }, "no-store");
          return;
        }
        if (method === "PATCH") {
          const body = await readJsonBody(req);
          const record = await recordsSvc.updateForUser(user, id, body);
          void notifyRecordUpdate(record.userId, record.reimbursementId, record.status);
          respond(200, { ok: true, record });
          return;
        }
        if (method === "DELETE") {
          const deleted = await recordsSvc.deleteForUser(user, id);
          respond(200, { ok: true, deleted });
          return;
        }
      }
      const recJustifyMatch = path.match(/^\/api\/records\/([^/]+)\/justify$/);
      if (recJustifyMatch && method === "POST") {
        const body = await readJsonBody(req);
        const record = await recordsSvc.justifyRecord(user, decodeURIComponent(recJustifyMatch[1]), body);
        void notifyRecordUpdate(record.userId, record.reimbursementId, record.status);
        respond(200, { ok: true, record });
        return;
      }
      const recRetryMatch = path.match(/^\/api\/records\/([^/]+)\/retry$/);
      if (recRetryMatch && method === "POST") {
        const record = await recordsSvc.retryRecord(user, decodeURIComponent(recRetryMatch[1]));
        void notifyRecordUpdate(record.userId, record.reimbursementId, record.status);
        respond(200, { ok: true, record });
        return;
      }
      if (method === "POST" && path === "/api/documents/upload") {
        if (user.role === "VIEWER") {
          throw new AuthError(403, "SNP-AUTH-005", "Viewer accounts have read-only access.");
        }
        const body = await readJsonBody(req);
        const branding = await repo.getBranding();
        const filename = String(body.filename || "receipt.bin");
        const mimeType = String(body.mimeType || "application/octet-stream");
        const base64Content = String(body.base64Content || "");
        const recordId = String(body.recordId || "UNLINKED");
        const kindRaw = String(body.kind || "BILL").toUpperCase();
        const kind = kindRaw === "GPAY" || kindRaw === "COMMENT" || kindRaw === "REPORT" ? kindRaw : "BILL";
        const validated = validateUploadedFile(filename, mimeType, base64Content, branding);
        const doc = await repo.storeDocument({
          userId: user.userId,
          recordId,
          kind,
          originalFilename: validated.safeFilename,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          folderId: user.driveFolderId || "ROOT",
          base64Content
        });
        await repo.appendAudit({
          logId: newUuid(),
          userId: user.userId,
          actorEmail: user.email,
          action: "FILE_UPLOADED",
          entity: "DOCUMENTS",
          entityId: doc.documentId,
          oldStatus: "",
          newStatus: doc.status,
          metadata: `${doc.originalFilename} (${doc.fileSize} bytes)`,
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
        respond(201, { ok: true, document: doc });
        return;
      }
      if (method === "GET" && path === "/api/documents") {
        const docs = await repo.listDocuments(isPrivilegedRole(user.role) ? {} : { userId: user.userId });
        respond(200, { ok: true, items: docs }, "no-store");
        return;
      }
      const docMatch = path.match(/^\/api\/documents\/([^/]+)$/);
      if (docMatch) {
        const docId = decodeURIComponent(docMatch[1]);
        const doc = await repo.findDocumentById(docId);
        if (!doc) {
          respond(404, { ok: false, errorCode: "SNP-DOC-404", message: "Document not found.", requestId });
          return;
        }
        if (doc.userId !== user.userId && !isPrivilegedRole(user.role)) {
          throw new AuthError(403, "SNP-AUTH-006", "Unauthorized document access.");
        }
        if (method === "GET") {
          respond(200, { ok: true, document: doc });
          return;
        }
        if (method === "DELETE") {
          if (user.role === "VIEWER") {
            throw new AuthError(403, "SNP-AUTH-005", "Viewer accounts have read-only access.");
          }
          await repo.deleteDocument(docId);
          respond(200, { ok: true, deleted: true });
          return;
        }
      }
      if (method === "POST" && path === "/api/notifications/push-token") {
        const body = await readJsonBody(req);
        const fcmToken = String(body.fcmToken || body.pushToken || "").trim();
        const expoPushToken = String(body.expoPushToken || "").trim();
        await repo.upsertUser({
          ...user,
          fcmToken: fcmToken || user.fcmToken,
          expoPushToken: expoPushToken || user.expoPushToken
        });
        respond(200, { ok: true, saved: Boolean(fcmToken || expoPushToken) });
        return;
      }
      if (method === "GET" && path === "/api/notifications") {
        const items = await repo.listNotifications(user.userId);
        respond(200, { ok: true, items }, "no-store");
        return;
      }
      const notifReadMatch = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (method === "PATCH" && notifReadMatch) {
        const updated = await repo.markNotificationRead(decodeURIComponent(notifReadMatch[1]), user.userId);
        respond(200, { ok: true, updated });
        return;
      }
      if (method === "GET" && path === "/api/reports") {
        const report = await adminSvc.getReportsSummary(user);
        respond(200, { ok: true, report }, "no-store");
        return;
      }
      if (method === "GET" && path === "/api/admin/users") {
        respond(200, { ok: true, items: await adminSvc.listUsers(user) }, "no-store");
        return;
      }
      if (method === "POST" && path === "/api/admin/users") {
        const body = await readJsonBody(req);
        const savedUser = await adminSvc.saveUser(user, body);
        void notifyConfigUpdate("USERS", user.email);
        respond(200, { ok: true, user: savedUser });
        return;
      }
      if (method === "POST" && path === "/api/admin/users/send-reset") {
        requireRole(user, ["ADMIN"]);
        const body = await readJsonBody(req);
        const targetEmail = validateEmail(body.email);
        const targetUser = await repo.findUserByEmail(targetEmail);
        if (!targetUser) {
          throw new NotFoundError("User not found in SnapNPay_Users.");
        }
        if (!targetUser.active) {
          throw new ValidationError("Activate the user account before sending a password reset link.");
        }
        const hasAdminConfig = Boolean(env.firebaseProjectId && (env.firebaseClientEmail && env.firebasePrivateKey || process.env.GOOGLE_APPLICATION_CREDENTIALS));
        let clientTriggerRequired = !hasAdminConfig;
        if (hasAdminConfig) {
          const linkRes = await generateFirebasePasswordResetLink(env, targetUser.email, targetUser.name, targetUser.role);
          const mailer = repo;
          if (linkRes.adminConfigured && linkRes.resetUrl && typeof mailer.sendPasswordResetEmail === "function") {
            await mailer.sendPasswordResetEmail(targetUser.email, targetUser.name, linkRes.resetUrl);
            clientTriggerRequired = false;
          } else {
            clientTriggerRequired = true;
          }
        }
        respond(200, {
          ok: true,
          email: targetUser.email,
          clientTriggerRequired,
          message: clientTriggerRequired ? `User verified. Dispatching Firebase reset email to ${targetUser.email}.` : `Branded Guardians of Dreams password reset email sent to ${targetUser.email}.`
        });
        return;
      }
      if (method === "GET" && path === "/api/admin/lists") {
        requireRole(user, ["ADMIN", "FINANCE"]);
        respond(200, { ok: true, items: await repo.listDropdowns(true, user.email) }, "no-store");
        return;
      }
      if (method === "POST" && path === "/api/admin/lists") {
        const body = await readJsonBody(req);
        const option = await adminSvc.saveDropdownOption(user, body);
        void notifyConfigUpdate("LISTS", user.email);
        respond(200, { ok: true, option });
        return;
      }
      const listIdMatch = path.match(/^\/api\/admin\/lists\/([^/]+)$/);
      if (listIdMatch && method === "PATCH") {
        const body = await readJsonBody(req);
        const option = await adminSvc.editDropdownOption(user, decodeURIComponent(listIdMatch[1]), body);
        void notifyConfigUpdate("LISTS", user.email);
        respond(200, { ok: true, option });
        return;
      }
      if (listIdMatch && method === "DELETE") {
        const deleted = await adminSvc.deleteDropdownOption(user, decodeURIComponent(listIdMatch[1]));
        void notifyConfigUpdate("LISTS", user.email);
        respond(200, { ok: true, deleted });
        return;
      }
      if (method === "PUT" && path === "/api/admin/branding") {
        const body = await readJsonBody(req);
        const branding = await adminSvc.updateBranding(user, body);
        void notifyConfigUpdate("BRANDING", user.email);
        respond(200, { ok: true, branding });
        return;
      }
      if (method === "POST" && path === "/api/admin/lists/reorder") {
        const body = await readJsonBody(req);
        const reordered = await adminSvc.reorderDropdownOption(user, String(body.id || ""), String(body.direction || "UP").toUpperCase());
        void notifyConfigUpdate("LISTS", user.email);
        respond(200, { ok: true, reordered });
        return;
      }
      if (method === "GET" && path === "/api/admin/lists/export") {
        const fmt = String(url.searchParams.get("format") || "CSV").toUpperCase() === "JSON" ? "JSON" : "CSV";
        respond(200, { ok: true, ...await adminSvc.exportDropdowns(user, fmt) }, "no-store");
        return;
      }
      if (method === "GET" && path === "/api/admin/audit") {
        const page = Number(url.searchParams.get("page") || 1);
        const pageSize = Number(url.searchParams.get("pageSize") || 20);
        const query = url.searchParams.get("query") || "";
        respond(200, { ok: true, ...await adminSvc.listAudits(user, page, pageSize, query) }, "no-store");
        return;
      }
      if (method === "GET" && path === "/api/admin/health") {
        const full = url.searchParams.get("full") === "1" || url.searchParams.get("full") === "true";
        respond(200, { ok: true, health: await adminSvc.getHealthReport(user, full) }, "no-store");
        return;
      }
      if (method === "POST" && path === "/api/admin/health/repair-sheets") {
        requireRole(user, ["ADMIN"]);
        const body = await readJsonBody(req);
        const bridgeCapable = repo;
        if (typeof bridgeCapable.repairSheets === "function") {
          const result = await bridgeCapable.repairSheets(user.email, body);
          respond(200, { ok: true, result });
          return;
        }
        respond(200, { ok: true, result: { ok: true, checkedCount: 0, results: [] } });
        return;
      }
      if (method === "GET" && path === "/api/admin/email-templates") {
        requireRole(user, ["ADMIN", "FINANCE"]);
        const bridgeCapable = repo;
        if (typeof bridgeCapable.listEmailTemplates === "function") {
          respond(200, { ok: true, items: await bridgeCapable.listEmailTemplates(user.email) }, "no-store");
          return;
        }
        respond(200, {
          ok: true,
          items: [
            { templateKey: "SUBMISSION_SYNCED", enabled: true, recipientsRule: "EMPLOYEE", subjectTemplate: "[{{environment}}] {{appName}} \u2014 {{status}} \u2014 {{reimbursementId}}", bodyTemplate: "Synced expense {{reimbursementId}} for {{amount}}." },
            { templateKey: "MISMATCH_NEEDS_JUSTIFICATION", enabled: true, recipientsRule: "EMPLOYEE,ADMIN", subjectTemplate: "[{{environment}}] {{appName}} \u2014 Action Required \u2014 {{reimbursementId}}", bodyTemplate: "OCR mismatch detected on {{reimbursementId}}." },
            { templateKey: "SUBMISSION_FAILED", enabled: true, recipientsRule: "EMPLOYEE,ADMIN,FAILURE", subjectTemplate: "[{{environment}}] {{appName}} \u2014 Submission Failure \u2014 {{reimbursementId}}", bodyTemplate: "Submission failed: {{details}}" },
            { templateKey: "NOTIFICATION_TEST", enabled: true, recipientsRule: "ADMIN", subjectTemplate: "[{{environment}}] {{appName}} \u2014 Notification Test", bodyTemplate: "Test alert from SnapNPay." }
          ]
        }, "no-store");
        return;
      }
      if (method === "POST" && path === "/api/admin/email-templates") {
        requireRole(user, ["ADMIN"]);
        const body = await readJsonBody(req);
        const templateKey = String(body.templateKey || "").trim().toUpperCase();
        if (!templateKey) throw new ValidationError("templateKey is required.");
        if (!String(body.subjectTemplate || "").trim()) throw new ValidationError("Subject template is required.");
        if (!String(body.bodyTemplate || "").trim()) throw new ValidationError("Body template is required.");
        const recipientsRule = String(body.recipientsRule || "EMPLOYEE").trim().toUpperCase();
        const allowedRecipientRules = ["EMPLOYEE", "ADMIN", "FINANCE", "MANAGER", "VIEWER", "FAILURE"];
        const recipients = recipientsRule.split(",").map((item) => item.trim()).filter(Boolean);
        if (!recipients.length || recipients.some((item) => !allowedRecipientRules.includes(item))) {
          throw new ValidationError("Recipients rule contains an unsupported recipient.");
        }
        body.templateKey = templateKey;
        body.recipientsRule = recipients.join(",");
        const bridgeCapable = repo;
        if (typeof bridgeCapable.saveEmailTemplate === "function") {
          const template = await bridgeCapable.saveEmailTemplate(user.email, body);
          void notifyConfigUpdate("EMAIL_TEMPLATES", user.email);
          respond(200, { ok: true, template });
          return;
        }
        respond(200, { ok: true, template: body });
        return;
      }
      if (method === "POST" && path === "/api/admin/emails/test") {
        requireRole(user, ["ADMIN"]);
        const bridgeCapable = repo;
        if (typeof bridgeCapable.sendTestEmail === "function") {
          const result = await bridgeCapable.sendTestEmail(user.email);
          respond(200, { ok: true, result });
          return;
        }
        respond(200, { ok: true, result: { ok: true, simulated: true } });
        return;
      }
      const aiCheckMatch = path.match(/^\/api\/admin\/records\/([^/]+)\/ai-check$/);
      if (aiCheckMatch && method === "POST") {
        requireRole(user, ["ADMIN", "FINANCE"]);
        const rid = decodeURIComponent(aiCheckMatch[1]);
        const bridgeCapable = repo;
        if (typeof bridgeCapable.runAiCheck === "function") {
          const result = await bridgeCapable.runAiCheck(user.email, rid);
          respond(200, { ok: true, result });
          return;
        }
        const rec = await repo.findRecordById(rid);
        if (!rec) throw new NotFoundError("Reimbursement record not found.");
        respond(200, { ok: true, result: { reimbursementId: rec.reimbursementId, amountCheck: rec.amountCheck } });
        return;
      }
      if (method === "POST" && path === "/api/admin/health/resolve-notes") {
        requireRole(user, ["ADMIN"]);
        const body = await readJsonBody(req);
        const bridgeCapable = repo;
        if (typeof bridgeCapable.resolveHealthNotes === "function") {
          const result = await bridgeCapable.resolveHealthNotes(user.email, body);
          respond(200, result);
          return;
        }
        respond(200, { ok: true, resolvedCount: 0 });
        return;
      }
      if (method === "GET" && path === "/api/admin/duplicates/verify") {
        requireRole(user, ["ADMIN", "FINANCE"]);
        if (typeof repo.verifyDuplicates === "function") {
          const data = await repo.verifyDuplicates(user.email);
          respond(200, { ok: true, verification: data }, "no-store");
          return;
        }
        respond(200, { ok: true, verification: { ok: true, duplicates: [], missingInSheet: [], checkedSyncedCount: 0 } });
        return;
      }
      if (method === "POST" && path === "/api/admin/duplicates/fix") {
        requireRole(user, ["ADMIN", "FINANCE"]);
        if (typeof repo.fixDuplicates === "function") {
          const result = await repo.fixDuplicates(user.email);
          respond(200, { ok: true, result });
          return;
        }
        respond(200, { ok: true, result: { ok: true, detachedCount: 0, reSyncedCount: 0, failedCount: 0 } });
        return;
      }
      respond(404, { ok: false, errorCode: "SNP-NOT-FOUND", message: "Endpoint not found.", requestId });
    } catch (err) {
      if (err instanceof AuthError) {
        const body = {
          ok: false,
          errorCode: err.code,
          message: err.message,
          requestId
        };
        if (err.status === 401) {
          body.hint = "Visit GET / or GET /api for the service index. Log in with POST /api/auth/login to obtain a Bearer token.";
        }
        respond(err.status, body);
        return;
      }
      if (err instanceof ValidationError) {
        respond(err.status, { ok: false, errorCode: err.code, message: err.message, details: err.details, requestId });
        return;
      }
      if (err instanceof NotFoundError) {
        respond(err.status, { ok: false, errorCode: err.code, message: err.message, requestId });
        return;
      }
      if (err instanceof BridgeError) {
        console.error(
          `[snapnpay] Bridge error requestId=${requestId} method=${req.method} url=${req.url} status=${err.status} code=${err.code} message=${err.message}`
        );
        respond(err.status, {
          ok: false,
          errorCode: err.code,
          message: env.environment === "PRODUCTION" ? "Upstream workspace sync error." : err.message,
          requestId
        });
        return;
      }
      console.error(
        `[snapnpay] Unhandled error requestId=${requestId} method=${req.method} url=${req.url}`,
        err instanceof Error ? err.stack || err.message : err
      );
      respond(500, { ok: false, errorCode: "SNP-SYS-500", message: "Internal server error.", requestId });
    }
  });
}
var cachedVercelServer = null;
function handler(req, res) {
  if (!cachedVercelServer) {
    const vercelEnv = loadEnv();
    cachedVercelServer = createAppServer(vercelEnv, createRepository(vercelEnv));
  }
  cachedVercelServer.emit("request", req, res);
}
export {
  createAppServer,
  handler as default
};
