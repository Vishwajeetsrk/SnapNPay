# SnapNPay AI Operations Center — Tool Registry & Capabilities

The AI Operations Agent executes operations through a strictly scoped, permissioned Tool Registry.

---

## Tool Categories & Permissions

### 1. Workspace Tools (`workspace.*`)
- `workspace.search_sheet`: Search financial workbooks and employee tabs.
- `workspace.inspect_workbook`: Read sheet structures, formulas, and headers.
- `workspace.search_drive`: Locate receipt and payment proof files in Google Drive.
- `workspace.read_email`: Search Gmail notifications and thread statuses.

### 2. Codebase & Repository Tools (`code.*` / `git.*`)
- `code.search`: Perform semantic code search across TypeScript, Kotlin, Swift, and Apps Script.
- `code.read`: Read source files and configuration templates.
- `code.test`: Execute unit and integration verification test suites.
- `git.status`: Inspect repository state, branch details, and commit diffs.

### 3. Backend & Infrastructure Tools (`backend.*` / `deployment.*`)
- `backend.health`: Check deep health status across Node API, Apps Script Bridge, and Google Workspace.
- `backend.inspect_logs`: Analyze application error logs and request traces.
- `deployment.inspect`: Verify Vercel serverless and Cloudflare Workers deployment states.
