# SnapNPay — Employee / User Guide

**How to submit and track an expense reimbursement**

| Document Info | Value |
| :--- | :--- |
| **Version** | 2.4.0 |
| **Date** | 2026-12-03 |
| **Application Version** | v2.4.0 (`@14`) |
| **Environment** | DEV / STAGING / PRODUCTION |
| **Last Updated** | 2026-12-03 |

---

## Feature Availability at a Glance

### CURRENTLY AVAILABLE
- Sign in with your official work account
- Submit a new expense claim with up to 5 bill files (images or PDFs, default max 8 MB each)
- Auto-save form drafts in your browser (`Draft saved` / `Draft restored`)
- Upload optional or required GPay / payment proof
- Receive a unique **Reimbursement ID** (for example, `RNP-20261202-B764BB7C`)
- View **My Submissions**, search/filter claims, open uploaded bill links, and retry failed submissions
- Add comments and payment proof when an amount mismatch occurs

### NOT CURRENTLY AVAILABLE / DEPENDS ON CONFIGURATION
- **Automated bill amount reading (OCR)**: Depends on your organization's OCR setting (`MANUAL`, `WEBHOOK`, or `OFF`). When set to `MANUAL` (the default), amount verification is completed manually by your Admin/Finance team.
- **Payment proof requirement**: Optional by default; your organization administrator can make it required when an amount mismatch happens (`REQUIRED_ON_MISMATCH`) or always required.
- **CCI Name / Project / Admin**: Required or optional depending on organization rules.

### FUTURE FEATURES (Not Yet Available)
- Editing an already-synced reimbursement directly from the portal
- Multi-level manager approval queues inside the portal
- Offline submission queue

---

## 1. What is SnapNPay?

**SnapNPay** is the internal expense and reimbursement portal used to submit expense claims, upload bills, and track the status of submitted reimbursements.

---

## 2. What You Can Do

You can:
- Sign in with your official work account
- Submit a new expense claim
- Choose expense categories from organization-managed dropdown lists
- Upload 1 to 5 bill photos or PDFs
- Upload GPay / payment proof when needed
- Enter the exact claimed amount and add comments
- Submit the reimbursement and receive a **Reimbursement ID**
- View your **My Submissions** list and open your uploaded bill links
- See processing and verification statuses
- Provide an explanation and payment proof when an amount mismatch is flagged
- Retry a submission if a temporary upload or save error occurred

---

## 3. Before You Start (Checklist)

Before submitting an expense, make sure you have:

- [ ] Your **official work account** signed in to the browser
- [ ] Your **bill / receipt** ready (clear photo or PDF)
- [ ] Confirmed the bill is **readable** and the total amount is visible
- [ ] The exact **expense amount**
- [ ] The **Type of Expense**
- [ ] The **Location**
- [ ] The **CCI Name** (if applicable)
- [ ] The **Project / Admin** name (if applicable)
- [ ] **Payment proof** (such as a GPay screenshot), if required by your organization

---

## 4. Signing In

1. Open the SnapNPay web link provided by your administrator.
2. Sign in with your **official work Google account**.
3. SnapNPay automatically checks your account against your organization's authorized list.
4. If authorized, the **Expenses** screen opens with your name in the top-right corner.
5. If you see an **Access Denied** message, contact your organization administrator.

> [!NOTE]
> **Why personal Gmail accounts may not work:** SnapNPay only allows official work accounts approved by your organization administrator. If you are signed into a personal Gmail account in your browser, switch to your work account or open an incognito/private window and sign in with your work account.

---

## 5. Step-by-Step: Submitting a New Expense

The **New Reimbursement** form is organized into 6 clear sections:

