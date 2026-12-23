import { useId, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { MAX_INPUT } from '../../core/api';
import { fetchFile } from '../../core/github';
import { messageOf } from '../hooks';
import { Notice } from './ui';

export interface CodeInputHandle {
  goToLine(line: number): void;
}
interface Props {
  label: string;
  value: string;
  onChange: (text: string, filename?: string) => void;
  placeholder: string;
  example?: { text: string; filename?: string };
  /** Shows file and GitHub loading. */
  loadable?: boolean;
  rows?: number;
  ref?: Ref<CodeInputHandle>;
}

export function CodeInput({
  label,
  value,
  onChange,
  placeholder,
  example,
  loadable,
  rows = 22,
  ref,
}: Props) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [askUrl, setAskUrl] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useImperativeHandle(ref, () => ({
    goToLine(line) {
      const el = area.current;
      if (!el) return;
      const lines = value.split('\n');
      const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
      el.focus();
      el.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
      el.scrollTop = Math.max(0, (line - 4) * parseFloat(getComputedStyle(el).lineHeight));
      el.scrollIntoView({ block: 'nearest' });
    },
  }));

  const take = (text: string, name?: string) => {
    setError('');
    onChange(text, name);
  };
  const openFile = async (file?: File) => {
    if (!file) return;
    if (file.size > 1_000_000)
      return setError('That file is over 1 MB. Paste the part you need instead.');
    const text = await file.text();
    if (text.includes('\u0000')) return setError('That is a binary file, not code.');
    take(text, file.name);
  };
  const openUrl = async () => {
    setBusy(true);
    setError('');
    try {
      const file = await fetchFile(url);
      take(file.text, file.name);
      setAskUrl(false);
      setUrl('');
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="code-input"
      onDragOver={(e) => loadable && e.preventDefault()}
      onDrop={(e) => {
        if (!loadable || !e.dataTransfer.files.length) return;
        e.preventDefault();
        void openFile(e.dataTransfer.files[0]);
      }}
    >
      <div className="bar">
        <label htmlFor={id}>{label}</label>
        <span className="bar-actions">
          {loadable && (
            <>
              <button type="button" className="quiet" onClick={() => picker.current?.click()}>
                Open file
              </button>
              <input
                ref={picker}
                type="file"
                hidden
                aria-label="Open a code file"
                onChange={(e) => {
                  void openFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="quiet"
                aria-expanded={askUrl}
                onClick={() => setAskUrl(!askUrl)}
              >
                From GitHub
              </button>
            </>
          )}
          {value ? (
            <button type="button" className="quiet" onClick={() => take('', '')}>
              Clear
            </button>
          ) : (
            example && (
              <button
                type="button"
                className="quiet"
                onClick={() => take(example.text, example.filename)}
              >
                Try an example
              </button>
            )
          )}
        </span>
      </div>
      {askUrl && (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void openUrl();
          }}
        >
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="github.com/owner/repo/blob/main/file.ts"
            aria-label="Address of a file on GitHub"
            autoFocus
          />
          <button type="submit" disabled={busy || !url.trim()}>
            {busy ? 'Loading' : 'Load'}
          </button>
        </form>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <textarea
        id={id}
        ref={area}
        value={value}
        rows={rows}
        onChange={(e) => take(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
      />
      {value.length > MAX_INPUT && (
        <p className="muted small">
          {value.length.toLocaleString('en')} characters. The checks cover all of it, but AI answers
          take up to {MAX_INPUT.toLocaleString('en')}.
        </p>
      )}
    </div>
  );
}
