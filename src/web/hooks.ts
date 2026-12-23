import { useEffect, useState } from 'react';

const kept = new Map<string, unknown>();

/** State that survives moving between pages, held in memory only and gone when the tab closes. */
export function useKept<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial));
  return [
    value,
    (next: T) => {
      kept.set(key, next);
      setValue(next);
    },
  ];
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title
      ? `${title} | DevPilot AI`
      : 'DevPilot AI: find the line that caused the error';
  }, [title]);
}

export const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Try again.';
export const plural = (n: number, word: string) =>
  `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
