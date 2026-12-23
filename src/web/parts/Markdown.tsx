import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { memo, useMemo } from 'react';
import { CopyButton } from './ui';

// Model output is untrusted. Images are blocked too, because loading one could send data to its host.
const clean = (html: string) =>
  DOMPurify.sanitize(html, {
    ALLOWED_TAGS:
      'p h1 h2 h3 h4 h5 h6 ul ol li a strong em del code pre blockquote table thead tbody tr th td br hr'.split(
        ' ',
      ),
    ALLOWED_ATTR: ['href', 'start', 'align'],
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
  });

const Html = memo(({ html }: { html: string }) => (
  <div dangerouslySetInnerHTML={{ __html: html }} />
));

export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(
    () =>
      marked
        .lexer(text)
        .map((token) =>
          token.type === 'code'
            ? { code: token.text as string, lang: (token.lang as string | undefined) ?? '' }
            : { html: clean(marked.parser([token])) },
        ),
    [text],
  );
  return (
    <div className="markdown">
      {blocks.map((b, i) =>
        'code' in b ? (
          <div className="code-block" key={i}>
            <div className="code-head">
              <span>{b.lang || 'Text'}</span>
              <CopyButton text={b.code ?? ''} />
            </div>
            <pre tabIndex={0}>
              <code>{b.code}</code>
            </pre>
          </div>
        ) : (
          <Html key={i} html={b.html ?? ''} />
        ),
      )}
    </div>
  );
}
