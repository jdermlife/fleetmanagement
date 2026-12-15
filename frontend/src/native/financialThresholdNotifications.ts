import { Capacitor, registerPlugin } from '@capacitor/core';

export type BudgetAlertThreshold = 80 | 95;

export interface FinancialThresholdNotificationInput {
  dedupeKey: string;
  title: string;
  body: string;
  route?: string;
  badgeCount?: number;
}

export interface FinancialThresholdNotificationResult {
  delivered: boolean;
  reason?: 'alreadyDelivered' | 'permissionDenied' | 'unavailable';
}

interface FinancialThresholdNotificationsPlugin {
  notify(
    options: FinancialThresholdNotificationInput,
  ): Promise<FinancialThresholdNotificationResult>;
}

const nativeNotifications = registerPlugin<FinancialThresholdNotificationsPlugin>(
  'FinancialThresholdNotifications',
);

export function getReachedBudgetAlertThresholds(
  utilizationPercent: number,
): BudgetAlertThreshold[] {
  if (!Number.isFinite(utilizationPercent)) {
    return [];
  }
  if (utilizationPercent >= 95) {
    return [80, 95];
  }
  if (utilizationPercent >= 80) {
    return [80];
  }
  return [];
}

export function hasReachedFinancialHealthAlert(score: number) {
  return Number.isFinite(score) && score >= 900;
}

export function isFinancialThresholdNotificationsAvailable() {
  return Capacitor.isNativePlatform()
    && Capacitor.getPlatform() === 'ios'
    && Capacitor.isPluginAvailable('FinancialThresholdNotifications');
}

export async function notifyFinancialThreshold(
  input: FinancialThresholdNotificationInput,
): Promise<FinancialThresholdNotificationResult> {
  if (!isFinancialThresholdNotificationsAvailable()) {
    return { delivered: false, reason: 'unavailable' };
  }

  return nativeNotifications.notify(input);
}
