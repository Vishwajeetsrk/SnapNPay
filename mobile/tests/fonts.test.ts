import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ANDROID_MERRIWEATHER_FACES,
  IOS_MERRIWEATHER_FAMILY,
  resolveGlobalMerriweatherOverride,
} from '../src/constants/fontResolver.ts';

const FONT_FILES = [
  'Merriweather-Regular.ttf',
  'Merriweather-Medium.ttf',
  'Merriweather-SemiBold.ttf',
  'Merriweather-Bold.ttf',
  'Merriweather-ExtraBold.ttf',
  'Merriweather-Italic.ttf',
  'Merriweather-BoldItalic.ttf',
];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(__dirname, '..');

test('resolveGlobalMerriweatherOverride preserves Ionicons and monospace fonts', () => {
  assert.equal(resolveGlobalMerriweatherOverride({ fontFamily: 'Ionicons', fontSize: 18 }, 'android'), null);
  assert.equal(resolveGlobalMerriweatherOverride({ fontFamily: 'Ionicons', fontSize: 18 }, 'ios'), null);
  assert.equal(resolveGlobalMerriweatherOverride({ fontFamily: 'monospace', fontWeight: '700' }, 'android'), null);
  assert.equal(resolveGlobalMerriweatherOverride({ fontFamily: 'Courier', fontWeight: '700' }, 'ios'), null);
});

test('resolveGlobalMerriweatherOverride maps Android weights and italics to static TTF faces', () => {
  assert.deepEqual(resolveGlobalMerriweatherOverride(undefined, 'android'), {
    fontFamily: ANDROID_MERRIWEATHER_FACES.regular,
    fontWeight: 'normal',
    fontStyle: 'normal',
  });
  assert.deepEqual(resolveGlobalMerriweatherOverride({ fontWeight: '500' }, 'android'), {
    fontFamily: ANDROID_MERRIWEATHER_FACES.medium,
    fontWeight: 'normal',
    fontStyle: 'normal',
  });
  assert.deepEqual(resolveGlobalMerriweatherOverride({ fontWeight: '600' }, 'android'), {
    fontFamily: ANDROID_MERRIWEATHER_FACES.semiBold,
    fontWeight: 'normal',
    fontStyle: 'normal',
  });
  assert.deepEqual(resolveGlobalMerriweatherOverride({ fontWeight: '700' }, 'android'), {
    fontFamily: ANDROID_MERRIWEATHER_FACES.bold,
    fontWeight: 'normal',
    fontStyle: 'normal',
  });
  assert.deepEqual(resolveGlobalMerriweatherOverride({ fontWeight: 'bold' }, 'android'), {
    fontFamily: ANDROID_MERRIWEATHER_FACES.bold,
    fontWeight: 'normal',
    fontStyle: 'normal',
  });
  assert.deepEqual(resolveGlobalMerriweatherOverride({ fontWeight: '800' }, 'android'), {
    fontFamily: ANDROID_MERRIWEATHER_FACES.extraBold,
    fontWeight: 'normal',
    fontStyle: 'normal',
  });
  assert.deepEqual(resolveGlobalMerriweatherOverride({ fontStyle: 'italic' }, 'android'), {
    fontFamily: ANDROID_MERRIWEATHER_FACES.italic,
    fontWeight: 'normal',
    fontStyle: 'normal',
  });
  assert.deepEqual(resolveGlobalMerriweatherOverride({ fontWeight: '700', fontStyle: 'italic' }, 'android'), {
    fontFamily: ANDROID_MERRIWEATHER_FACES.boldItalic,
    fontWeight: 'normal',
    fontStyle: 'normal',
  });
});

test('resolveGlobalMerriweatherOverride uses Merriweather 24pt family on iOS', () => {
  assert.deepEqual(resolveGlobalMerriweatherOverride({ fontWeight: '800' }, 'ios'), {
    fontFamily: IOS_MERRIWEATHER_FAMILY,
  });
});

test('All Merriweather TTF assets exist for Android, iOS, and Web and are registered in Info.plist', () => {
  const androidFontsDir = path.join(mobileRoot, 'android', 'app', 'src', 'main', 'assets', 'fonts');
  const iosFontsDir = path.join(mobileRoot, 'ios', 'SnapNPay', 'Fonts');
  const webFontsDir = path.resolve(mobileRoot, '..', 'web', 'public', 'fonts');
  const infoPlistPath = path.join(mobileRoot, 'ios', 'SnapNPay', 'Info.plist');
  const infoPlist = fs.readFileSync(infoPlistPath, 'utf8');

  for (const file of FONT_FILES) {
    assert.equal(fs.existsSync(path.join(androidFontsDir, file)), true, `Missing Android font ${file}`);
    assert.equal(fs.existsSync(path.join(iosFontsDir, file)), true, `Missing iOS font ${file}`);
    assert.equal(fs.existsSync(path.join(webFontsDir, file)), true, `Missing Web font ${file}`);
    assert.equal(infoPlist.includes(`<string>${file}</string>`), true, `Info.plist UIAppFonts missing ${file}`);
  }
});
