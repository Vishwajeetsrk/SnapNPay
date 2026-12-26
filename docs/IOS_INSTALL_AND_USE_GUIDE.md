# SnapNPay iOS App — Complete Build, Install & Usage Guide

---

## 1. Important Truth About `xtool` on Windows / WSL vs SnapNPay

`xtool` (`https://github.com/xtool-org/xtool`) **cannot build SnapNPay's iOS app on Windows/WSL**.

- **Why:** `xtool` only builds pure **Swift Package Manager (`Package.swift` / `xtool.yml`)** apps. SnapNPay (`mobile/`) is a **Bare React Native 0.76.9** app requiring **CocoaPods** (`mobile/ios/Podfile`), **XcodeGen** (`mobile/ios/project.yml`), **Objective-C++** (`AppDelegate.mm`), **Hermes**, and native Firebase/Google Sign-In CocoaPods frameworks.
- **On this Windows machine (`wsl -l -v`):** Only `docker-desktop (Stopped, WSL 2)` is present — no Ubuntu WSL distro, no Linux Swift 6.4+ toolchain, and no `usbipd` / `usbmuxd` are installed.
- **Do NOT waste time setting up `xtool` for SnapNPay.** Use **GitHub Actions Cloud macOS (`macos-latest`)** instead — it already builds the full iOS Xcode + CocoaPods binary cleanly on every push to `main`!

> **If you still want `xtool` later for separate native Swift-only apps**, install Ubuntu 24.04 on WSL2 + `usbipd` in elevated PowerShell, install Swift 6.4+ (`swift.org/install/linux`) + `usbmuxd` + `libimobiledevice-utils` inside Ubuntu, provide an official Apple Xcode `.xip` SDK, and run `curl -fsSL https://xtool.sh/install.sh | bash && xtool setup`.

---

## 2. What GitHub Actions Builds Automatically

Every push to `main` runs [`.github/workflows/ci-and-ios.yml`](../.github/workflows/ci-and-ios.yml), which produces **two** downloadable artifacts:

1. **`SnapNPay-iOS-Device-Unsigned-IPA`** (`SnapNPay-iOS-unsigned.ipa`)
   - Built with `-sdk iphoneos` (`arm64` real-device binary).
   - **Use this one** to install onto a **physical iPhone / iPad** from Windows (using Sideloadly or AltStore) or re-sign on a Mac / TestFlight.
2. **`SnapNPay-iOS-Simulator-App`** (`SnapNPay.app`)
   - Built with `-sdk iphonesimulator`.
   - **Simulator only** (runs inside macOS Xcode Simulator; **cannot** be installed onto a physical iPhone).

---

## 3. Prerequisites Before Installing on iPhone

### A. One-Time GitHub Repository Configuration
Go to your GitHub repo **Settings → Secrets and variables → Actions**:
- **Variables (Recommended):**
  - `SNAPNPAY_GOOGLE_WEB_CLIENT_ID` = `<your-web-client-id>.apps.googleusercontent.com`
  - `SNAPNPAY_GOOGLE_IOS_CLIENT_ID` = `465799364385-up7f9lah33d92p64ht63a2k2vpbvttfu.apps.googleusercontent.com`
  *(Even if these variables are left unset, the v3.4.14+ iOS app automatically fetches `googleClientId` at runtime from `https://websnapnpay.vercel.app/api/auth/config` and reads `GIDClientID` from `Info.plist`.)*
- **Secret (Optional override):**
  - `IOS_GOOGLE_SERVICE_PLIST_B64` = base64 of `GoogleService-Info.plist` (the repo already includes `mobile/ios/SnapNPay/GoogleService-Info.plist` for `org.godreams.snapnpay`).

### B. Windows PC Software (No Mac Needed)
1. **iTunes (Apple Desktop version — NOT Microsoft Store version)** or **Apple Devices** driver so Windows recognizes your iPhone over USB.
2. **Sideloadly** (`https://sideloadly.io/`) **OR** **AltStore Server** (`https://altstore.io/`).
3. An **Apple ID** (free Apple ID works for personal/testing sideloading with a 7-day refresh cycle; paid Apple Developer Program `$99/year` removes the 7-day limit and enables TestFlight).

