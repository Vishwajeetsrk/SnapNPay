<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/logo-dark.svg">
  <img alt="SnapNPay — Guardians of Dreams" src="./assets/brand/logo-light.svg" width="520" height="137">
</picture>

<p>
  <strong>Lived experience. Leading the future.</strong><br>
  Zero-overwrite expense &amp; reimbursement platform across <strong>Google Workspace</strong> (Apps Script, Sheets, Drive, Gmail), <strong>Node.js/TypeScript API</strong>, and <strong>Android &amp; iOS Mobile Apps</strong>.
</p>

<p>
  <a href="https://github.com/Vishwajeetsrk/SnapNPay/releases/tag/v1.0.1"><img src="https://img.shields.io/badge/Release-v1.0.1-347A3D?style=for-the-badge&logo=github" alt="Release v1.0.1"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-245F30?style=for-the-badge" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Google_Apps_Script-V8_Web_Portal-34A853?style=for-the-badge&logo=google&logoColor=white" alt="Google Apps Script V8">
  <img src="https://img.shields.io/badge/Expo_SDK_52-Android_%26_iOS-174422?style=for-the-badge&logo=expo&logoColor=white" alt="Expo React Native">
  <img src="https://img.shields.io/badge/Firebase-Auth_%26_OIDC-FFCA28?style=for-the-badge&logo=firebase&logoColor=black" alt="Firebase Auth">
  <img src="https://img.shields.io/badge/Node.js_26.x-TypeScript_API-245F30?style=for-the-badge&logo=typescript&logoColor=white" alt="Node.js 26.x TypeScript Backend">
</p>

<p>
  <a href="#installers--app-binaries">Installers</a> •
  <a href="#quick-start-how-to-run">How to Run</a> •
  <a href="#how-to-build-android--ios">How to Build</a> •
  <a href="#how-it-works">Architecture</a> •
  <a href="#features--admin-controls">Features</a> •
  <a href="#complete-documentation-index">Docs</a>
</p>

</div>

---

## Installers & App Binaries

| Platform | Installer / Binary Location | Description & Installation |
| :--- | :--- | :--- |
| 🤖 **Android (Local APK)** | `mobile/android/app/build/outputs/apk/debug/app-debug.apk` | **Local Debug APK** compiled natively via Gradle for package `org.godreams.snapnpay`.<br>Install directly via USB:<br>`& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "mobile/android/app/build/outputs/apk/debug/app-debug.apk"` |
| 🤖 **Android (EAS Cloud)** | Generated via `npx eas build --platform android` | **EAS Development / Production APK / AAB** generated on Expo Cloud for `org.godreams.snapnpay`. |
| 🍎 **iOS (EAS Cloud)** | Generated via `npx eas build --platform ios` | **EAS Development Build (.ipa / Ad-Hoc / TestFlight)** for `org.godreams.snapnpay`. |
| 🍎 **iOS (Local macOS)** | `mobile/ios/SnapNPay.xcworkspace` | **Xcode Workspace** for local iOS simulator or physical device debugging on macOS. |

---

## Quick Start: How to Run

### 1. Prerequisites
- **Node.js**: v18.0.0 or higher
- **JDK**: JDK 17 (recommended for React Native Gradle builds)
- **Android Platform-Tools**: `adb` installed and on system PATH
- **Expo CLI / EAS CLI**: `npm install -g eas-cli`

### 2. Environment & Firebase Setup
1. **Backend Environment**: Copy `backend/.env.example` to `backend/.env`
   ```env
   PORT=4000
   ENVIRONMENT=DEV
   ALLOWED_DOMAINS=godreams.org,gmail.com
   GOOGLE_CLIENT_ID=465799364385-mf2h2k57toak6u1qjlfsbtn5m9s21c5c.apps.googleusercontent.com,465799364385-up7f9lah33d92p64ht63a2k2vpbvttfu.apps.googleusercontent.com
   FIREBASE_PROJECT_ID=snapnpay-30e78
   FIREBASE_CLIENT_EMAIL=firebase-adminsdk-fbsvc@snapnpay-30e78.iam.gserviceaccount.com
   DB_DRIVER=memory
   ```
