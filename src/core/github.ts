import { keyFiles, type RepoSnapshot } from './repo';

export class GitHubError extends Error {}

type Fetch = typeof fetch;
const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export function parseRepoUrl(input: string): { owner: string; repo: string } | null {
  const m =
    /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(
      input.trim(),
    );
  return m && !/^\.+$/.test(m[2]) ? { owner: m[1], repo: m[2] } : null;
}

async function get(fetcher: Fetch, url: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetcher(url, {
      headers: url.startsWith(API) ? { Accept: 'application/vnd.github+json' } : {},
    });
  } catch {
    throw new GitHubError('GitHub could not be reached. Check your connection and try again.');
  }
  if (res.ok) return res;
  if (res.status === 404)
    throw new GitHubError('Not found. Check the address, and that the repository is public.');
  if (
    res.status === 429 ||
    (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')
  ) {
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    const mins = reset ? Math.max(1, Math.ceil((reset * 1000 - Date.now()) / 60_000)) : 60;
    throw new GitHubError(
      `GitHub allows 60 lookups an hour without an account. Try again in ${mins} minute${mins > 1 ? 's' : ''}.`,
    );
  }
  if (res.status === 409) throw new GitHubError('This repository is empty.');
  throw new GitHubError(`GitHub answered with an error (${res.status}). Try again in a moment.`);
}

export async function fetchRepo(input: string, fetcher: Fetch = fetch): Promise<RepoSnapshot> {
  const id = parseRepoUrl(input);
  if (!id) throw new GitHubError('Enter a GitHub address such as github.com/owner/repo.');
  const base = `${id.owner}/${id.repo}`;
  const meta = (await (await get(fetcher, `${API}/repos/${base}`)).json()) as {
    full_name: string;
    description: string | null;
    default_branch: string;
    license: { spdx_id: string } | null;
  };
  const branch = meta.default_branch;
  const tree = (await (
    await get(fetcher, `${API}/repos/${base}/git/trees/${encodeURIComponent(branch)}?recursive=1`)
  ).json()) as {
    truncated: boolean;
    tree: { path: string; type: string; size?: number }[];
  };
  const files = tree.tree
    .filter((t) => t.type === 'blob')
    .map((t) => ({ path: t.path, size: t.size ?? 0 }));
  const contents: Record<string, string> = {};
  await Promise.all(
    keyFiles(files).map(async (path) => {
      const res = await get(
        fetcher,
        `${RAW}/${base}/${encodePath(branch)}/${encodePath(path)}`,
      ).catch(() => null);
      if (res) contents[path] = await res.text();
    }),
  );
  const spdx = meta.license?.spdx_id;
  return {
    name: meta.full_name,
    description: meta.description ?? '',
    license: spdx && spdx !== 'NOASSERTION' ? spdx : null,
    files,
    contents,
    truncated: tree.truncated,
  };
}

/** Loads one public file from its github.com/…/blob/… address. */
export async function fetchFile(
  input: string,
  fetcher: Fetch = fetch,
): Promise<{ name: string; text: string }> {
  const m =
    /^(?:https?:\/\/)?(?:github\.com\/([\w-]+\/[\w.-]+)\/(?:blob|raw)|raw\.githubusercontent\.com\/([\w-]+\/[\w.-]+))\/([^?#]+)/.exec(
      input.trim(),
    );
  if (!m)
    throw new GitHubError(
      'Enter the address of a file on GitHub, such as github.com/owner/repo/blob/main/app.py.',
    );
  const path = m[3];
  const text = await (await get(fetcher, `${RAW}/${m[1] ?? m[2]}/${path}`)).text();
  if (text.includes('\u0000')) throw new GitHubError('That is a binary file, not code.');
  return { name: decodeURIComponent(path.split('/').pop()!), text };
}
