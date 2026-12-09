# SnapNPay — Production Multi-Platform Architecture

## High-Level Topology

```text
                    SNAPNPAY (Guardians of Dreams)
                                  |
         +------------------------+------------------------+
         |                        |                        |
         v                        v                        v
  Android App                iOS App                 Web App (web/)
Bare React Native        Bare React Native        React + Vite + TS
 (Offline SQLite          (Offline SQLite         (HTTPS SPA Portal
  + Keychain)              + Keychain)              No Apps Script UI)
         |                        |                        |
         +------------------------+------------------------+
                                  |
                             HTTPS + Bearer JWT /
                             Firebase ID Token
                                  |
                                  v
                        SNAPNPAY API (backend/)
                    Node.js HTTP + Zod + RBAC + FCM
                                  |
          +-----------------------+-----------------------+
          |                       |                       |
          v                       v                       v
  Firebase Auth / FCM    Apps Script Bridge         Config Version
   (UID, Email/Pass,      (apps-script/bridge.gs)   & Admin Controls
    Google OAuth)        HMAC-SHA256 + Nonce
                                  |
                     +------------+------------+
                     |            |            |
                     v            v            v
               Google Sheets   Google Drive   Gmail Alerts
              (Source-of-Record) (Receipts)   (HTML Emails)
```

## Client vs Server Responsibility Matrix

| Concern | Mobile (`mobile/`) | Web (`web/`) | Backend (`backend/`) | Apps Script (`app/` + `apps-script/`) |
| :--- | :--- | :--- | :--- | :--- |
| UI & Local Drafts | Bare React Native CLI | React + Vite | — | Legacy Admin/Portal Fallback (`apps-script/Index.html`) |
| Primary Auth | Firebase Auth SDK + Google Sign-In | Firebase Web SDK | Verifies ID Tokens & issues JWT | Never trusts client identity directly |
| Secure Session Storage | `react-native-keychain` (Keystore / Keychain) | Session storage (HTTPS origin) | Stateless signed JWT (`JWT_SECRET`) | HMAC-SHA256 + Timestamp + Nonce |
| Offline Persistence | Local SQLite (`react-native-sqlite-storage`) | Draft/Queue `localStorage` | — | Idempotency via `clientRequestId` |
| Authorization / RBAC | Hides unauthorized tabs only | Hides unauthorized tabs only | Enforces `EMPLOYEE`, `VIEWER`, `MANAGER`, `FINANCE`, `ADMIN` | Validates `SnapNPay_Users` & `Active` |
| Finance Writes | Submits via HTTPS API | Submits via HTTPS API | Delegates safely to Bridge | `LockService`, header-driven mapping, read-back verification |

## Config Updates vs Code Releases

- **Admin Configuration Changes (Immediate, Zero Reinstall):**
  Dropdown lists (`SnapNPay_Lists`), user roles/active flags (`SnapNPay_Users`), branding, validation rules, and email templates update `configVersion` on the backend. When Firebase Cloud Messaging (`CONFIG_UPDATED`) or foreground `/api/config/version` polling detects a new version, Android, iOS, and Web automatically refetch `/api/bootstrap`.
- **Application Code Changes (Release Build Required):**
  Native dependencies, navigation changes, UI layout code, or native permissions require compiling a new Android APK/AAB or iOS IPA.
