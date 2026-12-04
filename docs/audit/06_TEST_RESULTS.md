# 06 — Test Results

## Automated Test Suite (`npm run verify`)
- **Syntax & JSON Lint (`node scripts/check-syntax.js`)**: `22 / 22` files `OK` (`0` failed)
- **Automated Unit & Harness Integration Tests (`node --test tests/*.test.js`)**:
  - **Tests Run**: `36`
  - **Passed**: `36`
  - **Failed**: `0`
  - **Skipped**: `0`
  - **Duration**: `1139.52 ms`

## Live Integration / UI Browser Matrix
- **Live Google Sheet / Drive / Gmail end-to-end execution**: Not executed in this automated run (requires interactive browser OAuth session on the live Web App URL).
- **Live Mobile Viewport Browser Matrix (`320px`–`1280px`)**: CSS breakpoints and responsive layout verified by code inspection and HTML/JS syntax check; interactive browser rendering not executed in this turn.
