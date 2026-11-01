import { cn } from '@/lib/utils';

/**
 * The POS confirm CTA. Primary = INK (v2.0), 52px tall — the one action a
 * cashier hits with a queue in front of them, and the spec's floor for POS
 * payment/confirm.
 *
 * Disabled is a NEUTRAL surface, not a faded ink fill: an empty cart must not
 * look like a live button (N9). Shows a spinner while submitting.
 */
export function CheckoutButton({
  loading,
  disabled,
  onClick,
  children,
  className,
}: {
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      /* audit T1 #21: the spinner is aria-hidden by design, so without aria-busy the button
         announced nothing while it worked - the one CTA where silence is expensive. */
      aria-busy={loading || undefined}
      onClick={onClick}
      disabled={disabled || loading}
      className={cn(
        'flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] px-4 text-base font-bold',
        'bg-[var(--color-ink)] text-white transition-colors duration-150',
        'enabled:hover:bg-[var(--color-primary-hover)] enabled:active:scale-[0.99]',
        'disabled:cursor-not-allowed disabled:bg-[var(--color-surface-sunken)] disabled:text-[var(--color-text-secondary)]',
        className
      )}
    >
      {loading && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:hidden" />
      )}
      {children}
    </button>
  );
}