1. **Open New Expense**: On the main **Expenses** screen, scroll to **New Reimbursement**.
2. **Select Date**: Choose the actual date the expense occurred (defaults to today).
3. **Enter Amount**: Enter the exact amount you are claiming (for example, `250.00`).
4. **Select Type of Expense**: Choose the category from the dropdown list.
5. **Select Location**: Choose where the expense happened.
6. **Select CCI Name** *(if applicable)*: Choose the CCI from the list, or leave as **Optional** if not required.
7. **Select Mode of Transport** *(if applicable)*: Choose how you traveled, or leave as **Optional**.
8. **Select Project / Admin**: Choose your project (if a default project is set for you, it is pre-selected).
9. **Enter Expense Details** *(Section 2)*: Write a short, clear description (for example, `Auto from Home to CCI`).
10. **Upload Bill(s)** *(Section 3)*: Tap **Choose File(s)** or **Take Photo** (on mobile) to attach your receipt(s). Wait for the file preview to appear.
11. **Add Payment Proof** *(Section 4, if applicable)*: Attach your GPay or payment screenshot if required.
12. **Add Comments** *(Section 5, optional)*: Add any extra context for your Finance/Admin reviewer.
13. **Submit Reimbursement** *(Section 6)*: Tap **Submit Reimbursement** and wait for the progress checklist (**Validate → Upload bill → Save to Sheet → Done**) to finish.

> [!TIP]
> **Auto-Saved Drafts:** As you fill in the form, SnapNPay automatically saves a draft in your browser (`Draft saved`). If you accidentally close the tab before submitting, your entries are restored next time you open the page.

---

## 6. Field Explanations

| Field | What it means | What to enter | Required? |
| :--- | :--- | :--- | :--- |
| **Date** | Date the expense happened | Select the actual expense date | Yes |
| **Amount** | Amount claimed | Enter exact amount (e.g. in INR) | Yes |
| **Type of Expense** | Category of expense | Choose from the dropdown list | Yes |
| **Location** | Where the expense occurred | Choose the appropriate location | Yes |
| **CCI Name** | Child Care Institution name | Choose if applicable | As configured |
| **Mode of Transport** | Travel method used | Choose if applicable (e.g. Auto, Bus) | No |
| **Project / Admin** | Project or department code | Choose from the list | As configured |
| **Expense Details** | Short description of expense | Example: `Travel from home to CCI` | Yes |
| **Bill(s)** | Receipt, invoice, or bill | Upload clear image or PDF (1–5 files) | Yes |
| **GPay / Payment Proof** | Proof of digital payment | Upload screenshot or PDF | As configured |
| **Comments** | Additional explanation | Helpful context for reviewers | Optional |

---

## 7. Bill Upload Guide

- **Supported file types** *(default configuration)*: `JPEG`, `PNG`, `WEBP` images, and `PDF` documents. *(Your organization administrator controls allowed file types and maximum size — default is **8 MB per file**, up to **5 files** per submission.)*
- **How to upload**:
  1. Click **Choose File(s)** (or **Take Photo** on a phone camera).
  2. Confirm the file preview and file size appear below the upload box.
  3. If you uploaded the wrong file, click **Remove** and attach the correct file.
- **Tips for a good bill photo**:
  - Make sure all four corners of the receipt are visible (not cut off).
  - Check that the **date** and **total amount** are sharp and readable.
  - Avoid glare, shadows, or blurry photos.

---

## 8. Amount Check & Mismatches

Depending on your organization's configuration, SnapNPay compares the **amount you entered** against the **bill amount**:

- **If they match**: Normal processing continues and your claim is marked **Synced**.
- **If they differ (Amount Mismatch)**: The claim is flagged as **Mismatch** (`NEEDS_JUSTIFICATION`). You will be asked to enter a short explanation and, if required by policy, attach payment proof (such as a GPay screenshot).
- **Manual Verification Mode**: *Amount verification may currently be completed manually.* When OCR is set to `MANUAL`, your claim is saved with **Pending** amount check so your Admin/Finance reviewer can verify the bill amount directly.

---

## 9. What Happens After You Click Submit?

1. **Validate**: SnapNPay checks that all required fields and file types/sizes are valid.
2. **Upload bill**: Your bill file(s) and optional payment proof are uploaded securely to your organization's Drive folder.
3. **Reimbursement ID generated**: A unique ID (for example, `RNP-20261202-B764BB7C`) is created.
4. **Save to Sheet**: Your expense row is safely added to your reimbursement record.
5. **Status updated & Notification**: Your submission appears under **My Submissions**, and confirmation emails may be sent based on organization rules.

