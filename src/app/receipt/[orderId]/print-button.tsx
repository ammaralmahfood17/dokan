'use client';

import { Printer } from 'lucide-react';

/** The one client-side bit of the receipt: a browser print dialog. */
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="btn btn-primary btn-sm">
      <Printer className="h-4 w-4" aria-hidden="true" />
      طباعة
    </button>
  );
}
