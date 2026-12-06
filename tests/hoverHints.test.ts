import { describe, expect, it } from 'vitest';
import { HINT_MIN, hintOf } from '../src/lib/hoverHints';

/** An element's attributes, as hintOf reads and writes them. */
const el = (attrs: Record<string, string>) => {
  const m = new Map(Object.entries(attrs));
  return { m, getAttribute: (k: string) => m.get(k) ?? null, setAttribute: (k: string, v: string) => void m.set(k, v), removeAttribute: (k: string) => void m.delete(k) };
};

describe('help text after a 2-second hover (you, 2026-12-06)', () => {
  const long = 'Shows the part as it is cut at this instant, without the vise, the tool or its paths.';

  it('takes a long title for the hint: the browser shows no tooltip of its own, screen readers still read it', () => {
    const e = el({ title: long });
    expect(hintOf(e)).toBe(long);
    expect(e.m.has('title')).toBe(false);
    expect(e.m.get('data-hint')).toBe(long);
    expect(e.m.get('aria-description')).toBe(long);
    // Asked again (the pointer back on it): the same hint.
    expect(hintOf(e)).toBe(long);
  });

  it('leaves a short title (a button\'s name) to the browser\'s quick label', () => {
    const e = el({ title: 'Delete this tool' });
    expect('Delete this tool'.length).toBeLessThanOrEqual(HINT_MIN);
    expect(hintOf(e)).toBeNull();
    expect(e.m.get('title')).toBe('Delete this tool');
  });

  it('drops a hint it took from a title that is short again', () => {
    const e = el({ title: long });
    hintOf(e);
    e.setAttribute('title', 'Play');
    expect(hintOf(e)).toBeNull();
    expect(e.m.has('data-hint')).toBe(false);
    expect(e.m.has('aria-description')).toBe(false);
  });

  it('reads a data-hint set on its own', () => {
    expect(hintOf(el({ 'data-hint': long }))).toBe(long);
    expect(hintOf(el({}))).toBeNull();
  });
});
