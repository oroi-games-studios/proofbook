// The pictures a page shows for a picture test: which file for each capture, in what order, under what label.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { captureViews, failuresFirst, pictureUrl, screenLabel } from '../src/site/pictures.mjs';

const files = (id, capture, kinds) => kinds.map((k) => ({
  file: `artifacts/${id}/${capture}${k === 'full' ? '' : `.${k}`}${k === 'layout' ? '.json' : '.png'}`, bytes: 1, sha256: 'x',
}));
const capture = (name, screen, language, kinds, failed = []) => ({
  name, screen, settings: { platform: 'web', language }, size: [1440, 900],
  files: files('APP-P1', name, kinds),
  checks: [
    { rule: 'palette', pass: true, detail: 'all in the palette' },
    ...failed.map((rule) => ({ rule, pass: false, detail: `${rule} found` })),
  ],
});

describe('the pictures of a picture test', () => {
  const record = {
    proof: 'APP-P1',
    captures: [
      capture('language-en_desktop', 'desktop', 'en', ['full', 'small', 'layout']),
      capture('language-en_mobile-large-text', 'mobile-large-text', 'en', ['full', 'small', 'marked', 'layout'], ['off screen']),
      capture('language-is_desktop', 'desktop', 'is', ['full', 'small', 'layout']),
      capture('language-is_mobile', 'mobile', 'is', ['full', 'small', 'layout'], ['size']),
    ],
    sheet: { file: 'artifacts/APP-P1/sheet.png' },
  };

  test('a capture that passed shows its small picture and opens the full one', () => {
    const v = captureViews(record).find((x) => x.name === 'language-en_desktop');
    assert.equal(v.thumb, 'artifacts/APP-P1/language-en_desktop.small.png');
    assert.equal(v.full, 'artifacts/APP-P1/language-en_desktop.png');
    assert.deepEqual([v.failed, v.marked, v.failures], [false, false, []]);
  });

  test('a failed capture shows its marked picture, and the checks that failed', () => {
    const v = captureViews(record).find((x) => x.name === 'language-en_mobile-large-text');
    assert.equal(v.thumb, 'artifacts/APP-P1/language-en_mobile-large-text.marked.png');
    assert.equal(v.full, 'artifacts/APP-P1/language-en_mobile-large-text.marked.png');
    assert.equal(v.marked, true);
    assert.deepEqual(v.failures, [{ rule: 'off screen', detail: 'off screen found' }]);
  });

  test('a failed capture with nothing to mark shows its small picture, still as failed', () => {
    const v = captureViews(record).find((x) => x.name === 'language-is_mobile');
    assert.equal(v.thumb, 'artifacts/APP-P1/language-is_mobile.small.png');
    assert.equal(v.full, 'artifacts/APP-P1/language-is_mobile.png');
    assert.deepEqual([v.failed, v.marked], [true, false]);
  });

  test('the failed captures come first, the rest in the record\'s order; the sheet and layouts are not captures', () => {
    assert.deepEqual(captureViews(record).map((v) => v.name), [
      'language-en_mobile-large-text', 'language-is_mobile', 'language-en_desktop', 'language-is_desktop',
    ]);
  });

  test('each is labelled with its screen and its language', () => {
    assert.deepEqual(captureViews(record).map((v) => v.label), ['mobile, large text · en', 'mobile · is', 'desktop · en', 'desktop · is']);
    assert.equal(screenLabel('desktop'), 'desktop');
    assert.equal(screenLabel('tablet-large-text'), 'tablet, large text');
  });

  test('a capture with no picture is left out, and a record with no captures gives none', () => {
    const noPicture = { captures: [{ name: 'x', screen: 'desktop', files: files('APP-P1', 'x', ['layout']), checks: [] }] };
    assert.deepEqual(captureViews(noPicture), []);
    assert.deepEqual(captureViews({}), []);
    assert.deepEqual(captureViews(null), []);
  });

  test('a picture\'s URL is the run folder joined with the record\'s path, each part escaped', () => {
    assert.equal(pictureUrl('/results/', 'r1', 'artifacts/APP-P1/a b.png'), '/results/r1/artifacts/APP-P1/a%20b.png');
  });

  test('the tests of a picture check are listed with the failed first', () => {
    const tests = [{ name: 'A', outcome: 'pass' }, { name: 'B', outcome: 'fail' }, { name: 'C', outcome: 'skip' }, { name: 'D', outcome: 'fail' }];
    assert.deepEqual(failuresFirst(tests).map((t) => t.name), ['B', 'D', 'C', 'A']);
  });
});