### C. iPhone Settings (iOS 16+)
1. Plug your iPhone into your Windows PC with a USB cable and tap **Trust This Computer** (enter passcode).
2. Enable **Developer Mode**:
   - Open **Settings → Privacy & Security → Developer Mode → Toggle ON**
   - Restart the iPhone when prompted and confirm **Turn On**.
   *(If Developer Mode isn't visible yet, start Sideloadly once or connect to Xcode/AltStore first and it will appear.)*

---

## 4. Step-by-Step: Install SnapNPay on Your iPhone from Windows

### Method 1: Free Personal Install Using Sideloadly (Recommended on Windows)
1. Open `https://github.com/Vishwajeetsrk/SnapNPay/actions` in your browser.
2. Click the latest green **`SnapNPay CI & iOS Cloud Build`** run on `main`.
3. Under **Artifacts**, download **`SnapNPay-iOS-Device-Unsigned-IPA`** and unzip it to get **`SnapNPay-iOS-unsigned.ipa`**.
4. Open **Sideloadly** on Windows:
   - **iDevice:** confirm your connected iPhone appears in the dropdown.
   - **Apple ID:** enter your Apple ID email.
   - Drag and drop **`SnapNPay-iOS-unsigned.ipa`** into the IPA box.
   - Click **Start** and enter your Apple ID password / 2FA code when prompted.
5. Wait ~30–60 seconds until Sideloadly displays **`Done`**.
6. On your iPhone, **before opening SnapNPay**:
   - Go to **Settings → General → VPN & Device Management**.
   - Tap your Apple ID under **Developer App → Trust `<your Apple ID>` → Trust**.
7. Open **SnapNPay** from your Home Screen!

> **Note on Free Apple ID expiry:** Apps signed with a free Apple ID work for **7 days**. Simply re-connect your iPhone to Windows (or enable Wi-Fi refresh in Sideloadly/AltServer) and click Start again — your offline drafts/SQLite cache stay intact as long as you don't delete the app first.

---

### Method 2: Paid Apple Developer / Team TestFlight Distribution (macOS)
For distributing SnapNPay to your entire **Guardians of Dreams** staff on iPhones without USB cables or 7-day re-signing:
1. On a Mac with Xcode 16+ signed into your Apple Developer Team (`$99/yr`):
   ```bash
   git clone https://github.com/Vishwajeetsrk/SnapNPay.git
   cd SnapNPay
   npm --prefix mobile ci
   brew install xcodegen   # one time
   cd mobile/ios
   xcodegen generate
   pod install --repo-update
   open SnapNPay.xcworkspace
   ```
2. In Xcode → select **SnapNPay** target → **Signing & Capabilities**:
   - Enable **Automatically manage signing**, choose your **Team**, and verify Bundle Identifier **`org.godreams.snapnpay`** (or your org's unique bundle ID).
3. Ensure **Push Notifications** capability is enabled (upload your **APNs `.p8` Auth Key** in **Firebase Console → Project Settings → Cloud Messaging → Apple app configuration** for real-time iOS alerts).
4. Set destination to **Any iOS Device (arm64)** → **Product → Archive** → **Distribute App → TestFlight & App Store Connect**.
5. Staff install Apple's free **TestFlight** app and tap your invite link (auto-updates silently, valid 90 days per build).

---

## 5. How to Use SnapNPay on iPhone / iPad

1. **Sign In (Authorized Staff Only):**
   - **Work Email & Password** (Firebase Auth) or tap **Continue with Google**.
   - Admin must add your email under **Web Admin → Users** first (otherwise login returns `403 Access Denied`).
2. **Home Dashboard:**
   - View **Total Submissions**, **Pending Check**, **Approved (Matched)**, and **Mismatch** counts synced live with Google Sheets.
3. **Submit a New Expense (`+ New` tab — 11 quick steps):**
   - Select **Date** (`DD-MM-YYYY` / dark-glass Calendar), **Type of Expense**, **Location**, **CCI Name**, **Mode of Transport**, **Expense Details**, attach **Bills** (up to 5 photos/PDFs from Camera or Files/Photos), **Amount (INR)**, optional **Comments + Comment Photo**, **Project/Admin**, and tap **Submit**.
   - Works **offline** too (saves encrypted queue in local SQLite and syncs automatically when back online).
4. **Submissions & Edit Before Approval:**
   - Tap any claim in **Submissions** to view Bill/Comment thumbnails, Row number, and Google Sheet/Drive links.
   - While **Pending Check** or **Mismatch**, tap **Edit & Resubmit** to update fields (syncs straight to your Google Sheet row!).
   - Once **Admin approves (`Approved ✓`)**, edits are locked to protect reconciled records.
5. **Alerts & Profile:**
   - **Alerts** shows submission sync confirmations, Admin approval updates, and Mismatch notices needing justification.
   - **Profile** displays your mapped Google Sheet tab, Drive folder link, and Sign Out / Password Reset options.

---

## 6. iOS Troubleshooting

| Problem | Cause & Fix |
|---|---|
| Sideloadly fails with *"Developer Mode Required"* | Enable **Settings → Privacy & Security → Developer Mode** on iPhone (iOS 16+) and reboot. |
| App crashes immediately on tap | Go to **Settings → General → VPN & Device Management** on iPhone and tap **Trust** on your Apple ID certificate. |
| `SNP-OAUTH-001` or Google Sign-In doesn't return | Verify `GIDClientID` + `REVERSED_CLIENT_ID` URL scheme in `Info.plist` match `GoogleService-Info.plist`, and ensure `SNAPNPAY_API_URL` (`https://websnapnpay.vercel.app`) is reachable so `/api/auth/config` returns `googleClientId`. |
| Push notifications not arriving on iOS | Free Apple ID sideloading does **not** grant Apple Push Notifications (`aps-environment`). Use a paid Apple Developer account + upload your APNs `.p8` key to Firebase Console. |
| iOS build failed on macOS (`C++20 consteval` in `fmt`) | Already fixed in `mobile/ios/Podfile` (`FMT_USE_CONSTEVAL=0`) and `mobile/ios/project.yml` (deployment target unified to iOS `16.0`). |
