import { cn, formatMoney } from '@/lib/utils';

/** Num — every counter, order number, time or amount that sits next to Arabic.
 *  <bdi dir="ltr"> isolates the digits so bidi never reorders «5 / 1» or «00 ·». */
export function Num({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <bdi dir="ltr" className={cn('tabular-nums', className)}>
      {children}
    </bdi>
  );
}

/**
 * Money — value then currency, ONCE. Reading order «1.500 BHD».
 *
 * It renders through `formatMoney()` (LRI…PDI) and NOT as two siblings inside the RTL
 * paragraph: two siblings swap places under bidi and the card showed «BHD 0.100» while the
 * option sheet showed «0.100 BHD» for the same product (found 2026-12-21).
 */
export function Money({
  amount,
  currency = 'BHD',
  className,
}: {
  amount: number;
  currency?: string;
  className?: string;
}) {
  return (
    <span className={cn('whitespace-nowrap tabular-nums', className)}>
      {formatMoney(amount, currency)}
    </span>
  );
}
