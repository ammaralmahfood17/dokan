import { describe, expect, it } from 'vitest';
import { anonOverBudget } from './proxy';

/**
 * The anonymous read budget (audit 2026-12-27).
 *
 * A customer's QR scan costs a handful of requests; walking every slug in the directory to
 * harvest catalogues costs thousands. The budget sits between those two shapes of traffic.
 */
describe('anonOverBudget', () => {
  it('lets a normal visit through', () => {
    const t = 1_000_000;
    for (let i = 0; i < 20; i++) expect(anonOverBudget('9.9.9.9', t)).toBe(false);
  });

  it('cuts off a walker once the budget is spent', () => {
    const t = 2_000_000;
    const budget = 5;
    for (let i = 0; i < budget; i++) expect(anonOverBudget('8.8.8.8', t, budget)).toBe(false);
    expect(anonOverBudget('8.8.8.8', t, budget)).toBe(true);
  });

  it('resets when the window rolls over', () => {
    const budget = 2;
    const t = 3_000_000;
    anonOverBudget('7.7.7.7', t, budget);
    anonOverBudget('7.7.7.7', t, budget);
    expect(anonOverBudget('7.7.7.7', t, budget)).toBe(true);
    expect(anonOverBudget('7.7.7.7', t + 60_001, budget)).toBe(false);
  });

  it('keeps budgets per address', () => {
    const budget = 1;
    const t = 4_000_000;
    expect(anonOverBudget('6.6.6.6', t, budget)).toBe(false);
    expect(anonOverBudget('6.6.6.6', t, budget)).toBe(true);
    expect(anonOverBudget('5.5.5.5', t, budget)).toBe(false);
  });
});
