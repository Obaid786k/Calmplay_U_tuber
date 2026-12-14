import { toast } from 'sonner';
import { CheckIcon, InfoIcon, AlertIcon, ErrorIcon, CloseIcon } from '@/components/icons';
import { isPhoneNow } from '@/lib/useMedia';

const ICONS = { success: CheckIcon, info: InfoIcon, warning: AlertIcon, error: ErrorIcon };
// Quick, glanceable toasts. Hovering a toast pauses it (sonner), so it never vanishes mid-read.
const DURATION = { success: 1600, info: 1600, warning: 2400, error: 3200 };
// Toasts with a button (Undo, View, Open, Refresh) stay a little longer so the button can be pressed.
const WITH_ACTION = 4000;
// Phones: a snackbar, read at arm's length while doing something else — Material's 4–10 s range,
// a little quicker for plain confirmations (one shows at a time, a new one replaces it).
const PHONE_DURATION = { success: 3000, info: 3000, warning: 4000, error: 5000 };
const PHONE_WITH_ACTION = 6000;

function ToastCard({ id, type, title, detail, action }) {
  const Icon = ICONS[type];
  // A plain message is a small pill; a button (Undo…), a second line or a problem make it a card
  // that can be closed.
  const card = !!action || !!detail || type === 'warning' || type === 'error';
  return (
    <div className={`cp-toast cp-toast-${type}`} data-card={card ? '' : undefined} role={type === 'error' ? 'alert' : 'status'}>
      <span className="cp-toast-icon"><Icon size={14} strokeWidth={2.2} /></span>
      <div className="min-w-0">
        <div className="cp-toast-title">{title}</div>
        {detail ? <div className="cp-toast-detail">{detail}</div> : null}
      </div>
      {action ? (
        <button type="button" className="cp-toast-action" onClick={() => { action.onClick(); toast.dismiss(id); }}>
          {action.label}
        </button>
      ) : null}
      {card ? (
        <button type="button" className="ib ib-ghost ib-sm" aria-label="Dismiss" onClick={() => toast.dismiss(id)}>
          <CloseIcon size={12} strokeWidth={2} />
        </button>
      ) : null}
    </div>
  );
}

/**
 * The only way the app shows toasts. Pass `id` so repeats replace instead of stacking.
 * @param {'success'|'info'|'warning'|'error'} type
 * @param {string} title
 * @param {{ detail?: string, action?: {label:string,onClick:()=>void}, id?: string }} [opts]
 */
function show(type, title, opts = {}) {
  const phone = isPhoneNow();
  const duration = opts.action ? (phone ? PHONE_WITH_ACTION : WITH_ACTION) : (phone ? PHONE_DURATION : DURATION)[type];
  return toast.custom((id) => <ToastCard id={id} type={type} title={title} detail={opts.detail} action={opts.action} />, {
    id: opts.id,
    duration,
    unstyled: true,
  });
}

export const notify = {
  success: (title, opts) => show('success', title, opts),
  info: (title, opts) => show('info', title, opts),
  warning: (title, opts) => show('warning', title, opts),
  error: (title, opts) => show('error', title, opts),
};
