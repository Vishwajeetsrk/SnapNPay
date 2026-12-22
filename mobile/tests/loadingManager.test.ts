import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyLoadingError,
  clampLoadingProgress,
  STAGE_PROGRESS_MAP,
} from '../src/utils/loadingProgress.ts';

test('Mobile Loading progress clamps cleanly to 1-100 and maps ordered stages', () => {
  assert.equal(clampLoadingProgress(0), 1);
  assert.equal(clampLoadingProgress(150), 100);
  assert.equal(STAGE_PROGRESS_MAP.INITIALIZING, 1);
  assert.equal(STAGE_PROGRESS_MAP.READY, 100);
  assert.ok(STAGE_PROGRESS_MAP.RESTORING_CACHE < STAGE_PROGRESS_MAP.LOADING_CONFIG);
});

test('Mobile classifyLoadingError separates offline, timeout, bridge, and auth errors', () => {
  assert.equal(classifyLoadingError(new Error('Request timed out'), false).category, 'TIMEOUT');
  assert.equal(classifyLoadingError(new Error('Upstream workspace sync error'), false).category, 'BRIDGE_ERROR');
  assert.equal(classifyLoadingError(new Error('Network request failed'), true).category, 'NO_INTERNET');
  assert.equal(classifyLoadingError({ status: 403, message: 'Forbidden' }, false).category, 'AUTH_FAILED');
});

test('Mobile RootNavigator uses LoadingManager with zero fake setInterval milestones', () => {
  const navSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, '..', 'src', 'navigation', 'RootNavigator.tsx'),
    'utf8'
  );
  const expSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, '..', 'src', 'screens', 'employee', 'NewExpenseScreen.tsx'),
    'utf8'
  );
  assert.equal(navSrc.includes('new LoadingManager'), true);
  assert.equal(navSrc.includes('const milestones = [26, 48, 72, 91]'), false);
  assert.equal(expSrc.includes('runWithConcurrency(uploadTasks, 2)'), true);
});
