/**
 * Fixed lines of the /start screen (no value of the applicant's in them), so their audio is made ready before it is
 * needed and kept in memory for the next applicant.
 */
import type { Lang, Say } from '@/lib/types';
import { t } from '@/lib/i18n';
import { ACK_IDS } from '@/lib/modelReply';

export const greetLine = (l: Lang): Say => ({ key: 'greet', text: t(l, 'greet'), fixed: true });
/** Said once while the model is still working on a turn (lib/turn/modelCall.ts HOLD_AFTER_MS). */
export const holdLine = (l: Lang): Say => ({ key: 'hold.ok', text: t(l, 'hold.ok'), fixed: true });
/** The acknowledgements a model may pick (lib/modelReply.ts ACK_IDS): fixed lines, so they are made ready like the greeting. */
export const ackLines = (l: Lang): Say[] => ACK_IDS.map((id) => ({ key: `ack.${id}`, text: t(l, `ack.${id}`), fixed: true }));
/** Made ready before the first tap, and again when the language changes on the welcome screen. */
export const readyLines = (l: Lang): Say[] => [greetLine(l), holdLine(l), ...ackLines(l)];
