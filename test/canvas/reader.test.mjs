// What the canvas reads from the words of a file: what it names, whether it is answered, and which items are open.

import assert from 'node:assert/strict';
import test from 'node:test';
import { answerOf, asksForResearch, namesIn, plain, unresolvedItems } from '../../src/docs/cards.mjs';

const keys = new Set(['SHOP', 'LIST']);
const pages = new Map([['products/shop/list.md', 'LIST'], ['/products/shop/list', 'LIST']]);
const names = (text) => { const { ids, pages: p } = namesIn(text, 'questions/shop/high/q1.md', keys, pages); return [[...ids].sort(), [...p].sort()]; };

test('a text names ids, runs of ids, keys and pages, and nothing that only looks like one', () => {
  assert.deepEqual(names('SHOP-R3 says so.'), [['SHOP-R3'], []]);
  assert.deepEqual(names('SHOP-R1, R2 and R4 to R6'), [['SHOP-R1', 'SHOP-R2', 'SHOP-R4', 'SHOP-R5', 'SHOP-R6'], []]);
  assert.deepEqual(names('SHOP-R1–R3, LIST-P2'), [['LIST-P2', 'SHOP-R1', 'SHOP-R2', 'SHOP-R3'], []]);
  assert.deepEqual(names('The SHOP page, and [the list](../../../products/shop/list.md#goal).'), [[], ['LIST', 'SHOP']]);
  assert.deepEqual(names('OTHER-R1, SHOPS, xSHOP and SHOP-R1b'), [[], []]);
});

test('an answer is what is written under its heading, and not what a template left there', () => {
  assert.equal(answerOf('# Q1\n\n## Answer\n\n<!-- Write\nhere. -->\n\n---\n'), '');
  assert.equal(answerOf('# Q1\n\nNo such heading'), '');
  assert.equal(answerOf('## Answer\n\nYes.\n\n### Why\n\nIt is.\n\n## After\n\nMore'), 'Yes.\n\n### Why\n\nIt is.');
  assert.equal(answerOf('```\n## Answer\nAn example\n```\n\n## Answer\n'), '');
  for (const a of ['research', '**Research**', 'Research: look at three shops', '"research".']) assert.ok(asksForResearch(a), a);
  for (const a of ['No research is needed', 'The first. Research says so', 'researched']) assert.ok(!asksForResearch(a), a);
});

test('an open item is each of a list under Unresolved, with its lines, and no example of one', () => {
  const items = unresolvedItems('# A\n\n## Unresolved\n\nWords.\n\n- **Question.** Which one?\n  *Found.* Two.\n- **To confirm.** It is blue.\n\n```\n- **Question.** An example\n```\n\n- Plain\n\n## After\n\n- **Question.** Not this\n');
  assert.deepEqual(items, [{ kind: 'Question', text: 'Which one?\n*Found.* Two.' }, { kind: 'To confirm', text: 'It is blue.' }, { kind: '', text: 'Plain' }]);
  assert.deepEqual(unresolvedItems('# A page with none'), []);
});

test('a card shows plain words', () => {
  assert.equal(plain('**Bold**, _soft_, `code`, [a link](x.md) and snake_case_name\nin 3 * 4 * 5'), 'Bold, soft, code, a link and snake_case_name in 3 * 4 * 5');
});
