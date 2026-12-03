import { describe, expect, it } from 'vitest';

import {
  getReachedBudgetAlertThresholds,
  hasReachedFinancialHealthAlert,
} from '../src/native/financialThresholdNotifications';

describe('financial threshold notifications', () => {
  it('returns every reached overall budget threshold', () => {
    expect(getReachedBudgetAlertThresholds(79.99)).toEqual([]);
    expect(getReachedBudgetAlertThresholds(80)).toEqual([80]);
    expect(getReachedBudgetAlertThresholds(94.99)).toEqual([80]);
    expect(getReachedBudgetAlertThresholds(95)).toEqual([80, 95]);
    expect(getReachedBudgetAlertThresholds(120)).toEqual([80, 95]);
  });

  it('requires 90 percent of the 1000-point Financial Health score', () => {
    expect(hasReachedFinancialHealthAlert(899.9)).toBe(false);
    expect(hasReachedFinancialHealthAlert(900)).toBe(true);
    expect(hasReachedFinancialHealthAlert(1000)).toBe(true);
  });
});
