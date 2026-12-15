// `DataCollection` is exported by @sentry/core, not by @sentry/nextjs (v11.27).
// @sentry/nextjs pins the exact same core version, so the shapes cannot drift.
import type { DataCollection } from '@sentry/core';

/**
 * What the Sentry SDK is allowed to collect — one object, all three runtimes
 * (server, edge, browser instrumentation).
 *
 * v11 replaced `sendDefaultPii: false` with `dataCollection`, and every field
 * now defaults to TRUE. Left unset, the upgrade would silently re-enable the
 * collection the PII policy has always refused: cookies, Authorization headers,
 * URL query params (the table scan token `?k=`), DB query payloads, and local
 * stack-frame variables (a new v11 feature, on by default). `beforeSend` still
 * scrubs as a second line, but collection stops at the source here.
 *
 * Every switch is explicit on purpose: a new SDK minor that adds a category
 * should be a review item, not a default.
 */
export const SENTRY_DATA_COLLECTION: DataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
};
