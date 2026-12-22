import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyLoadingError,
  clampLoadingProgress,
  STAGE_PROGRESS_MAP,
} from '../src/utils/loadingProgress.ts';

test('Web Loading progress clamps cleanly to 1-100 and maps ordered stages', () => {
  assert.equal(clampLoadingProgress(0), 1);
  assert.equal(clampLoadingProgress(150), 100);
  assert.equal(clampLoadingProgress(Number.NaN), 1);
  assert.equal(STAGE_PROGRESS_MAP.INITIALIZING, 1);
  assert.equal(STAGE_PROGRESS_MAP.READY, 100);
  assert.ok(STAGE_PROGRESS_MAP.LOADING_CONFIG < STAGE_PROGRESS_MAP.SYNCING_WORKSPACE);
});

test('Web classifyLoadingError separates offline, timeout, bridge, and auth errors', () => {
  assert.equal(classifyLoadingError(new Error('timeout waiting'), false).category, 'TIMEOUT');
  assert.equal(classifyLoadingError(new Error('Upstream workspace bridge error'), false).category, 'BRIDGE_ERROR');
  assert.equal(classifyLoadingError(new Error('Failed to fetch'), true).category, 'NO_INTERNET');
  assert.equal(classifyLoadingError({ status: 401, message: 'Unauthorized' }, false).category, 'AUTH_FAILED');
});

test('Web App.tsx and EmployeeViews use LoadingManager and max-2 upload concurrency without fake timers', () => {
  const appSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'App.tsx'), 'utf8');
  const empSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'components', 'EmployeeViews.tsx'), 'utf8');
  assert.equal(appSrc.includes('new LoadingManager'), true);
  assert.equal(appSrc.includes('fakeProgress'), false);
  assert.equal(empSrc.includes('runWithConcurrency(uploadTasks, 2)'), true);
});
