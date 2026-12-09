# SnapNPay Security Architecture & Controls

## 1. Zero Client Secrets Guarantee

- Mobile (`mobile/.env`) and Web (`web/.env`) may only hold **public** Firebase configuration, Google Web/iOS OAuth client IDs, and the public HTTPS API endpoint URL.
- **Forbidden in Mobile/Web Bundles:** `JWT_SECRET`, `BRIDGE_SHARED_SECRET`, `FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`, `OCR_SPACE_API_KEY`, Google service account JSON, release keystores (`*.jks`), and database connection strings.

## 2. Authentication & Session Storage

- **Mobile & Web Auth:** Firebase Authentication (`Email/Password` with required email verification + `Google Sign-In`) issues short-lived Firebase ID Tokens (`RS256`).
- **Backend Verification:** `POST /api/auth/login` verifies Firebase ID tokens via Firebase Admin SDK or Google's public x509 certificates (`securetoken@system.gserviceaccount.com`) or Google OIDC ID tokens (`issuer`, `audience`, `expiry`, `emailVerified`, `ALLOWED_DOMAINS`), confirms active user status in `SnapNPay_Users`, and issues a server-signed HS256 SnapNPay JWT.
- **Secure Storage on Device:** Mobile stores JWTs exclusively inside Android Keystore / iOS Keychain via `react-native-keychain` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`), never `AsyncStorage`. Android backup (`android:allowBackup="false"`) prevents cloud extraction of local credentials.

## 3. Server-Side RBAC & Authorization

Backend (`backend/src/app.ts`, `RecordService`, `AdminService`) strictly enforces:
- `EMPLOYEE`: Create expenses (`POST /api/records`), read/justify/retry only own expenses and upload receipts.
- `VIEWER`: Strictly read-only access (blocked `403` from creating/editing records or uploading documents).
- `MANAGER` / `FINANCE`: Cross-user operational review, health checks, and AI verification triggers.
- `ADMIN`: Full user management (`POST /api/admin/users` + Firebase Auth sync), dropdown options, organization rules, and repair actions.

## 4. Network, Rate Limiting, Uploads & Sheets Protection

- **HTTPS Transport:** Android `AndroidManifest.xml` enforces `android:usesCleartextTraffic="false"` in release builds (`src/debug/` permits HTTP only in debug). Backend CORS rejects arbitrary wildcard credentialed origins in `PRODUCTION`.
- **Upload Validation:** Extension check, Content-Type MIME verification, binary **magic-byte** inspection (`JPEG`, `PNG`, `WEBP`, `PDF`), file-size cap (`maxFileMb`), filename sanitization, and Drive read-back verification (`driveFileId`, `driveUrl`, parent ownership check). Root Drive folders remain private.
- **Sheet Integrity:** Backend communicates over HMAC-SHA256 + timestamp + nonce with `apps-script/bridge.gs`. Sheet writes acquire `LockService`, use header-driven mapping, block formula injection prefixes (`=`, `+`, `-`, `@`), protect total/summary rows, preserve idempotency with `clientRequestId`, and halt uncertain writes with `SAFE_WRITE_BLOCKED`.
