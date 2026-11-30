/**
 * One confirmation for every spend in the game (impeccable critique 2026-11-27): what it is, what
 * it costs and who pays, the balance before and after, and whether it can be undone. Shared hours,
 * a tribe's war or a ludus's ground cannot be taken back, so they must never go on one tap.
 */
import { confirm } from '@/stores/ui';

export function confirmSpend(o: {
  title: string;
  /** What happens, in one sentence. */
  what?: string;
  /** "6 h", "200 denarii", "Free". */
  cost: string;
  /** "Ferrum Vincit's hours", "your own hours", "your wallet". */
  payer: string;
  before?: string;
  after?: string;
  /** It cannot be undone or moved. */
  permanent?: boolean;
  confirmLabel: string;
  destructive?: boolean;
}): Promise<boolean> {
  const balance = o.before && o.after ? ` (${o.before} → ${o.after})` : '';
  const message = [
    o.what,
    o.cost === 'Free' ? 'Free.' : `${o.cost} from ${o.payer}${balance}.`,
    o.permanent ? 'It cannot be undone.' : null,
  ]
    .filter(Boolean)
    .join('\n\n');
  return confirm({
    title: o.title,
    message,
    confirmLabel: o.confirmLabel,
    destructive: o.destructive,
  });
}
