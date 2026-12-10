import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import type { Json } from '@/lib/database.types';
import { getSiteUrl } from '@/lib/site-url';
import { getJwtExpiryMs } from '@/lib/jwt';
import { getPublicSupabaseConfig } from '@/lib/env/public';

/**
 * Super-admin surface helpers (server-only).
 *
 * SECURITY MODEL:
 * - Every page/route in /super-admin re-checks membership via
 *   `is_super_admin()` (SECURITY DEFINER RPC reading super_admins by
 *   auth.uid()) at request time — never trusts a session that was valid
 *   when a page loaded.
 * - The audit helper writes via service_role (the table is service_role-only;
 *   anon/authenticated have no grants). Every super-admin WRITE action must
 *   call `logSuperAdminAction` — a missing audit row is treated as a bug.
 */

/** httpOnly marker cookie set by /api/super-admin/impersonate and read by
 *  the dashboard layout + end route. Never exposed to page JS (2026-09-20
 *  hardening: the value alone must not authorize ending a session). */
export const MARKER_COOKIE = 'dokan-impersonation';
/** Non-secret browser hint used only to disable automatic token refresh. */
export const SUPPORT_MODE_COOKIE = 'dokan-support-mode';

/** Shape of the session objects we mint and store server-side ourselves. */
export type StoredSession = {
  access_token: string;
  /** Absent since W6-T3: a session we hold at rest never carries a refresh token. */
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
};

export type SuperAdminAction =
  | 'subscription.renew'
  | 'subscription.record_payment'
  | 'project.deactivate'
  | 'project.activate'
  | 'project.create'
  | 'project.archive'
  | 'project.hard_delete'
  | 'impersonation.start'
  | 'impersonation.end'
  | 'audit.view'
  // Amendment A5 (owner decision 3): manually confirming an account whose confirmation mail
  // cannot be delivered yet (SMTP pending).
  | 'user.confirm';

/** Returns the current user id if they are a super admin, else null. */
export async function getSuperAdminUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: isAdmin } = await supabase.rpc('is_super_admin');
  return isAdmin ? user.id : null;
}

/** Gate a server component / route handler. Redirects to /login if not admin. */
export async function requireSuperAdmin(): Promise<string> {
  const adminUserId = await getSuperAdminUserId();
  if (!adminUserId) redirect('/login');
  return adminUserId;
}

