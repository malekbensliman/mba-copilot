import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isImeComposing } from './keyboard.ts';

test('a key the input method is using (Chinese, Japanese, Korean typing) is not a command', () => {
  // Chrome and Firefox mark the Enter that picks a word as composing.
  assert.equal(isImeComposing({ isComposing: true, keyCode: 13 }), true);
  // Safari sends it after composition ends, marked only by keyCode 229.
  assert.equal(isImeComposing({ isComposing: false, keyCode: 229 }), true);
});

test('a plain Enter is a command', () => {
  assert.equal(isImeComposing({ isComposing: false, keyCode: 13 }), false);
});
