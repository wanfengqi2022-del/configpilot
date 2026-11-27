import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse as parseYaml } from 'yaml';
import { compare, ConfigError, convert, diffMarkdown, MAX_BYTES, validate } from '../src/config.ts';

test('formats, minifies and validates a JSON fixture', () => {
  const json = '{"name":"示例","enabled":true,"ports":[80,443]}';
  validate(json, 'json');
  assert.match(convert(json, 'json', 'json'), /\n  "name": "示例"/);
  assert.equal(convert(convert(json, 'json', 'json'), 'json', 'json', true), json);
});

test('round-trips between JSON and YAML using real parsers', () => {
  const expected = { service: { name: 'demo', ports: [80, 443], enabled: true, mode: 'true' } };
  const yaml = convert(JSON.stringify(expected), 'json', 'yaml');
  validate(yaml, 'yaml');
  assert.deepEqual(parseYaml(yaml), expected);
  assert.deepEqual(JSON.parse(convert(yaml, 'yaml', 'json')), expected);
});

test('validates TOML and converts nested data and dates to parseable JSON', () => {
  const toml = 'name = "demo"\nreleased = 2026-11-27\n[service]\nports = [80, 443]\nenabled = true';
  validate(toml, 'toml');
  assert.deepEqual(JSON.parse(convert(toml, 'toml', 'json')), {
    name: 'demo', released: '2026-11-27', service: { ports: [80, 443], enabled: true },
  });
});

test('compares structure across formats and reports escaped paths', () => {
  const a = '{"keep": true, "a/b": [1,2], "~gone": null}';
  const b = 'a/b: [1, 3]\nnew: null\nkeep: true';
  const diff = compare(a, 'json', b, 'yaml');
  assert.deepEqual(diff.changes.map(change => change.path), ['/a~1b/1', '/new', '/~0gone']);
  assert.match(diffMarkdown(diff, 'en'), /- 2\n\+ 3/);
  assert.equal(compare('{"x":2,"y":1}', 'json', 'y: 1\nx: 2', 'yaml').changes.length, 0);
});

test('reports syntax positions and attributes comparison errors', () => {
  for (const [input, format] of [['{\n "a": }', 'json'], ['a: [x', 'yaml'], ['a = ?', 'toml']] as const) {
    assert.throws(() => validate(input, format), (error: unknown) => error instanceof ConfigError &&
      error.code === 'syntax' && Number(error.line) > 0 && Number(error.column) > 0);
  }
  assert.throws(() => compare('{}', 'json', 'x = ?', 'toml'), { code: 'syntax', side: 'B' });
});

test('rejects oversized inputs, cyclic aliases and lossy integer conversions', () => {
  assert.throws(() => validate('界'.repeat(MAX_BYTES / 3 + 1), 'json'), { code: 'size' });
  assert.throws(() => convert('x: &a [*a]', 'yaml', 'json'), { code: 'complex' });
  assert.throws(() => convert('x: 9007199254740993', 'yaml', 'json'), { code: 'precision' });
  assert.throws(() => convert('x = 9007199254740993', 'toml', 'json'), { code: 'precision' });
  assert.throws(() => convert('x: .inf', 'yaml', 'json'), { code: 'finite' });
});

test('treats prototype-like keys as data', () => {
  assert.equal(convert('__proto__: { testMarker: true }\nconstructor: ok', 'yaml', 'json', true),
    '{"__proto__":{"testMarker":true},"constructor":"ok"}');
  assert.equal(Reflect.get({}, 'testMarker'), undefined);
});
