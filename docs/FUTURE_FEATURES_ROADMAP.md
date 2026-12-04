# SnapNPay — Future Features & Product Roadmap

| Document Info | Value |
| :--- | :--- |
| **Version** | 2.4.0 |
| **Date** | 2026-12-03 |
| **Application Version** | v2.4.0 (`@14`) |
| **Environment** | Planning / Roadmap |
| **Last Updated** | 2026-12-03 |

> [!IMPORTANT]
> **All items in this document are PLANNED / FUTURE FEATURES.** None of the features listed in this roadmap are currently implemented in SnapNPay `v2.4.0` unless explicitly noted in the User Guide or Admin Guide.

---

## Priority Legend
- **P0**: Critical / required for next production milestone
- **P1**: High-value operational improvement
- **P2**: Useful enhancement
- **P3**: Optional / long-term innovation

---

## 1. NOW (Immediate Production Readiness & Polish)

| Feature | Category | Why It Matters | User Benefit | Admin Benefit | Complexity | Dependencies | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Guardians of Dreams Production Handover** | Administration | Remove remaining personal developer dependencies | Reliable official workspace access | Company-owned Sheet, Drive, Script, and Support Email | Low | Google Workspace admin access | **P0** |
| **Scheduled Automated Sheet Backups** | Finance / Admin | Protect financial workbook before any manual/repair work | Peace of mind on historical records | Automatic daily/weekly Drive snapshots | Medium | Drive permissions & time-driven trigger | **P0** |
| **Bulk User CSV Import** | Administration | Faster onboarding for larger teams | Immediate access on day one | Upload 20–100 users in one step | Medium | User mapping validation | **P1** |

---

## 2. NEXT (Workflow & Notification Enhancements)

| Feature | Category | Why It Matters | User Benefit | Admin Benefit | Complexity | Dependencies | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Finance Review Queue & Payment Status** | Reimbursement Workflow | Track `Submitted → Approved → Paid` inside portal | Employees see when payout is sent | Finance tracks pending payouts in one view | High | Finance role permissions & Sheet sync | **P1** |
| **Rejection & Resubmission Flow** | Reimbursement Workflow | Clean handling of invalid/incomplete claims | Clear reason & 1-click resubmit | Fewer duplicate entries | Medium | Email templates & Registry state | **P1** |
| **Google Chat / Slack Notifications** | Notifications | Faster response to mismatches and failures | Instant mobile alerts | Immediate ops visibility | Medium | Webhook URLs | **P1** |
| **Pending Claim & Mismatch Reminders** | Notifications | Reduce month-end backlog | Gentle reminder before cutoff | Fewer overdue verifications | Low | Time-driven trigger | **P2** |
| **Reimbursement History Export (CSV/Excel)** | Finance | Easy offline reporting and reconciliation | Personal expense summary download | One-click monthly finance export | Low | Registry pagination API | **P1** |

---

## 3. LATER (Documents, Analytics & Deeper Controls)

| Feature | Category | Why It Matters | User Benefit | Admin Benefit | Complexity | Dependencies | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Stronger OCR & Receipt Auto-Extraction** | Documents | Reduce manual typing and verification effort | Auto-fills date, vendor, amount | Higher match confidence | High | External OCR provider & API key | **P1** |
| **Duplicate Receipt / Claim Detection** | Documents / UX | Prevent accidental double claims | Warns user before submitting twice | Protects finance budget | Medium | File hash & date/amount matching | **P1** |
| **Multi-Level Approval Workflow** | Reimbursement Workflow | Support Manager → Finance sign-off | Transparent approval chain | Configurable approval rules | High | Org hierarchy & role rules | **P2** |
| **Monthly, Project & CCI Finance Dashboards** | Finance | Visibility into spending by CCI/project | Clearer budget guidelines | Instant spend analytics | Medium | Registry aggregation | **P2** |
| **Advance Settlement & Partial Approvals** | Reimbursement Workflow | Handle travel advances and split payouts | Accurate balance tracking | Cleaner accounting | High | Finance ledger schema | **P2** |
| **Offline PWA Draft & Queue** | User Experience | Support field staff in low-network areas | Drafts & bills queue safely offline | Fewer failed mobile uploads | High | Service Worker & IndexedDB | **P2** |

---

## 4. FUTURE / OPTIONAL (Integrations & Assistive AI)

| Feature | Category | Why It Matters | User Benefit | Admin Benefit | Complexity | Dependencies | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Accounting / ERP & Payroll Integrations** | Integrations | Eliminate manual journal re-entry | Faster reimbursements | Automated reconciliation | High | ERP APIs / Microsoft 365 / OneDrive | **P3** |
| **Multilingual Interface** | User Experience | Support regional field teams | Easier form completion | Fewer input errors | Medium | Translation dictionary | **P3** |
| **Recurring Expenses & Smart Suggestions** | User Experience | Speed up repeated monthly claims | One-tap repeat claim | Consistent descriptions | Low | User history | **P3** |
| **Assistive AI: Receipt Understanding & Smart Category Suggestion** | AI *(Assistive Only)* | Speed up categorization and anomaly flagging | Suggested expense type & description | Flags unusual patterns for human review | High | LLM/Vision API & privacy review | **P3** |
| **Assistive AI: Policy & Admin Troubleshooting Assistant** | AI *(Assistive Only)* | Instant answers to policy or error questions | Quick guidance on allowed claims | Faster root-cause diagnosis | Medium | Curated policy docs | **P3** |

> [!CAUTION]
> **AI Governance Rule:** Any future AI capabilities in SnapNPay must remain **strictly assistive** (suggesting categories, extracting receipt fields, or flagging anomalies). AI must **never** independently approve financial claims or modify financial ledger values.
