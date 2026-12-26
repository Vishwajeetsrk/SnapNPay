# SnapNPay Mobile App Setup (Bare React Native CLI — Android & iOS)

## Prerequisites

- **Node.js `>=20`** (`v26.14.0` tested)
- **Android Studio + JDK 17** (`eclipse_adoptium-17-amd64-windows.2` configured in `mobile/android/gradle.properties`)
- **Android SDK** (`platform-tools`, `build-tools 35.0.0`, `platforms/android-35`)
- **iOS (macOS only):** Xcode 16+, CocoaPods (`gem install cocoapods`)

## Firebase & Google Credentials (Not Committed)

1. Place `google-services.json` into `mobile/android/app/google-services.json` (and copy to `mobile/google-services.json`).
2. Place `GoogleService-Info.plist` inside `mobile/ios/SnapNPay/GoogleService-Info.plist`.
3. Create `mobile/.env` from `mobile/.env.example`:
   ```env
   SNAPNPAY_ENVIRONMENT=PRODUCTION
   SNAPNPAY_API_URL=https://websnapnpay.vercel.app
   SNAPNPAY_GOOGLE_WEB_CLIENT_ID=<web-client-id>.apps.googleusercontent.com
   SNAPNPAY_GOOGLE_IOS_CLIENT_ID=<ios-client-id>.apps.googleusercontent.com
   ```

## Local Development Run

```bash
# Terminal 1: Start Backend API (port 4000)
npm --prefix backend run dev

# Terminal 2: Start Metro build bundler (development only)
npm --prefix mobile start

# Terminal 3: Build & Launch Android Debug app
npm --prefix mobile run android

# On macOS iOS Simulator:
cd mobile/ios && pod install && cd ../..
npm --prefix mobile run ios
```

> **Android Emulator Networking:** `10.0.2.2:4000` maps to your host machine's port `4000`, or run `adb reverse tcp:4000 tcp:4000`.
> **Physical Android Device:** Use `adb reverse tcp:4000 tcp:4000` over USB OR set `SNAPNPAY_API_URL=http://<PC_LAN_IP>:4000` inside `mobile/.env` for DEV ONLY.

## Production Release Builds (No Metro / No Expo Runtime)

### Android APK / AAB

Configure signing environment variables (never commit `.jks` keystores):
```powershell
$env:SNAPNPAY_UPLOAD_STORE_FILE="C:\path\to\snapnpay-release.jks"
$env:SNAPNPAY_UPLOAD_STORE_PASSWORD="<store-password>"
$env:SNAPNPAY_UPLOAD_KEY_ALIAS="<key-alias>"
$env:SNAPNPAY_UPLOAD_KEY_PASSWORD="<key-password>"

cd mobile\android
.\gradlew.bat assembleRelease
# Output APK: mobile/android/app/build/outputs/apk/release/app-release.apk
# Or AAB: .\gradlew.bat bundleRelease
```

### iOS Archive / Cloud Device IPA Build (macOS or GitHub Actions)

See [`docs/IOS_INSTALL_AND_USE_GUIDE.md`](./IOS_INSTALL_AND_USE_GUIDE.md) for the complete Windows iPhone sideloading (Sideloadly/AltStore), TestFlight, and `xtool` notes.

`mobile/ios/project.yml` generates `SnapNPay.xcodeproj` via **XcodeGen**, or triggers automatically on GitHub Actions (`macos-latest`) via [ci-and-ios.yml](../.github/workflows/ci-and-ios.yml) (producing both `SnapNPay-iOS-Simulator-App` and `SnapNPay-iOS-Device-Unsigned-IPA`):

```bash
npm --prefix mobile run bundle:ios
cd mobile/ios
brew install xcodegen   # once on macOS
xcodegen generate
pod install
xcodebuild -workspace SnapNPay.xcworkspace -scheme SnapNPay -configuration Release -archivePath build/SnapNPay.xcarchive archive
```
