import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { compare, ConfigError, convert, diffMarkdown, MAX_BYTES, validate, type Format } from './config';
import './style.css';

type Lang = 'zh' | 'en';
type Operation = 'validate' | 'pretty' | 'minify' | 'toJson' | 'toYaml' | 'compare';
type Input = { text: string; format: Format };
type Result = { contents: string; extension: 'json' | 'yaml' | 'md' };
type Failure = ConfigError & { side?: 'A' | 'B' };

const messages: Record<string, [string, string]> = {
  syntax: ['语法无效，请检查所选格式和输入内容。', 'Invalid syntax. Check the selected format and input.'],
  size: ['输入超过 256 KiB。', 'Input exceeds 256 KiB.'],
  outputSize: ['转换结果超过 1 MiB。', 'Converted output exceeds 1 MiB.'],
  complex: ['配置嵌套过深、结构过大或包含循环引用。', 'The configuration is too deeply nested, too large, or cyclic.'],
  key: ['转换要求对象键为字符串。', 'Conversion requires string keys.'],
  representation: ['此值无法安全转换。', 'This value cannot be converted safely.'],
  precision: ['包含超出 JSON 安全整数范围的值。', 'The input contains an integer outside the JSON safe integer range.'],
  finite: ['无法将无穷大或 NaN 转为 JSON 值。', 'Infinity and NaN cannot be represented as JSON values.'],
  file: ['无法读取文件，请确认文件是 UTF-8 文本。', 'Could not read the file. Make sure it is UTF-8 text.'],
  generic: ['处理失败。', 'Could not process the configuration.'],
};

function Editor({ title, value, change, fail, lang }: {
  title: string; value: Input; change: (value: Input) => void; fail: (error: Failure) => void; lang: Lang;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const fileRead = useRef(0);
  const t = (zh: string, en: string) => lang === 'zh' ? zh : en;

  function update(value: Input) {
    fileRead.current++;
    change(value);
  }

  async function open(file?: File) {
    if (!file) return;
    const request = ++fileRead.current;
    if (file.size > MAX_BYTES) { fail(new ConfigError('size')); return; }
    const extension = file.name.split('.').pop()?.toLowerCase();
    const format = extension === 'yml' ? 'yaml' : extension === 'yaml' || extension === 'toml' || extension === 'json' ? extension : value.format;
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (request === fileRead.current) change({ text, format });
    } catch {
      if (request === fileRead.current) fail(new ConfigError('file'));
    }
  }

  return <section className="panel editor">
    <div className="panel-header">
      <h2>{title}</h2>
      <div className="controls">
        <select aria-label={`${title} · ${t('格式', 'Format')}`} value={value.format} onChange={event => update({ ...value, format: event.target.value as Format })}>
          <option value="json">JSON</option><option value="yaml">YAML</option><option value="toml">TOML</option>
        </select>
        <button type="button" onClick={() => fileInput.current?.click()}>{t('导入文件', 'Import file')}</button>
        <input type="file" ref={fileInput} hidden accept=".json,.yaml,.yml,.toml,.txt" aria-label={`${title} · ${t('文件', 'File')}`} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void open(file);
        }} />
      </div>
    </div>
    <textarea value={value.text} aria-label={title} spellCheck={false} autoCapitalize="off" autoComplete="off"
      placeholder={t('在此粘贴配置内容', 'Paste configuration here')}
      onChange={event => {
        if (event.target.value.length > MAX_BYTES) { fail(new ConfigError('size')); return; }
        update({ ...value, text: event.target.value });
      }} />
  </section>;
}