2. **Mobile Environment**: Copy `mobile/.env.example` to `mobile/.env`
   ```env
   EXPO_PUBLIC_ENVIRONMENT=DEV
   EXPO_PUBLIC_API_URL=http://localhost:4000
   EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=465799364385-mf2h2k57toak6u1qjlfsbtn5m9s21c5c.apps.googleusercontent.com
   EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=465799364385-mf2h2k57toak6u1qjlfsbtn5m9s21c5c.apps.googleusercontent.com
   EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=465799364385-up7f9lah33d92p64ht63a2k2vpbvttfu.apps.googleusercontent.com
   ```
3. **Firebase Credentials**: Ensure `google-services.json` and `GoogleService-Info.plist` are placed inside `mobile/`.

---

### 3. Running Backend & Mobile App (USB / Local Dev)

#### Step 1: Start Node.js Backend API (Port 4000)
```powershell
npm --prefix backend run dev
```

#### Step 2: Configure ADB Reverse USB Tunneling (Android)
Connect your Android phone via USB with USB Debugging enabled, then run:
```powershell
adb reverse tcp:8081 tcp:8081
adb reverse tcp:4000 tcp:4000
```

#### Step 3: Start Metro Dev Server (Port 8081)
```powershell
cd mobile
npx expo start --dev-client --clear --port 8081
```

#### Step 4: Open App on Mobile Device
- **On Android Phone / Emulator**: Open the installed **SnapNPay** app or enter `http://localhost:8081` in Expo Dev Launcher.
- **Auto Launch via ADB**:
  ```powershell
  adb shell am start -n org.godreams.snapnpay/.MainActivity -a android.intent.action.VIEW -d "exp+snapnpay-mobile://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081"
  ```

---

## How to Build Android & iOS

### 🤖 1. Build Android Local APK
To build the native Android APK on your Windows or Linux PC:
```powershell
# Set JAVA_HOME to JDK 17
$env:JAVA_HOME = "C:\Users\Vishwajeet\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2"
cd mobile/android
.\gradlew assembleDebug

# Install APK onto USB-connected Android phone/emulator:
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "app/build/outputs/apk/debug/app-debug.apk"
```
*Output APK Location:* `mobile/android/app/build/outputs/apk/debug/app-debug.apk`

### 🤖 2. Build Android via EAS Cloud
```powershell
cd mobile
npx eas-cli build --platform android --profile development
```

---

### 🍎 3. Build iOS via EAS Cloud (Windows / Linux)
Because iOS builds require macOS, use EAS Cloud Build for Windows:
```powershell
cd mobile
npx eas-cli build --platform ios --profile development
```

### 🍎 4. Build iOS Locally (macOS)
```powershell
cd mobile
npx expo run:ios
```

---

## Testing & Verification

Run all test suites before deploying:

```powershell
# 1. Backend API Unit Tests
npm --prefix backend test

# 2. Mobile React Native Unit Tests
npm --prefix mobile test

# 3. Expo Project Health Check
cd mobile
npx expo-doctor
```

---

## How It Works

```mermaid
flowchart LR
  subgraph Clients["1. Clients (Web & Mobile)"]
    WEB["Google Workspace Web Portal\n(web/Index.html)"]
    AND["Android App\n(org.godreams.snapnpay)"]
    IOS["iOS App\n(org.godreams.snapnpay)"]
  end

  subgraph Security["2. Auth & Bridge Layer"]
    FIREBASE["Firebase Authentication\n(snapnpay-30e78)"]
    API["Node.js + TypeScript REST API\n(backend/src/app.ts)"]
    BRIDGE["HMAC-SHA256 Signed Bridge\n(apps-script/bridge.gs)"]
  end

  subgraph Core["3. Google Workspace Engine"]
    DRIVE["Google Drive\nEmployee Bill Folders"]
    SHEET["Zero-Overwrite Writer\n(app/SheetWriter.gs + SheetService.gs)"]
    REG["SnapNPay_Registry & Audit\n+ Annual Archive"]
    MAIL["Branded HTML Gmail Alerts\n(app/GmailService.gs)"]
  end

  WEB & AND & IOS --> FIREBASE --> API --> BRIDGE --> DRIVE
  DRIVE --> SHEET --> REG --> MAIL
```

