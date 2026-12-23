import type { Frame, Trace } from '../../core/trace';

const base = (file: string) => file.split(/[/\\]/).pop() || file;

/** The call stack drawn as a route: where the program started, and the point to open first. */
export function Route({ trace, limit = 40 }: { trace: Trace; limit?: number }) {
  const owner =
    trace.errors.find((e) => trace.culprit && e.frames.includes(trace.culprit)) ?? trace.root;
  // Long library stretches add nothing, so each becomes one stop.
  const stops: (Frame | Frame[])[] = [];
  for (const frame of [...owner.frames].reverse()) {
    const last = stops.at(-1);
    if (frame.isApp || frame === trace.culprit) stops.push(frame);
    else if (Array.isArray(last)) last.push(frame);
    else stops.push([frame]);
  }
  const shown = stops.slice(-limit);
  if (!shown.length) return null;
  return (
    <ol className="route" aria-label="Calls, from the start of the program to the error">
      {shown.map((stop, i) => {
        if (Array.isArray(stop))
          return (
            <li key={i} className="stop stop-lib">
              {stop.length === 1
                ? 'Library or runtime code'
                : `${stop.length} library or runtime calls`}
              <span className="stop-file">
                {[...new Set(stop.map((f) => base(f.file) || f.fn))].slice(0, 3).join(', ')}
              </span>
            </li>
          );
        const here = stop === trace.culprit;
        return (
          <li
            key={i}
            className={here ? 'stop stop-here' : 'stop'}
            aria-current={here ? 'true' : undefined}
          >
            <span className="stop-name">
              {base(stop.file) || stop.fn}
              {stop.line !== null && `:${stop.line}`}
            </span>
            {stop.fn && base(stop.file) && <span className="stop-fn">{stop.fn}</span>}
            {here && <span className="stop-file">{stop.file}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function TraceSummary({ trace }: { trace: Trace }) {
  const { culprit, root, hint } = trace;
  return (
    <div className="stack">
      <div>
        <p className="lead">
          {culprit ? (
            <>
              Start at{' '}
              <code className="mark">
                {base(culprit.file) || culprit.fn}
                {culprit.line !== null && `:${culprit.line}`}
              </code>
              {!culprit.isApp &&
                '. None of the frames look like your own code, so this is the closest one'}
            </>
          ) : (
            'This message has no file or line, but the error is a known one.'
          )}
        </p>
        <p className="error-line">
          <strong>{root.type}</strong>
          {root.message && `: ${root.message}`}
        </p>
      </div>
      <Route trace={trace} />
      {hint && (
        <div className="hint">
          <h3>{hint.title}</h3>
          <p>{hint.why}</p>
          <p>{hint.check}</p>
        </div>
      )}
      {trace.errors.length > 1 && trace.runtime !== 'TypeScript compiler' && (
        <details>
          <summary>{trace.errors.length} linked errors, and this is the original one</summary>
          <ol className="plain">
            {trace.errors.map((e, i) => (
              <li key={i}>
                <strong>{e.type}</strong>
                {e.message && `: ${e.message}`}
              </li>
            ))}
          </ol>
        </details>
      )}
      {trace.runtime === 'TypeScript compiler' && trace.errors.length > 1 && (
        <p className="muted">
          {trace.errors.length - 1} more compiler errors follow. Fix this one first, because it may
          cause the others.
        </p>
      )}
    </div>
  );
}
