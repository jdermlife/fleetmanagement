import { Capacitor, registerPlugin } from '@capacitor/core';

export interface ReceiptScanResult {
  cancelled: boolean;
  pageCount?: number;
  rawText?: string;
  merchant?: string;
  date?: string;
  amount?: number;
}

interface ReceiptScannerPlugin {
  scan(): Promise<ReceiptScanResult>;
}

const nativeReceiptScanner = registerPlugin<ReceiptScannerPlugin>('ReceiptScanner');

export function isReceiptScannerAvailable() {
  return Capacitor.isNativePlatform()
    && Capacitor.getPlatform() === 'ios'
    && Capacitor.isPluginAvailable('ReceiptScanner');
}

export async function scanReceipt() {
  if (!isReceiptScannerAvailable()) {
    throw new Error('Receipt scanning is available in the native iOS app.');
  }

  return nativeReceiptScanner.scan();
}
