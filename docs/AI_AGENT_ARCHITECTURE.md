# SnapNPay AI Operations Center — System Architecture & Design

The **SnapNPay AI Operations Center** is a production-grade, admin-only AI operations, support, diagnostics, security, and repair suite for authorized SnapNPay administrators.

---

## 1. Executive Summary & Core Purpose

This system is an **autonomous operational agent** designed for system administrators to inspect, diagnose, explain, repair, test, and maintain the entire SnapNPay ecosystem across:

1. **Google Workspace**: Gmail notifications, Google Sheets workbooks, employee tabs, Google Drive folders, Apps Script bridge logic, Script Properties, and triggers.
2. **SnapNPay Data Layer**: `SnapNPay_Users`, `SnapNPay_Registry`, `SnapNPay_Audit`, `SnapNPay_Notes`, `SnapNPay_Lists`, `SnapNPay_Config`, `SnapNPay_Organization`, `SnapNPay_Integrations`.
3. **Application Stack**: Bare React Native (Android & iOS), React + Vite Web Portal, Node.js/TypeScript API, Google Apps Script V8 Engine.
4. **Cloud & Infrastructure**: Vercel Serverless deployments, Cloudflare Workers, Firebase Authentication & FCM.

---

## 2. High-Level Architecture

```mermaid
flowchart TD
  subgraph AdminUI["Admin Operations Console (Web & Mobile)"]
    UI["AI Operations Center UI\n(Admin RBAC Enforced)"]
    BYOK["BYOK Key Manager\n(Claude / Gemini / OpenAI)"]
    DIAG["Error Center & Diagnostic Console"]
  end

  subgraph ServerRouter["Node.js API & AI Orchestrator"]
    AUTH["Server-Side Auth & RBAC Guard\n(Firebase ID Token + Admin Role)"]
    ROUTER["AI Provider Router & Adapters\n(Claude, Gemini, OpenAI, OpenRouter)"]
    SAFE["4-Level Safety & Permission Engine"]
    SECRETS["Encrypted Secret Vault\n(BYOK Isolation)"]
    LOGS["Audit & Activity Engine"]
  end

  subgraph WorkspaceLayer["Google Workspace & Repositories"]
    BRIDGE["HMAC-SHA256 Bridge (bridge.gs)"]
    SHEET["Google Sheets Zero-Overwrite Engine"]
    DRIVE["Google Drive Verification Engine"]
    GMAIL["Gmail Notification Engine"]
    CODE["Codebase & Git Repository Index"]
  end

  UI --> AUTH
  BYOK --> SECRETS
  AUTH --> ROUTER
  ROUTER --> SAFE
  SAFE --> BRIDGE & SHEET & DRIVE & GMAIL & CODE
  SAFE --> LOGS
```

---

## 3. 4-Level Safety Execution Framework

| Safety Level | Classification | Execution Policy | Example Operations |
| :--- | :--- | :--- | :--- |
| **LEVEL 1** | **Read / Diagnostic** | Automatic (No confirmation) | Inspect workbook, trace request, read error logs, explain bug |
| **LEVEL 2** | **Safe Repair** | Automatic if reversible & tested | Clear stale cache, retry failed sync, fix UI typo |
| **LEVEL 3** | **High Impact** | Admin Confirmation Required | Update user role, modify finance mapping, send email, deploy preview |
| **LEVEL 4** | **Destructive** | Explicit Confirmation Required | Delete record, delete user, production database migration |

---

## 4. Upstream Error Recovery & Sync Architecture

When an upstream workspace sync error occurs (`[SNP-SUBMIT-001]`), the client enqueues the submission in local SQLite (`submission_queue`). Tapping **`Submit Pending Offline (X)`** or auto-sync flushes the queue idempotently using the claim's `clientRequestId`, preventing duplicate rows in Google Sheets or duplicate files in Google Drive.
