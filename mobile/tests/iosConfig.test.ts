import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');

test('iOS project.yml, Podfile, Info.plist, and GoogleService-Info.plist align cleanly', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8')) as { version: string };
  const projectYml = fs.readFileSync(path.join(mobileRoot, 'ios', 'project.yml'), 'utf8');
  const podfile = fs.readFileSync(path.join(mobileRoot, 'ios', 'Podfile'), 'utf8');
  const infoPlist = fs.readFileSync(path.join(mobileRoot, 'ios', 'SnapNPay', 'Info.plist'), 'utf8');
  const googlePlist = fs.readFileSync(path.join(mobileRoot, 'ios', 'SnapNPay', 'GoogleService-Info.plist'), 'utf8');

  assert.match(podfile, /platform :ios,\s*'16\.0'/);
  assert.match(projectYml, /IPHONEOS_DEPLOYMENT_TARGET:\s*"16\.0"/);
  assert.match(projectYml, /PRODUCT_BUNDLE_IDENTIFIER:\s*org\.godreams\.snapnpay/);
  assert.ok(
    projectYml.includes(`MARKETING_VERSION: "${pkg.version}"`),
    `project.yml MARKETING_VERSION should match package.json (${pkg.version})`
  );

  assert.ok(infoPlist.includes(`<string>${pkg.version}</string>`), 'Info.plist CFBundleShortVersionString mismatch');
  assert.ok(infoPlist.includes('<key>GIDClientID</key>'), 'Info.plist must include GIDClientID for iOS Google Sign-In');
  assert.ok(
    infoPlist.includes('com.googleusercontent.apps.465799364385-up7f9lah33d92p64ht63a2k2vpbvttfu'),
    'Info.plist must include REVERSED_CLIENT_ID URL scheme'
  );
  assert.ok(infoPlist.includes('<key>ITSAppUsesNonExemptEncryption</key>'), 'Info.plist must declare ITSAppUsesNonExemptEncryption');
  assert.ok(infoPlist.includes('<key>NSCameraUsageDescription</key>'));
  assert.ok(infoPlist.includes('<key>NSPhotoLibraryUsageDescription</key>'));

  assert.ok(googlePlist.includes('<string>org.godreams.snapnpay</string>'), 'GoogleService-Info.plist bundle ID mismatch');
  assert.ok(
    fs.existsSync(path.join(mobileRoot, 'ios', 'SnapNPay', 'Images.xcassets', 'AppIcon.appiconset', 'AppIcon-1024.png')),
    'iOS AppIcon-1024.png asset must exist'
  );
});
