import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from 'jdogo';
import { measure, parseJsonOrLines, toJDogo, toJson, tokens } from '../../src/convert';

const rows = Array.from({ length: 60 }, (_, i) => ({ id: 1000 + i, name: `user_${i}`, email: `u${i}@corp.example`, dept: ['Sales', 'Ops', 'Eng'][i % 3], active: i % 2 === 0 }));

test('JSON to JDogo is exact and smaller', () => {
  for (const mode of ['readable', 'compact'] as const) {
    const r = toJDogo(JSON.stringify(rows), mode);
    assert.equal(r.exact, true);
    assert.deepEqual(decode(r.text), rows);
    assert.ok(r.jdogoTokens < r.jsonTokens * 0.7, `${mode}: ${r.jdogoTokens} vs ${r.jsonTokens}`);
  }
});

test('JSON Lines, round trip back to JSON, errors', () => {
  const jl = rows.slice(0, 3).map((r) => JSON.stringify(r)).join('\n');
  assert.deepEqual(parseJsonOrLines(jl), rows.slice(0, 3));
  assert.deepEqual(JSON.parse(toJson(toJDogo(JSON.stringify(rows)).text)), rows);
  assert.throws(() => toJDogo('{ nope'), /Not valid JSON/);
  assert.equal(tokens('hello world'), 2);
  const m = measure(JSON.stringify(rows));
  assert.ok(m.saving > 0.3 && m.saving < 0.9);
});
