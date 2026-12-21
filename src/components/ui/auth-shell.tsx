import Link from 'next/link';
import { cn } from '@/lib/utils';

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  className,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <main className={cn('flex min-h-dvh flex-col items-center justify-center px-4 py-12', className)}>
      <div className="w-full max-w-[400px]">
        <div className="mb-8 text-start">
          <Link href="/" className="inline-flex min-h-12 items-center gap-2 rounded-[var(--radius-md)]">
            {/* The mark's letter is decoration; without aria-hidden the link read «د دكان». */}
            <span
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--color-primary)] text-lg font-bold text-white"
            >
              د
            </span>
            <span className="text-h3 font-bold">دكان</span>
          </Link>
          <h1 className="mt-6 text-h2 font-bold">{title}</h1>
          {subtitle && <p className="mt-1.5 text-small text-[var(--color-text-secondary)]">{subtitle}</p>}
        </div>
        <div className="card rounded-[var(--radius-xl)] p-6 sm:p-8">{children}</div>
        {footer && <div className="mt-6 text-center text-small text-[var(--color-text-secondary)]">{footer}</div>}
      </div>
    </main>
  );
}