function App() {
  const [lang, setLang] = useState<Lang>('zh');
  const [mode, setMode] = useState<'edit' | 'compare'>('edit');
  const [left, setLeft] = useState<Input>({ text: '', format: 'json' });
  const [right, setRight] = useState<Input>({ text: '', format: 'yaml' });
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<Failure>();
  const [notice, setNotice] = useState<'valid' | 'copied' | 'copyFailed'>();
  const t = (zh: string, en: string) => lang === 'zh' ? zh : en;
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  function clear() {
    setError(undefined); setNotice(undefined); setResult(undefined);
  }

  function showFailure(error: Failure) {
    clear();
    setError(error);
  }

  function run(operation: Operation) {
    clear();
    try {
      if (operation === 'validate') {
        validate(left.text, left.format);
        setNotice('valid');
      } else if (operation === 'compare') {
        const difference = compare(left.text, left.format, right.text, right.format);
        setResult({ contents: diffMarkdown(difference, lang), extension: 'md' });
      } else {
        const extension = operation === 'toYaml' ? 'yaml' : 'json';
        setResult({ contents: convert(left.text, left.format, extension, operation === 'minify'), extension });
      }
    } catch (reason) {
      showFailure(reason instanceof ConfigError ? reason : new ConfigError('generic'));
    }
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.contents);
      setNotice('copied');
    } catch {
      setNotice('copyFailed');
    }
  }

  function download() {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([result.contents], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'configpilot-output.' + result.extension;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const labels: Record<Operation, string> = {
    validate: t('语法检查', 'Validate'), pretty: t('格式化 JSON', 'Format JSON'),
    minify: t('压缩 JSON', 'Minify JSON'), toJson: t('转为 JSON', 'Convert to JSON'),
    toYaml: t('转为 YAML', 'Convert to YAML'), compare: t('比较配置', 'Compare configurations'),
  };
  const actions: Operation[] = mode === 'compare' ? ['compare'] : left.format === 'json'
    ? ['validate', 'pretty', 'minify', 'toYaml'] : ['validate', 'toJson'];

  return <main>
    <header className="top">
      <strong><span className="mark" aria-hidden="true">{'{ }'}</span> ConfigPilot</strong>
      <button onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}>{t('English', '中文')}</button>
    </header>
    <div className="intro">
      <h1>{t('配置文件工作台', 'Configuration workspace')}</h1>
      <p>{t('在浏览器中检查、转换和比较 JSON、YAML 与 TOML。', 'Validate, convert, and compare JSON, YAML, and TOML in your browser.')}</p>
    </div>
    <nav aria-label={t('工作模式', 'Workspace mode')}>
      <button aria-pressed={mode === 'edit'} onClick={() => { if (mode !== 'edit') { setMode('edit'); clear(); } }}>{t('格式与转换', 'Format and convert')}</button>
      <button aria-pressed={mode === 'compare'} onClick={() => { if (mode !== 'compare') { setMode('compare'); clear(); } }}>{t('差异比较', 'Compare')}</button>
    </nav>
    <div className="panes">
      <Editor title={mode === 'compare' ? 'A' : t('输入', 'Input')} value={left} lang={lang}
        change={value => { setLeft(value); clear(); }} fail={reason => showFailure(Object.assign(reason, mode === 'compare' ? { side: 'A' } : {}))} />
      {mode === 'compare' && <Editor title="B" value={right} lang={lang}
        change={value => { setRight(value); clear(); }} fail={reason => showFailure(Object.assign(reason, { side: 'B' }))} />}
      {mode === 'edit' && <section className="panel editor">
        <div className="panel-header"><h2>{t('结果', 'Output')}</h2><ResultActions ready={!!result} lang={lang} copy={copy} download={download} /></div>
        <textarea className="output" aria-label={t('结果', 'Output')} readOnly spellCheck={false}
          placeholder={t('处理结果将在此显示', 'Results appear here')} value={result?.contents ?? ''} />
      </section>}
    </div>
    <div className="actionbar">{actions.map((operation, index) =>
      <button className={index === 0 ? 'primary' : ''} key={operation} onClick={() => run(operation)}>{labels[operation]}</button>)}</div>
    {error && <p role="alert">
      {error.side && `${error.side} · `}{(messages[error.code] ?? messages.generic)[lang === 'zh' ? 0 : 1]}
      {error.line !== undefined && ' ' + t(`第 ${error.line} 行，第 ${error.column ?? '?'} 列。`, `Line ${error.line}, column ${error.column ?? '?'}.`)}
    </p>}
    {notice && <p role="status">{notice === 'valid' ? t('语法有效。', 'Syntax is valid.') : notice === 'copied' ? t('已复制结果。', 'Output copied.') : t('剪贴板不可用，请使用导出。', 'Clipboard unavailable. Use Export.')}</p>}
    {mode === 'compare' && result && <section className="panel editor">
      <div className="panel-header"><h2>{t('差异结果', 'Differences')}</h2><ResultActions ready lang={lang} copy={copy} download={download} /></div>
      <textarea className="output" aria-label={t('差异结果', 'Differences')} readOnly spellCheck={false} value={result.contents} />
    </section>}
    <footer>{t('所有配置内容在本地处理。每份输入上限 256 KiB。', 'Configuration stays on this device. Each input is limited to 256 KiB.')}</footer>
  </main>;
}

function ResultActions({ ready, lang, copy, download }: { ready: boolean; lang: Lang; copy: () => Promise<void>; download: () => void }) {
  return <div className="controls">
    <button disabled={!ready} onClick={() => void copy()}>{lang === 'zh' ? '复制结果' : 'Copy output'}</button>
    <button disabled={!ready} onClick={download}>{lang === 'zh' ? '导出' : 'Export'}</button>
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
