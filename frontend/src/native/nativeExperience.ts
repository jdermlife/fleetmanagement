import { Capacitor, registerPlugin } from '@capacitor/core';

export type NativeHapticStyle =
  | 'light'
  | 'medium'
  | 'heavy'
  | 'success'
  | 'warning'
  | 'error';

export interface SpotlightItem {
  identifier: string;
  title: string;
  description?: string;
  url: string;
}

interface NativeExperiencePlugin {
  haptic(options: { style: NativeHapticStyle }): Promise<void>;
  share(options: { url: string; text?: string }): Promise<{ completed: boolean }>;
  indexSpotlight(options: SpotlightItem): Promise<void>;
  removeSpotlight(options: { identifiers: string[] }): Promise<void>;
  setBadgeCount(options: { count: number }): Promise<void>;
  startLiveActivity(options: LiveActivityState & { title: string; route?: string }): Promise<{ activityIdentifier: string }>;
  updateLiveActivity(options: LiveActivityState & { activityIdentifier: string }): Promise<void>;
  endLiveActivity(options: { activityIdentifier?: string }): Promise<void>;
  consumePendingRoute(): Promise<{ route: string | null; backgroundRefreshRequested: boolean }>;
}

export interface LiveActivityState {
  message: string;
  progress: number;
  endAt?: string;
}

const nativeExperience = registerPlugin<NativeExperiencePlugin>('NativeExperience');

export function isNativeExperienceAvailable() {
  return Capacitor.isNativePlatform()
    && Capacitor.getPlatform() === 'ios'
    && Capacitor.isPluginAvailable('NativeExperience');
}

export async function triggerNativeHaptic(style: NativeHapticStyle = 'medium') {
  if (isNativeExperienceAvailable()) {
    await nativeExperience.haptic({ style });
  }
}

export async function shareNativeUrl(url: string, text?: string) {
  if (!isNativeExperienceAvailable()) {
    return { completed: false };
  }
  return nativeExperience.share({ url, text });
}

export async function indexNativeSpotlightItem(item: SpotlightItem) {
  if (isNativeExperienceAvailable()) {
    await nativeExperience.indexSpotlight(item);
  }
}

export async function removeNativeSpotlightItems(identifiers: string[]) {
  if (isNativeExperienceAvailable()) {
    await nativeExperience.removeSpotlight({ identifiers });
  }
}

export async function setNativeBadgeCount(count: number) {
  if (isNativeExperienceAvailable()) {
    await nativeExperience.setBadgeCount({ count: Math.max(0, Math.trunc(count)) });
  }
}

export async function startNativeLiveActivity(
  title: string,
  state: LiveActivityState,
  route = '/in-a-glance',
) {
  if (!isNativeExperienceAvailable()) {
    return null;
  }
  return nativeExperience.startLiveActivity({ title, route, ...state });
}

export async function updateNativeLiveActivity(activityIdentifier: string, state: LiveActivityState) {
  if (isNativeExperienceAvailable()) {
    await nativeExperience.updateLiveActivity({ activityIdentifier, ...state });
  }
}

export async function endNativeLiveActivity(activityIdentifier?: string) {
  if (isNativeExperienceAvailable()) {
    await nativeExperience.endLiveActivity({ activityIdentifier });
  }
}

export async function consumeNativePendingRoute() {
  if (!isNativeExperienceAvailable()) {
    return { route: null, backgroundRefreshRequested: false };
  }
  return nativeExperience.consumePendingRoute();
}