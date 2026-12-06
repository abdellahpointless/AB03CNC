/**
 * Help text kept off the screen until it is wanted (you, 2026-12-06): it shows once the pointer has rested on what it
 * explains for HINT_DELAY, or keyboard focus has, in one styled box (index.css: .hover-hint), never the browser's own.
 * It is any element's long `title` (over HINT_MIN characters: a description; a button's short name stays the browser's
 * quick label) or its `data-hint`. One listener for the whole app, as pressFeedback: a component only sets a title.
 */
export const HINT_DELAY = 2000;
export const HINT_MIN = 40;

type Attrs = Pick<Element, 'getAttribute' | 'setAttribute' | 'removeAttribute'>;

/**
 * The hint an element carries, or null. A long title is moved to data-hint (the browser then shows no tooltip of its own)
 * and kept as aria-description for screen readers; a short one stays a title.
 */
export function hintOf(el: Attrs): string | null {
  const title = el.getAttribute('title');
  if (title !== null) {
    if (title.length > HINT_MIN) {
      el.setAttribute('data-hint', title);
      el.setAttribute('data-hint-title', '');
      el.setAttribute('aria-description', title);
      el.removeAttribute('title');
      return title;
    }
    // Its title is short again (the text changed): no stale hint over the browser's label.
    if (el.getAttribute('data-hint-title') !== null) {
      el.removeAttribute('data-hint');
      el.removeAttribute('data-hint-title');
      el.removeAttribute('aria-description');
    }
    return null;
  }
  return el.getAttribute('data-hint') || null;
}

export function installHoverHints(): void {
  if (typeof window === 'undefined') return;
  let box: HTMLDivElement | null = null;
  let anchor: Element | null = null;
  let timer = 0;

  const hide = () => {
    window.clearTimeout(timer);
    timer = 0;
    anchor?.removeAttribute('aria-describedby');
    anchor = null;
    box?.remove();
  };
  const show = (el: Element) => {
    const text = hintOf(el);
    if (!text || !el.isConnected) return hide();
    if (!box) {
      box = document.createElement('div');
      box.className = 'hover-hint';
      box.id = 'hover-hint';
      box.setAttribute('role', 'tooltip');
    }
    box.textContent = text;
    box.style.transform = '';
    document.body.appendChild(box);
    el.setAttribute('aria-describedby', box.id);
    // Under what it explains, or over it where the window ends; never past the window's sides.
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const m = 8;
    let top = r.bottom + 8;
    if (top + b.height > window.innerHeight - m && r.top - 8 - b.height >= m) top = r.top - 8 - b.height;
    const left = Math.max(m, Math.min(r.left + r.width / 2 - b.width / 2, window.innerWidth - m - b.width));
    box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };
  const arm = (el: Element | null) => {
    if (el === anchor) return;
    hide();
    if (!el || !hintOf(el)) return;
    anchor = el;
    timer = window.setTimeout(() => anchor === el && show(el), HINT_DELAY);
  };
  const carrier = (t: EventTarget | null) => (t instanceof Element ? t.closest('[title], [data-hint]') : null);

  document.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && arm(carrier(e.target)), { passive: true, capture: true });
  document.addEventListener('pointerout', (e) => !e.relatedTarget && hide(), { passive: true, capture: true });
  document.addEventListener('focusin', (e) => {
    const t = e.target as Element;
    if (t.matches?.(':focus-visible')) arm(carrier(t));
  });
  document.addEventListener('focusout', (e) => anchor && !anchor.contains(e.relatedTarget as Node | null) && hide());
  for (const type of ['pointerdown', 'wheel', 'scroll', 'blur'] as const) window.addEventListener(type, hide, { passive: true, capture: true });
  window.addEventListener('keydown', (e) => e.key === 'Escape' && hide(), { capture: true });
}
