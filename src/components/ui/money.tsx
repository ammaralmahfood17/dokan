import { cn } from '@/lib/utils';
import { moneyParts } from '@/lib/money';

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

/** Money — value then currency, ONCE. Reading order «1.500 BHD». */
export function Money({
  amount,
  currency = 'BHD',
  className,
}: {
  amount: number;
  currency?: string;
  className?: string;
}) {
  const { value, currency: code } = moneyParts(amount, currency);
  return (
    <span className={cn('whitespace-nowrap tabular-nums', className)}>
      <Num>{value}</Num> <span>{code}</span>
    </span>
  );
}
