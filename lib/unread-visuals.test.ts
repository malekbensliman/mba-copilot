import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeUnreadVisuals, type UnreadVisuals } from './unread-visuals.ts';

const report = (overrides: Partial<UnreadVisuals>): UnreadVisuals => ({
  unit: 'page',
  pictures: [],
  charts: [],
  charts_are_guesses: false,
  charts_checked_through: null,
  ...overrides,
});

test('no report, or nothing found: no line', () => {
  assert.equal(describeUnreadVisuals('a.pdf', null), null);
  assert.equal(describeUnreadVisuals('a.pdf', undefined), null);
  assert.equal(describeUnreadVisuals('a.pdf', report({})), null);
});

test('pictures are counted and their pages listed once each, in order', () => {
  assert.equal(
    describeUnreadVisuals('Case.pdf', report({ pictures: [9, 5, 7, 8, 10, 7] })),
    `"Case.pdf": couldn't read 6 pictures (pages 5, 7, 8, 9 and 10).`,
  );
  assert.equal(
    describeUnreadVisuals('Case.pdf', report({ pictures: [4] })),
    `"Case.pdf": couldn't read 1 picture (page 4).`,
  );
});

test('slides, charts, and PDF charts that are only guesses', () => {
  assert.equal(
    describeUnreadVisuals('Deck.pptx', report({ unit: 'slide', pictures: [2], charts: [3, 6] })),
    `"Deck.pptx": couldn't read 1 picture (slide 2) and 2 charts (slides 3 and 6).`,
  );
  assert.equal(
    describeUnreadVisuals('Case.pdf', report({ charts: [12], charts_are_guesses: true })),
    `"Case.pdf": couldn't read 1 possible chart (page 12).`,
  );
});

test('Word files have counts only', () => {
  assert.equal(
    describeUnreadVisuals('Memo.docx', report({ unit: null, pictures: [null, null], charts: [null] })),
    `"Memo.docx": couldn't read 2 pictures and 1 chart.`,
  );
});

test('a long list of pages is cut short', () => {
  const pages = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.equal(
    describeUnreadVisuals('Big.pdf', report({ pictures: pages })),
    `"Big.pdf": couldn't read 20 pictures (pages 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 and 5 more).`,
  );
});

test('a long PDF checked for charts only partway says so', () => {
  assert.equal(
    describeUnreadVisuals('Big.pdf', report({ pictures: [3], charts_checked_through: 40 })),
    `"Big.pdf": couldn't read 1 picture (page 3). Charts were checked on the first 40 pages only.`,
  );
  assert.equal(
    describeUnreadVisuals('Big.pdf', report({ charts_checked_through: 40 })),
    `"Big.pdf": Charts were checked on the first 40 pages only.`,
  );
});
