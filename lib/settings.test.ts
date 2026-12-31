import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AVAILABLE_MODELS, DEFAULT_SETTINGS } from '../app/types.ts';
import { RETIRED_DEFAULT_PROMPTS, readStoredSettings, settingsToStore } from './settings.ts';

const MODELS = AVAILABLE_MODELS.map((model) => model.value);
const read = (raw: string | null) => readStoredSettings(raw, DEFAULT_SETTINGS, MODELS);

test('with nothing saved, the defaults apply', () => {
  assert.deepEqual(read(null), DEFAULT_SETTINGS);
});

test('a saved value overrides only its own setting', () => {
  assert.deepEqual(read(JSON.stringify({ top_k: 3 })), { ...DEFAULT_SETTINGS, top_k: 3 });
});

test('saving keeps only what differs from the defaults', () => {
  assert.deepEqual(settingsToStore({ ...DEFAULT_SETTINGS, top_k: 3 }, DEFAULT_SETTINGS), { top_k: 3 });
  assert.deepEqual(settingsToStore(DEFAULT_SETTINGS, DEFAULT_SETTINGS), {});
});

test('a saved copy of an old default prompt gives way to the current default', () => {
  const saved = JSON.stringify({ ...DEFAULT_SETTINGS, system_prompt: RETIRED_DEFAULT_PROMPTS[0] });
  assert.equal(read(saved).system_prompt, DEFAULT_SETTINGS.system_prompt);
});

test('a prompt the student wrote is kept', () => {
  assert.equal(read(JSON.stringify({ system_prompt: 'Answer in French.' })).system_prompt, 'Answer in French.');
});

test('a saved model the app no longer offers falls back to the default model', () => {
  assert.equal(read(JSON.stringify({ chat_model: 'gpt-3.5-turbo' })).chat_model, DEFAULT_SETTINGS.chat_model);
  // Retired by OpenAI on January 14, 2027: a browser that saved one moves to the new default.
  assert.equal(read(JSON.stringify({ chat_model: 'gpt-4o' })).chat_model, DEFAULT_SETTINGS.chat_model);
  const more = readStoredSettings(JSON.stringify({ chat_model: 'another' }), DEFAULT_SETTINGS, [...MODELS, 'another']);
  assert.equal(more.chat_model, 'another');
});

test('broken or wrongly typed saved settings fall back to the defaults', () => {
  assert.deepEqual(read('{not json'), DEFAULT_SETTINGS);
  assert.deepEqual(read(JSON.stringify(['a list'])), DEFAULT_SETTINGS);
  assert.deepEqual(read(JSON.stringify({ top_k: 'many', min_score: null, system_prompt: 7 })), DEFAULT_SETTINGS);
});

test('saved numbers the Settings sliders cannot produce fall back to the defaults', () => {
  assert.deepEqual(read(JSON.stringify({ top_k: 3.5, min_score: 4 })), DEFAULT_SETTINGS);
  assert.deepEqual(read(JSON.stringify({ top_k: 0, min_score: -0.1 })), DEFAULT_SETTINGS);
  assert.deepEqual(read(JSON.stringify({ top_k: 11 })), DEFAULT_SETTINGS);
  assert.deepEqual(read(JSON.stringify({ top_k: 10, min_score: 0.9 })), { ...DEFAULT_SETTINGS, top_k: 10, min_score: 0.9 });
});

test('the current default prompt is not a retired one', () => {
  assert.ok(!RETIRED_DEFAULT_PROMPTS.includes(DEFAULT_SETTINGS.system_prompt));
});
