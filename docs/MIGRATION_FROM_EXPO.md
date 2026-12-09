# Migration Guide: Expo Managed Runtime to Bare React Native

## Why SnapNPay Left the Expo Runtime

Previous development builds relied on `expo-dev-client` and `.expo/.virtual-metro-entry`, which caused Android devices to abort at launch trying to reach a PC Metro bundler over LAN (`192.168.x.x:8081`). Production financial applications must bundle their JavaScript cleanly inside the native binary and must never ship a runtime dependency on Expo Go, Expo Dev Launcher, EAS updates, or a developer computer.

## Dependency Inventory & Replacements

| Removed Expo Dependency | Purpose | Bare React Native Replacement | Status |
| :--- | :--- | :--- | :--- |
| `expo` / `expo-constants` | Runtime bootstrapping | Bare RN `0.76.9` (`index.js`, `@react-native/babel-preset`) | Replaced |
| `expo-router` | File-based screen navigation | `@react-navigation/native`, `native-stack`, `bottom-tabs` | Replaced |
| `expo-dev-client` | Custom dev launcher client | Standard React Native CLI Debug/Release variants | Removed |
| `expo-secure-store` | Keychain / Keystore JWT | `react-native-keychain` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) | Replaced |
| `expo-image-picker` | Camera & gallery capture | `react-native-image-crop-picker` (crop + rotate + compress) | Replaced |
| `expo-document-picker` | PDF / Document chooser | `@react-native-documents/picker` (`keepLocalCopy`) | Replaced |
| `expo-file-system` | Read local receipt bytes | `react-native-fs` | Replaced |
| `expo-notifications` | Push tokens & listeners | `@react-native-firebase/messaging` (FCM) | Replaced |
| `@expo/vector-icons` | Vector Ionicons | `react-native-vector-icons/Ionicons` + `fonts.gradle` | Replaced |
| AsyncStorage offline queue | Offline claim drafts/queue | `react-native-sqlite-storage` + `@react-native-community/netinfo` | Upgraded |

## Native Entry Changes

- `mobile/index.js` registers `'SnapNPay'` directly with `AppRegistry`.
- `mobile/android/app/src/main/java/org/godreams/snapnpay/MainApplication.kt` removed `expo.modules.*` wrappers and points `getJSMainModuleName()` to `"index"`.
- `mobile/android/app/src/main/java/org/godreams/snapnpay/MainActivity.kt` removed `ReactActivityDelegateWrapper` and sets `getMainComponentName()` to `"SnapNPay"`.
- `mobile/android/app/build.gradle` compiles JavaScript directly via `react-native bundle` into the release APK (`index.android.bundle`).
