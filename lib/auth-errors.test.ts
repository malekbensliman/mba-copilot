import assert from 'node:assert/strict';
import { test } from 'node:test';

import { signInErrorMessage } from './auth-errors.ts';

test('a wrong password is reported as a wrong password', () => {
  assert.equal(signInErrorMessage('CredentialsSignin'), 'Invalid password. Please try again.');
});

test('a server setup problem is not reported as a wrong password', () => {
  for (const error of ['Configuration', 'CallbackRouteError', 'MissingSecret', 'something-new']) {
    const message = signInErrorMessage(error);
    assert.ok(message);
    assert.doesNotMatch(message, /invalid password/i);
    assert.match(message, /npm run doctor/);
  }
});

test('no error means no message', () => {
  assert.equal(signInErrorMessage(undefined), null);
  assert.equal(signInErrorMessage(null), null);
  assert.equal(signInErrorMessage(''), null);
});
