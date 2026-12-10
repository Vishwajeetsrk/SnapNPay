# SnapNPay Product Improvement PRD and Release Roadmap

**Document status:** Draft for controlled production launch  
**Product:** SnapNPay - Expense & Reimbursement - Guardians of Dreams  
**Platforms:** React + Vite Web, Bare React Native Android/iOS, Node.js API, Google Apps Script, Google Sheets, Google Drive, Firebase

## 1. Executive Product Goal

SnapNPay must operate as one expense and reimbursement system across Web, Android, iOS, Google Sheets, Google Drive, Apps Script, and Firebase. Every client must display server-confirmed or explicitly stale cached state and must never fabricate success, synchronization, OCR, or dashboard values.

## 2. Current Release Decision

**NO-GO - NOT PRODUCTION READY**

The local source has passed syntax and unit/build checks, but production readiness requires live credential, deployment, Workspace, OCR, cross-client, and physical-device verification.

## 3. Source of Truth

```text
Google Sheets
  ^
Google Apps Script Bridge
  ^
Node.js/TypeScript Backend
  ^
Web / Android / iOS
```

Google Sheets is the authoritative business record store. Google Drive is authoritative for private uploaded documents. The Apps Script bridge applies locked Sheet/Drive mutations. Local SQLite, browser cache, React state, and mobile query caches are only UI/draft optimization and must remain explicitly secondary.

## 4. Authoritative Dashboard Metric Definitions

| Metric | Definition |
| :--- | :--- |
| Submitted | Total valid expense records visible to the signed-in user or organization scope |
| Pending OCR | Submitted records waiting for OCR processing |
| Matched / Synced | Records with validation complete and a successful Sheet synchronization |
| Needs Explanation / Mismatch | Records requiring user or administrator action due to validation mismatch |
| Total Claimed | Sum of `enteredAmount` for server-confirmed records in the active scope |
| Synced to Sheet | Records with server-confirmed `SYNCED` status |

Web and mobile implementations must use identical status filters and must not substitute display-only counters.

## 5. Connection State Requirements

The product must expose these states:

- `INITIALIZING`
- `AUTHENTICATING`
- `CONNECTING`
- `SYNCING`
- `CONNECTED`
- `SYNCED`
- `OFFLINE`
- `RETRYING`
- `BACKEND_UNAVAILABLE`
- `WORKSPACE_UNAVAILABLE`
- `AUTH_ERROR`
- `PERMISSION_ERROR`
- `ERROR`

Authentication success must never be displayed as network failure. If metrics cannot be retrieved, the UI must show unknown or stale cached data, never server-confirmed zero values.

## 6. Authorization and Information Hiding

The Admin Center and Admin navigation must be visible only to `ADMIN`.

- `EMPLOYEE`, `VIEWER`, `FINANCE`, and `MANAGER` clients must not receive Admin UI routes.
- API authorization remains independently enforced by the backend and Apps Script bridge.
- Client role flags are never a security boundary.
- `VIEWER` is read-only.
- Domain allowlist and active-user checks remain mandatory.
- Account deactivation or role removal must take effect immediately for protected API operations.

## 7. Security Requirements

### Authentication

- Firebase Admin credentials are required in production.
- Public-certificate-only Firebase verification is not sufficient for production account revocation checks.
- SnapNPay JWT expiry and signature must be validated on every protected request.
- Google/Firebase token audiences and issuers must match the deployed project.
- Sessions must be cleared on invalid/expired authentication.

### HMAC Bridge

- Apps Script must verify `ts`, `nonce`, `action`, canonical `payloadString`, and `actorEmail`.
- The current canonical string is `ts:nonce:action:payloadString:actorEmail`.
- Timestamp replay and nonce replay protections remain mandatory.
- The deployed Apps Script secret must exactly match the backend secret.
- Secrets must never appear in Web, Android, iOS, or Git files.

### Google Workspace

- Sheet rows, formulas, headers, and summary footers must not be overwritten accidentally.
- Registry reimbursement IDs must be unique and idempotent.
- Drive uploads must remain private and associated with the correct claim and employee.
- Public Drive sharing must not be enabled without an explicit product requirement and audit.
- Apps Script actions must run with a controlled service identity with least required access.

### Files and OCR

- Validate file extension, MIME type, binary magic bytes, maximum count, maximum file size, and filename.
- Base64 upload size limits must match organization rules.
- Never return `GEMINI_API_KEY` or other secrets to clients.
- OCR must parse amount, merchant, date, currency, and mismatch data safely.
- OCR failures must be preserved as statuses, not silently converted to matched.

