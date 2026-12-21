/**
 * علامة دكان: تذكرة طلب بحافة مقطوعة على مربع رمّاني. Inlined so it costs no request.
 * Decorative by default: pass `label` only where the mark IS the label.
 */
export function DokanMark({ className, label }: { className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 81 81"
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <rect width="81" height="81" rx="18" fill="var(--color-primary)" />
      <path d="M24 18h33a3 3 0 0 1 3 3v43l-6.5-5-6.5 5-6.5-5-6.5 5-6.5-5-6.5 5V21a3 3 0 0 1 3-3Z" fill="var(--color-surface)" />
      <path d="M30 31h21M30 41h13" stroke="var(--color-primary)" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
