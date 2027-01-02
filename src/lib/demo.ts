/**
 * The public demo store.
 *
 * Its table token is already public: the landing page's «شاهد قائمة حقيقية» CTA carries it in
 * the URL fragment (`#k=`, which never goes upstream). But the direct URL
 * `/demo/menu/table-1` had no token, so the demo could be browsed and added to but never
 * ordered — the page a curious visitor actually lands on (critique 2027-01-02, F2).
 *
 * Keeping the three values in one place lets the landing link and the demo menu agree.
 */
export const DEMO_PROJECT_SLUG = 'demo';
export const DEMO_TABLE_SLUG = 'table-1';
export const DEMO_TABLE_TOKEN = '31c9c2aba39e9dd673d819718de1081f';