### Dependency and Repository Security

- Run secret scanning before every release.
- Run dependency vulnerability and outdated-package scans.
- No generated secret, keystore, service account, APK, IPA, or environment file may be committed.
- Git history and pre-release artifact stores must be checked for accidental credentials.
- Production logs must contain request IDs and safe error codes, not secrets or full payloads.

## 8. Expense Workflow Requirements

1. Initialize stable draft ID.
2. Load authorized dropdown and organization rules.
3. Autosave draft locally.
4. Restore draft after navigation or app restart.
5. Upload receipt and optional proof privately to Drive.
6. Return verified Drive file IDs before submission.
7. Run OCR only according to the server organization setting.
8. Compare entered amount to extracted amount.
9. Open mismatch justification when required.
10. Submit with stable `clientRequestId`.
11. Sync to the employee Sheet through the locked bridge.
12. Return server-confirmed reimbursement status and ID.
13. Refresh dashboard and submission views from server state.

## 9. Offline and Cache Requirements

- Offline drafts may be stored locally.
- Offline submissions remain queued and marked pending synchronization.
- Cached dashboard values are labeled cached/stale.
- Cached authentication data must be revalidated against the server.
- Reconnection must flush in-flight and queued work once.
- Double taps and retries must not create duplicate records.
- Server-confirmed state always replaces cached state.

## 10. Responsive UI Requirements

Test layouts at:

`320, 360, 375, 390, 412, 430, 480, 600, 768, 820, 1024, 1280, 1440, 1920` CSS pixels.

Test devices:

- Android 360x800
- Android 390x844
- Android 412x915
- iPhone 375x812
- iPhone 390x844
- iPhone 393x852
- iPhone 430x932

Required protections:

- No content behind fixed bottom navigation.
- Bottom padding must exceed navigation height plus safe-area inset.
- Labels remain readable and are never split into half words.
- Mobile KPI labels remain complete words.
- Desktop navigation uses a conventional sidebar or header system.
- Tablet navigation adapts without duplicating the desktop/mobile feature list.
- Controls meet practical touch-target and keyboard accessibility requirements.

## 11. Cross-Platform Synchronization Requirements

Every setting and data change must support:

```text
Web -> Android refresh -> iOS refresh
Android -> Web refresh -> iOS refresh
iOS -> Web refresh -> Android refresh
Google Sheet/Drive -> Backend -> All clients
```

Organization settings include branding, organization name, limits, OCR mode, payment proof policy, dropdown lists, and email configuration.

## 12. Delivery Phases

### Phase 1 - Security Closure

- Configure production Firebase Admin credentials.
- Confirm deployed Apps Script HMAC secret parity.
- Confirm Vercel/Cloudflare API environment parity.
- Remove or rotate exposed credentials and keystores.
- Run complete role, domain, replay, file, and bridge security tests.

### Phase 2 - Live Workspace Reliability

- Verify Sheet tabs and headers.
- Verify employee tabs and row insertion.
- Verify Drive private folders.
- Verify OCR and Gemini fallbacks.
- Verify duplicate, retry, timeout, and reconnect behavior.

### Phase 3 - Physical Mobile Readiness

- Complete Android release signing and USB installation.
- Verify Firebase SHA-1/SHA-256 and Google Sign-In.
- Run Android device matrix.
- Complete iOS signing, Firebase, and real-device validation.

### Phase 4 - Production UX

- Complete responsive layout sweep.
- Complete accessible keyboard and screen-reader pass.
- Finalize loading stages and connection states.
- Complete profile image and account menu behavior.

### Phase 5 - Deployment and Monitoring

- Deploy Web/API/Apps Script in a controlled sequence.
- Add health monitoring and request ID diagnostics.
- Add bridge, OCR, Drive, and Sheet failure dashboards.
- Execute 24-hour supervised pilot.

## 13. Production Exit Criteria

The launch decision becomes `GO` only if all of these pass:

- All production secrets are configured and never committed.
- Firebase revoked/disabled accounts cannot authenticate.
- Employee/Viewer roles cannot see or call Admin operations.
- HMAC, nonce, timestamp, and actor validation pass in the deployed bridge.
- Live Sheet and Drive reads/writes match.
- OCR failure states are accurate and never fake success.
- Dashboard metrics match Web and mobile live server responses.
- Admin settings propagate across all clients.
- Draft and duplicate submission tests pass.
- Android and iOS release builds are installed and smoke-tested.
- Security review has no unresolved High or Critical findings.

