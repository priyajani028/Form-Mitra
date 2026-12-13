import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { openPaper, paperAfterTurn, takesFocus } from '@/components/PaperPanel';
import { isTyping } from '@/lib/dom';
import { getSkill } from '@/lib/skills';
import { newSession, step } from '@/lib/engine';
import type { Interp, Session } from '@/lib/types';

/** The papers panel: when it takes focus, and that it never stands between the person and the screen. */

const YES: Interp = { intent: 'yes', text: 'yes' };
const NO: Interp = { intent: 'no', text: 'no' };
function atDocs(id: string): Session {
  let s = step(newSession('en'), { intent: 'service', text: '', value: id }).session;
  s = step(s, YES).session;
  for (const g of getSkill(id)!.gates) s = step(s, g.pass ? YES : NO).session;
  return s;
}

describe('panel focus', () => {
  it('takes focus on its first opening and when tapped open, never while the person is typing', () => {
    expect(takesFocus(true, {}, false)).toBe(true);
    expect(takesFocus(false, { tapped: true }, false)).toBe(true);
    // A turn that switches the open panel to another paper, or offers its alternatives, leaves focus where it is.
    expect(takesFocus(false, {}, false)).toBe(false);
    // The typing box keeps focus, however the panel was opened.
    expect(takesFocus(true, {}, true)).toBe(false);
    expect(takesFocus(false, { tapped: true }, true)).toBe(false);
  });

  it('knows the typing box from a button', () => {
    expect(isTyping({ tagName: 'INPUT' })).toBe(true);
    expect(isTyping({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTyping({ tagName: 'BUTTON' })).toBe(false);
    expect(isTyping(null)).toBe(false);
  });

  it('marks only a tap as tapped: a panel opened by a turn is not', () => {
    expect(openPaper('address_proof', false, true).tapped).toBe(true);
    expect(openPaper('address_proof').tapped).toBeUndefined();
    const offer = step(atDocs('income-certificate'), { intent: 'doc', text: '', docs: { address_proof: false }, confidence: 0.9 });
    const opened = paperAfterTurn(null, offer);
    expect(opened?.id).toBe('address_proof');
    expect(opened?.alts).toBe(true);
    expect(opened?.tapped).toBeUndefined();
  });
});

describe('panel backdrop', () => {
  it('lets taps through to the screen beneath', () => {
    const css = readFileSync(new URL('../../components/PaperPanel.css', import.meta.url), 'utf8');
    const rule = css.match(/\.pp-back\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/pointer-events:\s*none/);
    const tsx = readFileSync(new URL('../../components/PaperPanel.tsx', import.meta.url), 'utf8');
    expect(tsx).not.toMatch(/className="pp-back"[^>]*onClick/);
  });
});