---

## Features & Admin Controls

### Employee Experience
- **Guided Submission Flow**: Expense Info, Details, Multi-Bill Upload, Comments, Summary Review, and Single-RPC Submit.
- **Direct Excel & Drive Access**: Header buttons open **Open My Excel / Sheet**, **Open My Drive Folder**, **View Bill**, and **View Attachment**.
- **Transparent Failure Recovery**: Failed entries retain uploaded bills safely in Drive, display error codes, and support 1-click **Retry** without creating duplicate rows or IDs.

### Admin Control Center
- **Branding & Multi-Format Logo Cropper**: Custom primary/secondary colors, Guardians of Dreams fallback icon, SVG/PNG logo upload.
- **Entries & 1-Click Auto-Fix**: Compares `SnapNPay_Registry` against actual Sheet row tags (`[SnapNPay RNP-...]`), flags conflicts, and lets Admins click **Fix Automatically** to detach stale mappings and re-sync cleanly into free rows.
- **Users, Tabs & Drive Folders**: Create/map employee tabs from templates, create Drive folders, and run mapping diagnostics (`adminCheckMappings`).
- **Annual Registry Archive**: Preview and safely archive completed `SYNCED` rows older than a financial-year cutoff into `SnapNPay_Registry_Archive`.

---

## 100% Independent Production Cloud Deployment Plan (Solving SNP-NET-002)

To run your app **completely independently** anywhere (on 4G/5G mobile data, offline, or Wi-Fi) without needing your PC or local server running (`http://192.168.1.136:4000` timing out):

### Step 1: Deploy Backend to Vercel (FREE)
1. Push your `backend/` folder to GitHub.
2. Import the project into [Vercel](https://vercel.com) (Root directory: `backend`).
3. Add Environment Variables in Vercel Dashboard:
   - `JWT_SECRET`
   - `BRIDGE_SHARED_SECRET`
   - `FIREBASE_PROJECT_ID=snapnpay-30e78`
   - `FIREBASE_CLIENT_EMAIL=firebase-adminsdk-fbsvc@snapnpay-30e78.iam.gserviceaccount.com`
   - `APPS_SCRIPT_BRIDGE_URL=https://script.google.com/macros/s/.../exec`
4. Deploy! Vercel gives you a live production URL: `https://snapnpay.vercel.app`.

### Step 2: Configure Mobile for Cloud Production (`mobile/.env`)
Update `mobile/.env` to point to your live Vercel backend:
```env
EXPO_PUBLIC_ENVIRONMENT=PRODUCTION
EXPO_PUBLIC_API_URL=https://snapnpay.vercel.app
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=465799364385-mf2h2k57toak6u1qjlfsbtn5m9s21c5c.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=465799364385-mf2h2k57toak6u1qjlfsbtn5m9s21c5c.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=465799364385-up7f9lah33d92p64ht63a2k2vpbvttfu.apps.googleusercontent.com
```

### Step 3: Build & Install Standalone App
Once configured with a live cloud backend, build the standalone APK or IPA. The mobile app will communicate directly with Vercel + Firebase + Google Workspace from anywhere in the world!

---

<div align="center">
  <img src="./assets/brand/guardians-logo.png" alt="Guardians of Dreams" width="42"><br>
  <strong>Guardians of Dreams</strong> • <a href="https://godreams.org/">godreams.org</a><br>
  <sub>Built with <a href="./LICENSE">MIT License</a> • Brand palette: <code>#347A3D</code> / <code>#245F30</code> / <code>#174422</code> / <code>#FFFCF8</code></sub>
</div>
