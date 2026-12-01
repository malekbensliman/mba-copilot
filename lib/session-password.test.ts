import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwordStamp, sessionToken } from './session-password.ts';

const ENV = { AUTH_PASSWORD: 'first-password', AUTH_SECRET: 'secret-1' };

test('passwordStamp is stable for the same password and secret', () => {
  assert.equal(passwordStamp('first-password', 'secret-1'), passwordStamp('first-password', 'secret-1'));
});

test('passwordStamp changes when the password or the secret changes', () => {
  const stamp = passwordStamp('first-password', 'secret-1');
  assert.notEqual(passwordStamp('second-password', 'secret-1'), stamp);
  assert.notEqual(passwordStamp('first-password', 'secret-2'), stamp);
});

test('passwordStamp never contains the password itself', () => {
  assert.ok(!passwordStamp('first-password', 'secret-1')?.includes('first-password'));
});

test('passwordStamp is null when the password or the secret is missing', () => {
  assert.equal(passwordStamp(undefined, 'secret-1'), null);
  assert.equal(passwordStamp('first-password', undefined), null);
  assert.equal(passwordStamp('', 'secret-1'), null);
});

test('signing in stamps the session with the current password', () => {
  const token = sessionToken({ sub: 'user' }, { signingIn: true }, ENV);
  assert.equal(token?.passwordStamp, passwordStamp('first-password', 'secret-1'));
  assert.equal(token?.sub, 'user');
});

test('a session stays signed in while the password is unchanged', () => {
  const signedIn = sessionToken({ sub: 'user' }, { signingIn: true }, ENV);
  assert.ok(signedIn);
  assert.deepEqual(sessionToken(signedIn, { signingIn: false }, ENV), signedIn);
});

test('a new password signs out every existing session', () => {
  const signedIn = sessionToken({ sub: 'user' }, { signingIn: true }, ENV);
  assert.ok(signedIn);
  const afterChange = { ...ENV, AUTH_PASSWORD: 'second-password' };
  assert.equal(sessionToken(signedIn, { signingIn: false }, afterChange), null);
});

test('a session from before password stamps existed is signed out', () => {
  assert.equal(sessionToken({ sub: 'user' }, { signingIn: false }, ENV), null);
});

test('no session survives when the site has no password set', () => {
  const signedIn = sessionToken({ sub: 'user' }, { signingIn: true }, ENV);
  assert.ok(signedIn);
  assert.equal(sessionToken(signedIn, { signingIn: false }, { AUTH_SECRET: 'secret-1' }), null);
  assert.equal(sessionToken({ sub: 'user' }, { signingIn: true }, { AUTH_SECRET: 'secret-1' }), null);
});