> [!IMPORTANT]
> **Keep Your Reimbursement ID:** Always save or note your Reimbursement ID (e.g., `RNP-20261202-B764BB7C`). Your Admin or Finance team will ask for it if you need support.

---

## 10. My Submissions & Status Meanings

Scroll down to **My Submissions** to track your recent claims. You can **Search** by ID, location, type, or details, **Filter by Status**, click **Details** to expand full fields, or click **Bill** / **GPay** to open your uploaded files.

| Status Badge | What it means in simple words | What you should do |
| :--- | :--- | :--- |
| **Processing** | Your claim is currently being uploaded and saved. | Wait a few seconds for it to finish. |
| **Pending** | Amount verification is waiting for review. | No action needed unless asked. |
| **Match** | Your entered amount matches the verified bill amount. | No action needed. |
| **Synced** | Your claim is saved and synced to the reimbursement sheet. | Keep your Reimbursement ID for reference. |
| **Mismatch** | The entered amount differs from the bill amount. | Add a clear comment and payment proof if asked, then submit justification. |
| **Failed** | A temporary problem prevented the claim from saving. | Click **Retry** on the claim, or contact Admin with your Reimbursement ID. |
| **Email Retry** | Your claim was saved, but the confirmation email failed to send. | Your financial record is safe; you can click **Retry** to resend the email. |

---

## 11. What To Do If Something Goes Wrong

| Problem | What it means | What to do |
| :--- | :--- | :--- |
| **Cannot sign in / Access denied** | Your account is not yet active or not on the approved work domain. | Switch to your official work account, or contact your Admin to be added. |
| **Bill upload failed** | File is too large, unsupported format, or internet connection dropped. | Check file size (default max 8 MB) and format (JPG/PNG/WEBP/PDF), then try again. |
| **Amount mismatch** | Entered amount and bill amount do not match. | Review your entered amount, add a clear comment, and attach payment proof. |
| **Submission failed** | A temporary system issue stopped saving. | Click **Retry** on the failed entry in **My Submissions**, and keep the Reimbursement ID. |
| **Dropdown option missing** | The expense type, location, or project is not in the list yet. | Contact your Admin — Admins can add new dropdown options without code changes. |

---

## 12. Best Practices

- Submit accurate dates, amounts, and clear descriptions.
- Upload sharp, readable bills with the total visible.
- Do **not** submit the same expense twice — check **My Submissions** first if you are unsure.
- Double-check your amount before clicking **Submit Reimbursement**.
- Always keep your **Reimbursement ID**.
- Explain any amount mismatches clearly in **Comments**.

---

## 13. Frequently Asked Questions (FAQ)

**Why can't I sign in?**
Only authorized work accounts can open SnapNPay. Personal Gmail accounts are blocked by default. Contact your Admin to verify your email is active.

**What file types can I upload?**
By default, `JPG`, `PNG`, `WEBP`, and `PDF` files up to `8 MB` each (up to `5` files per claim). *Your organization administrator controls this setting.*

**Can I submit more than one expense?**
Yes. After one claim finishes, the form resets so you can submit your next expense.

**What happens if my amount is different from my bill?**
If automated verification detects a difference, the claim is marked **Mismatch** (`NEEDS_JUSTIFICATION`) and asks for your explanation and payment proof. *Your organization administrator controls this setting.*

**Can I edit a submitted claim?**
Yes, **before Admin approval**! While a claim is `Check: PENDING` or flagged (`NEEDS_JUSTIFICATION` / `MISMATCH`), open **My Submissions** and tap **Edit & Resubmit** to update any field. Once Admin approves (`Check: MATCH`), editing is locked for employees.

**Where is my bill stored?**
Your bills are saved securely in your organization's Google Drive folder mapped to your account. You can open them anytime using the **Bill** link in **My Submissions**.

**How can I find my Reimbursement ID?**
It appears in the confirmation banner right after you submit, and is always shown at the top of each entry in **My Submissions**.

**Why does my reimbursement show Pending?**
When amount verification is set to **Manual Review** (`MANUAL`), your claim is saved to the sheet and waits for your Finance/Admin team to verify the bill amount.

**What should I do if submission fails?**
Look for the entry under **My Submissions** and click **Retry**. Do not create a duplicate claim unless advised by your Admin.