/** Write an audit entry (service_role — bypasses RLS on the log table). */
export async function logSuperAdminAction(input: {
  actorUserId: string;
  action: SuperAdminAction;
  targetProjectId?: string | null;
  targetUserId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.from('super_admin_audit_log').insert({
    actor_user_id: input.actorUserId,
    action: input.action,
    target_project_id: input.targetProjectId ?? null,
    target_user_id: input.targetUserId ?? null,
    metadata: (input.metadata ?? {}) as unknown as Json,
  });
  if (error) {
    // Logging must never silently fail — surface it loudly.
    console.error('[SuperAdmin] audit log insert failed:', error.message);
    throw new Error(`audit log failed: ${error.message}`);
  }
}

// ===========================================================================
// Phase C — impersonation ("login as" for support)
//
// HOW IT WORKS (investigated against the real Supabase admin API before
// building — see the live probe):
//   admin.generateLink({type:'magiclink'}) + verifyOtp(token_hash) mints a
//   short-lived session for the target user with NO password exposure. The
//   minted refresh token never leaves this process — it is never stored, and
//   the browser receives only the access token plus a deliberately unusable
//   local placeholder. The real target session is revoked in
//   endImpersonation(). The support window is min(15 min, remaining JWT life),
//   checked at runtime; it never extends a token's own lifetime.
//
// LIMITATION (reported explicitly): this requires the target user to not
// have MFA / TOTP enabled — verifyOtp with a magiclink token_hash bypasses
// password but not MFA. If a target has MFA on, the impersonation will fail
// at verifyOtp. Flagged, not silently handled.
// ===========================================================================

// W6-T3 (audit T2 #15 / A8): 30 -> 15 minutes. The matching DB constraint
// (impersonation_max_duration) is shortened in the same change, so the schema cannot accept what the
// code refuses.
const IMPERSONATION_TTL_MS = 15 * 60 * 1000;
const IMPERSONATION_TTL_TOLERANCE_MS = 5_000;

export type ImpersonationSession = {
  id: string;
  targetUserId: string;
  targetProjectId: string | null;
  targetEmail: string;
  expiresAt: string;
  expired: boolean;
};

/** Mint a session for the target and store both sessions (service_role). */
export async function startImpersonation(input: {
  actorUserId: string;
  actorSession: Json; // the super admin's CURRENT session — restored on end
  targetUserId: string;
  targetProjectId: string | null;
}): Promise<{
  sessionId: string;
  targetSession: {
    access_token: string;
    refresh_token: string;
    token_type: string;
    expires_in: number;
    expires_at: number;
    user: unknown;
  };
  expiresAt: string;
}> {
  const admin = createAdminClient();

  const { data: targetUser } = await admin.auth.admin.getUserById(input.targetUserId);
  if (!targetUser?.user?.email) throw new Error('target user not found');
  const targetEmail = targetUser.user.email;

  // Refuse platform admins. Impersonation exists to help a tenant, and a super admin needs no
  // help: minting a session for one would put a second admin's full privileges behind the
  // support banner and make the audit trail ambiguous about who acted.
  const { data: targetIsSuperAdmin } = await admin
    .from('super_admins')
    .select('user_id')
    .eq('user_id', input.targetUserId)
    .maybeSingle();
  if (targetIsSuperAdmin) throw new Error('TARGET_IS_SUPER_ADMIN');

  if (input.targetProjectId) {
    const { data: ownerMembership } = await admin
      .from('staff_members')
      .select('id')
      .eq('project_id', input.targetProjectId)
      .eq('user_id', input.targetUserId)
      .eq('role', 'owner')
      .maybeSingle();
    if (!ownerMembership) throw new Error('target is not the project owner');
  }

  // 1. Mint the owner session (no password involved).
  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: targetEmail,
    options: { redirectTo: `${getSiteUrl()}/dashboard` },
  });
  if (linkErr || !link?.properties?.hashed_token) {
    throw new Error(`generateLink failed: ${linkErr?.message ?? 'no token'}`);
  }

  const { url: supabaseUrl, anonKey } = getPublicSupabaseConfig();
  const verifier = createSupabaseClient(
    supabaseUrl,
    anonKey,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const { data: verified, error: verifyErr } = await verifier.auth.verifyOtp({
    type: 'magiclink',
    token_hash: link.properties.hashed_token,
  });
  if (verifyErr || !verified.session) {
    throw new Error(`verifyOtp failed: ${verifyErr?.message ?? 'no session'} (target may have MFA enabled)`);
  }

  const tokenExpiresAt = getJwtExpiryMs(verified.session.access_token);
  const tokenLifetime = tokenExpiresAt - Date.now();

  // 2026-10-19: this used to REFUSE any target whose Supabase JWT outlived the 15-minute
  // support window. Supabase's default access-token lifetime is 3600s, so the control fired
  // on every attempt and impersonation answered 503 «وضع الدعم متوقف بأمان» for everyone —
  // the feature was dead rather than safe.
  //
  // The invariant that actually matters is that the SESSION WE RECORD never outlives the
  // token: ttl = min(15 min, remaining token life). The DB constraint
  // (impersonation_max_duration) still caps the row, the refresh token is revoked below, and
  // the end route closes the session. What remains is inherent to Supabase: the target's
  // access token stays valid at the Auth server until its own exp, so the real guarantee is
  // "no extension beyond one token lifetime", not "15 minutes on every deployment".
  const ttlMs = Math.min(
    IMPERSONATION_TTL_MS,
    tokenLifetime - IMPERSONATION_TTL_TOLERANCE_MS
  );
  if (ttlMs < 60_000) {
    throw new Error('SUPABASE_JWT_EXPIRY_TOO_SHORT');
  }

  // DO NOT sign the session out here. `admin.signOut(token, 'local')` invalidates the
  // session at GoTrue: the JWT still parses, but `/auth/v1/user` answers
  // 403 `session_not_found`, and every server component resolves the user with
  // `supabase.auth.getUser()` -> the freshly written cookie is dead on arrival
  // (measured on production 2026-10-20). The refresh token never leaves this process
  // (the cookie carries the deliberate `non-refreshable-<id>` placeholder and
  // auto-refresh is off in support mode), and the session is revoked in
  // endImpersonation() before the row is closed.

  // Persist the admin session for restoration. The target JSON intentionally
  // contains no refresh token; the DB constraint enforces that invariant. The
  // email rides along so the dashboard banner does not need a GoTrue admin call
  // on every render (support mode) — it is not a secret on this table.
  // W6-T3 (A8 option A): keep the actor's ACCESS token only. The admin's browser still holds its own
  // session cookie, so restoration does not need a refresh token - and a refreshable credential for
  // the highest-privileged account must not sit in a plaintext column. The DB CHECK enforces it.
  const actorAccessToken = (input.actorSession as { access_token?: string } | null)?.access_token;
  if (typeof actorAccessToken !== 'string' || !actorAccessToken) {
    throw new Error('actor session carries no access token');
  }

  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  const { data: row, error: insErr } = await admin
    .from('impersonation_sessions')
    .insert({
      super_admin_user_id: input.actorUserId,
      target_user_id: input.targetUserId,
      target_project_id: input.targetProjectId,
      super_admin_session: { access_token: actorAccessToken },
      target_session: { access_token: verified.session.access_token, email: targetEmail },
      expires_at: expiresAt,
    })
    .select('id')
    .single();
  if (insErr || !row) throw new Error(`impersonation persist failed: ${insErr?.message}`);

  // The whole session is returned so the ROUTE can write the @supabase/ssr cookie
  // itself. Tokens must never transit page JS — that is the 2026-09-20 hardening
  // contract — so the browser only ever sees the Set-Cookie header.
  return {
    sessionId: row.id,
    targetSession: {
      access_token: verified.session.access_token,
      refresh_token: `non-refreshable-${row.id}`,
      token_type: verified.session.token_type ?? 'bearer',
      expires_in: Math.max(0, Math.floor(tokenLifetime / 1000)),
      expires_at: Math.floor(tokenExpiresAt / 1000),
      user: verified.session.user,
    },
    expiresAt,
  };
}

