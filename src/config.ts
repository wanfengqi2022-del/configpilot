import { parseDocument, stringify } from 'yaml';
import { parse as parseToml, TomlError } from 'smol-toml';
import { visit } from 'jsonc-parser';

// The TOML parser calls Object.hasOwn, introduced after Chromium 92.
if (typeof Object.hasOwn !== 'function') {
  Object.defineProperty(Object, 'hasOwn', {
    configurable: true,
    writable: true,
    value: (object: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(object, key),
  });
}

export type Format = 'json' | 'yaml' | 'toml';
export const MAX_BYTES = 256 * 1024;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const MAX_NODES = 40_000;
const MAX_DEPTH = 72;
const MAX_CHANGES = 500;
const encoder = new TextEncoder();

type Value = null | boolean | number | string | Value[] | { [key: string]: Value };
type Change = { path: string; before?: Value; after?: Value };

export class ConfigError extends Error {
  readonly code: string;
  readonly line?: number;
  readonly column?: number;

  constructor(code: string, line?: number, column?: number) {
    super(code);
    this.code = code;
    this.line = line;
    this.column = column;
  }
}

function boundedInput(text: string) {
  if (text.length > MAX_BYTES || encoder.encode(text).byteLength > MAX_BYTES) throw new ConfigError('size');
}

function jsonError(text: string) {
  let issue = new ConfigError('syntax');
  try {
    visit(text, {
      onError(_code, _offset, _length, line, column) {
        throw new ConfigError('syntax', line + 1, column + 1);
      }
    }, { disallowComments: true });
  } catch (error) {
    if (error instanceof ConfigError) issue = error;
    if (error instanceof RangeError) issue = new ConfigError('complex');
  }
  return issue;
}

function parse(text: string, format: Format): unknown {
  boundedInput(text);
  if (format === 'json') {
    try { return JSON.parse(text) as unknown; } catch { throw jsonError(text); }
  }
  if (format === 'toml') {
    try { return parseToml(text, { integersAsBigInt: 'asNeeded' }); } catch (error) {
      if (error instanceof TomlError) throw new ConfigError('syntax', error.line, error.column);
      if (error instanceof RangeError) throw new ConfigError('complex');
      throw error;
    }
  }
  try {
    const document = parseDocument(text, { intAsBigInt: true, strict: true, uniqueKeys: true });
    const issue = document.errors[0] ?? document.warnings[0];
    if (issue) throw new ConfigError('syntax', issue.linePos?.[0]?.line, issue.linePos?.[0]?.col);
    return document.toJS({ mapAsMap: true, maxAliasCount: 30 });
  } catch (error) {
    if (error instanceof RangeError || (error instanceof ReferenceError && /alias/i.test(error.message))) {
      throw new ConfigError('complex');
    }
    throw error;
  }
}

export function validate(text: string, format: Format) {
  parse(text, format);
}

function normalize(input: unknown): Value {
  const parents = new Set<object>();
  let nodes = 0;
  let textUnits = 0;
  function countText(text: string) {
    textUnits += text.length;
    if (textUnits > MAX_OUTPUT_BYTES) throw new ConfigError('outputSize');
  }
  function walk(value: unknown, depth: number): Value {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) throw new ConfigError('complex');
    if (typeof value === 'string') {
      countText(value);
      return value;
    }
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new ConfigError('finite');
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) throw new ConfigError('precision');
      return value;
    }
    if (typeof value === 'bigint') {
      const number = Number(value);
      if (!Number.isSafeInteger(number)) throw new ConfigError('precision');
      return number;
    }
    if (value instanceof Date) return value.toISOString();
    if (typeof value !== 'object') throw new ConfigError('representation');
    if (parents.has(value)) throw new ConfigError('complex');
    parents.add(value);
    let result: Value;
    if (Array.isArray(value)) {
      result = value.map(item => walk(item, depth + 1));
    } else {
      const output: Record<string, Value> = Object.create(null);
      const entries: Iterable<[unknown, unknown]> = value instanceof Map ? value.entries() : Object.entries(value);
      for (const [key, item] of entries) {
        if (typeof key !== 'string') throw new ConfigError('key');
        countText(key);
        output[key] = walk(item, depth + 1);
      }
      result = output;
    }
    parents.delete(value);
    return result;
  }
  return walk(input, 0);
}

export function convert(text: string, from: Format, to: 'json' | 'yaml', compact = false) {
  const value = normalize(parse(text, from));
  const result = to === 'yaml' ? stringify(value, { aliasDuplicateObjects: false, lineWidth: 0 }) : JSON.stringify(value, null, compact ? undefined : 2);
  if (encoder.encode(result).byteLength > MAX_OUTPUT_BYTES) throw new ConfigError('outputSize');
  return result;
}

export function compare(left: string, leftFormat: Format, right: string, rightFormat: Format) {
  const parseSide = (text: string, format: Format, side: 'A' | 'B') => {
    try {
      return normalize(parse(text, format));
    } catch (error) {
      if (error instanceof ConfigError) {
        const contextual = new ConfigError(error.code, error.line, error.column);
        throw Object.assign(contextual, { side });
      }
      throw error;
    }
  };
  const before = parseSide(left, leftFormat, 'A');
  const after = parseSide(right, rightFormat, 'B');
  const changes: Change[] = [];
  let truncated = false;
  let pathUnits = 0;

  function walk(a: Value | undefined, b: Value | undefined, path: string) {
    if (truncated || a === b) return;
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
      const source = a as Record<string, Value>;
      const target = b as Record<string, Value>;
      const keys = [...new Set([...Object.keys(source), ...Object.keys(target)])];
      if (!Array.isArray(a)) keys.sort();
      for (const key of keys) walk(source[key], target[key], path + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'));
    } else if (changes.length === MAX_CHANGES) {
      truncated = true;
    } else {
      pathUnits += path.length;
      if (pathUnits > MAX_OUTPUT_BYTES) throw new ConfigError('outputSize');
      changes.push({ path, before: a, after: b });
    }
  }
  walk(before, after, '');
  return { changes, truncated };
}

export function diffMarkdown(result: ReturnType<typeof compare>, lang: 'zh' | 'en') {
  const zh = lang === 'zh';
  const section = zh ? '# 配置差异' : '# Configuration changes';
  const format = (value: Value | undefined) => value === undefined ? '' : JSON.stringify(value);
  const lines = result.changes.flatMap(change => {
    const label = JSON.stringify(change.path || (zh ? '根节点' : 'root'));
    return [`@@ ${label}`, ...(change.before === undefined ? [] : ['- ' + format(change.before)]),
      ...(change.after === undefined ? [] : ['+ ' + format(change.after)])];
  });
  const footer = result.truncated ? (zh ? '仅显示前 500 处差异。' : 'Showing the first 500 changes.') : '';
  const output = lines.length ? [section, '', '~~~diff', ...lines, '~~~', '', footer].join('\n') :
    `${section}\n\n${zh ? '配置内容一致。' : 'Configurations match.'}\n`;
  if (encoder.encode(output).byteLength > MAX_OUTPUT_BYTES) throw new ConfigError('outputSize');
  return output;
}
