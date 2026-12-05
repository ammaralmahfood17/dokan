import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { safeNextPath } from '@/lib/safe-redirect';

/**
 * Handles Supabase email confirmation / magic-link redirects.
 * Exchanges ?code= for a session cookie, then sends the user to onboarding.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  // Same hardened helper as /login (origin resolution + control-char rejection),
  // with tests — this copy was the one consumer that rolled its own check.
  const safeNext = safeNextPath(searchParams.get('next')) ?? '/onboarding';

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${safeNext}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth`);
}
