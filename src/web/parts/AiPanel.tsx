import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { MAX_INPUT, type RunRequest } from '../../core/api';
import { findSecrets } from '../../core/secrets';
import { ApiError, runAi } from '../client';
import { messageOf, plural, useKept } from '../hooks';
import { useSession } from '../session';
import { Markdown } from './Markdown';
import { CopyButton, Notice } from './ui';

interface Props {
  request: Omit<RunRequest, 'save'>;
  /** The button text, for example "Explain with AI". */
  action: string;
  promise: string;
}

export function AiPanel({ request, action, promise }: Props) {
  const { session, loading, setRemaining, refresh } = useSession();
  const { pathname } = useLocation();
  const [question, setQuestion] = useKept(`${request.tool}:question`, '');
  const [output, setOutput] = useKept(`${request.tool}:output`, '');
  const [save, setSave] = useKept('save', true);
  const [state, setState] = useState<'idle' | 'running' | 'done'>('idle');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const stop = useRef<AbortController>(null);
  useEffect(() => () => stop.current?.abort(), []);

  const material = `${request.input}\n${request.context ?? ''}\n${question}`;
  const secrets = useMemo(() => findSecrets(material).length, [material]);
  const empty = !request.input.trim();
  const tooLong =
    request.input.length > MAX_INPUT || (request.context?.length ?? 0) > MAX_INPUT / 2;

  const start = async () => {
    const control = new AbortController();
    stop.current = control;
    setState('running');
    setOutput('');
    setError('');
    setNote('');
    let text = '';
    try {
      const run: RunRequest = { ...request, question: question.trim() || undefined, save };
      for await (const event of runAi(run, control.signal)) {
        if (event.type === 'text') setOutput((text += event.text));
        else if (event.type === 'error') setError(event.message);
        else if (event.type === 'done') {
          setRemaining(event.remaining);
          setNote(
            [
              event.id && 'Saved to your history.',
              event.cutOff && 'The answer reached the length limit, so the end is missing.',
            ]
              .filter(Boolean)
              .join(' '),
          );
        }
      }
    } catch (err) {
      if (!control.signal.aborted) {
        setError(messageOf(err));
        if (err instanceof ApiError && err.status === 401) void refresh();
      }
    }
    if (stop.current === control) setState('done');
  };

  let controls;
  if (loading) controls = null;
  else if (!session)
    controls = (
      <p className="muted">
        The server cannot be reached, so AI answers are off. The checks still work.
      </p>
    );
  else if (!session.ai.available)
    controls = (
      <p className="muted">
        AI is not set up on this server. The owner can turn it on by adding an API key.
      </p>
    );
  else if (!session.user)
    controls = (
      <p>
        <Link className="button" to="/signup" state={{ from: pathname }}>
          Create a free account
        </Link>{' '}
        <span className="muted">
          or{' '}
          <Link to="/login" state={{ from: pathname }}>
            sign in
          </Link>
          . What you typed will still be here.
        </span>
      </p>
    );
  else
    controls = (
      <>
        <label className="field">
          <span>Anything specific you want to know? (optional)</span>
          <input
            type="text"
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </label>
        {secrets > 0 && (
          <Notice kind="warn">
            {plural(secrets, 'possible secret')} found. {secrets === 1 ? 'It is' : 'They are'}{' '}
            removed before the text is sent.
          </Notice>
        )}
        <div className="run-row">
          {state === 'running' ? (
            <button type="button" className="button" onClick={() => stop.current?.abort()}>
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="button"
              disabled={empty || tooLong}
              onClick={() => void start()}
            >
              {action}
            </button>
          )}
          <label className="check">
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />{' '}
            Save to history
          </label>
          <span className="muted small">
            {session.ai.remaining} of {session.ai.dailyLimit} left today
          </span>
        </div>
      </>
    );

  return (
    <section className="ai" aria-label="AI answer">
      <h2>{promise}</h2>
      {controls}
      {error && <Notice kind="error">{error}</Notice>}
      {state === 'running' && !output && (
        <p className="muted" role="status">
          Waiting for the first words
        </p>
      )}
      {output && (
        <div className="answer" aria-busy={state === 'running'}>
          <Markdown text={output} />
          {state !== 'running' && (
            <div className="run-row">
              <CopyButton text={output} label="Copy answer" />
              <span className="muted small" role="status">
                {note} AI can be wrong, so check it before you use it.
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