/** Look up the active impersonation row by marker cookie id. */
export async function getImpersonationById(
  sessionId: string
): Promise<ImpersonationSession | null> {
  if (!sessionId) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from('impersonation_sessions')
    .select('id, target_user_id, target_project_id, expires_at, ended_at, used_at, target_session')
    .eq('id', sessionId)
    .maybeSingle();
  if (!data || data.ended_at) return null;
  // W6-T3: the marker is single-use. `end/route.ts` already claimed "the id is dead once used"; this
  // is the enforcement - a consumed marker resolves to nothing, so it cannot be replayed.
  if (data.used_at) return null;
  const expired = new Date(data.expires_at as string).getTime() <= Date.now();

  // The email is stored at start so the banner does not pay a GoTrue admin round-trip on every
  // dashboard render. Rows written before that change fall back to the API.
  const storedEmail = (data.target_session as { email?: unknown } | null)?.email;
  let targetEmail = typeof storedEmail === 'string' ? storedEmail : '';
  if (!targetEmail) {
    const { data: targetUser } = await admin.auth.admin.getUserById(data.target_user_id as string);
    targetEmail = targetUser?.user?.email ?? 'unknown';
  }
  return {
    id: data.id as string,
    targetUserId: data.target_user_id as string,
    targetProjectId: data.target_project_id as string | null,
    targetEmail,
    expiresAt: data.expires_at as string,
    expired,
  };
}

/** End an impersonation: mark ended and return the stored sessions for
 *  cookie restoration (service_role). */
export async function endImpersonation(sessionId: string): Promise<{
  superAdminSession: Json | null;
  superAdminUserId: string;
  targetProjectId: string | null;
  targetUserId: string;
} | null> {
  const admin = createAdminClient();
  const { data: row } = await admin
    .from('impersonation_sessions')
    .select(
      'id, super_admin_session, super_admin_user_id, target_project_id, target_user_id, ended_at, expires_at, target_session'
    )
    .eq('id', sessionId)
    .maybeSingle();
  if (!row || row.ended_at) return null;
  // An EXPIRED marker has no business restoring the stored support token: the
  // 15-minute cap was enforced at start and in the layout, never on the way out.
  if (row.expires_at && new Date(row.expires_at as string).getTime() <= Date.now()) return null;

  // Kill the session we minted, now that support is over. Best-effort: the row still has to
  // be closed even if GoTrue is unreachable, and the access token dies at its own exp anyway.
  const targetToken = (row.target_session as { access_token?: string } | null)?.access_token;
  if (targetToken) {
    await admin.auth.admin.signOut(targetToken, 'local').catch(() => {});
  }

  const { error: updateError } = await admin
    .from('impersonation_sessions')
    .update({
      ended_at: new Date().toISOString(),
      // W6-T3: the marker is consumed HERE. `getImpersonationById` refuses a row with used_at set, so
      // a marker cookie cannot be replayed after its session ends.
      used_at: new Date().toISOString(),
      super_admin_session: {},
      target_session: {},
    })
    .eq('id', sessionId);
  if (updateError) throw new Error(`impersonation end failed: ${updateError.message}`);
  return {
    superAdminSession: (row.super_admin_session as Json | null) ?? null,
    superAdminUserId: row.super_admin_user_id as string,
    targetProjectId: row.target_project_id as string | null,
    targetUserId: row.target_user_id as string,
  };
}