'use client';

import Image from 'next/image';
import { Clock, Ghost, Instagram, MapPin, Music2 } from 'lucide-react';
import { deliveryLinks } from '@/lib/storefront-links';

/**
 * The shop's cover at the top of the public menu (Wave 0).
 *
 * Why it exists: the menu used to open with a name and a table number, which
 * reads as a price list. A shop is a place — logo, one line about it, when it
 * opens, where it is, and where to follow it. Every field is optional: a store
 * that fills none of them gets exactly the header it had before, so this is a
 * pure addition, not a redesign of the first screen.
 *
 * Design system v2.0: neutral ink, one warm surface, no gradient, no shadow on
 * a static card, logical properties only. The logo is the only image and it is
 * NOT the LCP element (it renders at 64px), so it stays lazy — the dish photo
 * below it carries the priority flag instead.
 */
export function MenuCover({
  name,
  logoUrl,
  tagline,
  openingHours,
  mapUrl,
  instagramUrl,
  snapchatUrl,
  tiktokUrl,
  deliveryApps,
}: {
  name: string;
  logoUrl: string | null;
  tagline: string | null;
  openingHours: string | null;
  mapUrl: string | null;
  instagramUrl: string | null;
  snapchatUrl: string | null;
  tiktokUrl: string | null;
  /** Wave 2 — the apps this shop already sells through. */
  deliveryApps?: Record<string, string> | null;
}) {
  const socials = [
    { href: instagramUrl, label: 'إنستقرام', Icon: Instagram },
    { href: snapchatUrl, label: 'سناب شات', Icon: Ghost },
    { href: tiktokUrl, label: 'تيك توك', Icon: Music2 },
  ].filter((s): s is { href: string; label: string; Icon: typeof Instagram } =>
    Boolean(s.href && /^https?:\/\//i.test(s.href))
  );
  const hasMeta = Boolean(openingHours || mapUrl || socials.length > 0 || deliveryLinks(deliveryApps).length > 0);
  // Nothing to say beyond the name: the sticky header already says it.
  if (!tagline && !hasMeta) return null;
  const apps = deliveryLinks(deliveryApps);

  return (
    <section className="menu-shell px-4 pt-3" aria-label={`عن ${name}`}>
      <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
        <div className="flex items-center gap-3">
          {logoUrl && (
            <Image
              src={logoUrl}
              alt=""
              width={128}
              height={128}
              sizes="64px"
              quality={70}
              className="h-16 w-16 shrink-0 rounded-[var(--radius-md)] object-cover"
            />
          )}
          <div className="min-w-0">
            {tagline && (
              <p className="text-small leading-[1.6] text-[var(--color-text-secondary)]">{tagline}</p>
            )}
          </div>
        </div>

        {hasMeta && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {openingHours && (
              <span className="inline-flex min-h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-surface-sunken)] px-2.5 text-caption text-[var(--color-text-secondary)]">
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="line-clamp-2">{openingHours}</span>
              </span>
            )}
            {mapUrl && /^https?:\/\//i.test(mapUrl) && (
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] px-2.5 text-caption font-semibold text-[var(--color-text)] hover:bg-[var(--color-hover)]"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                الموقع
              </a>
            )}
            {apps.map((a) => (
              <a
                key={a.key}
                href={a.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-8 items-center rounded-[var(--radius-sm)] bg-[var(--color-primary-tint)] px-2.5 text-caption font-semibold text-[var(--color-primary)] hover:bg-[var(--color-primary-tint-strong)]"
              >
                اطلب من {a.label}
              </a>
            ))}
            {socials.map(({ href, label, Icon }) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                title={label}
                className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] text-[var(--color-text)] hover:bg-[var(--color-hover)]"
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </a>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
