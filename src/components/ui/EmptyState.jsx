/** Calm empty / error states inside panels. */
export default function EmptyState({ icon: Icon, title, hint, action }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      {Icon ? <span className="mb-1 text-ink-muted"><Icon size={28} /></span> : null}
      <div className="text-sm font-semibold text-ink">{title}</div>
      {hint ? <div className="max-w-64 text-[13px] text-ink-muted">{hint}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function RowSkeletons({ count = 5 }) {
  return (
    <div className="flex flex-col gap-1" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-2.5 px-1.5 py-[7px]">
          <span className="skeleton h-[58px] w-[104px] shrink-0 rounded-[9px]" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="skeleton h-3 w-4/5" />
            <span className="skeleton h-2.5 w-1/2" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function Overline({ children }) {
  return <div className="px-1.5 pb-1 pt-2 text-[11px] font-bold uppercase tracking-[.06em] text-ink-muted">{children}</div>;
}
