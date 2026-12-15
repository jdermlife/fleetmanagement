import type { PluginListenerHandle } from '@capacitor/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeCalendarEvent {
  title: string;
  startAt: string;
  endAt?: string;
  notes?: string;
  url?: string;
  isAllDay?: boolean;
  reminderMinutesBefore?: number;
}

interface NativeProductivityPlugin {
  addCalendarEvent(options: NativeCalendarEvent): Promise<{ eventIdentifier: string }>;
  startSpeechRecognition(options: { locale?: string }): Promise<{ started: boolean }>;
  stopSpeechRecognition(): Promise<void>;
  previewDocument(options: { url?: string; base64?: string; fileName?: string }): Promise<{ presented: boolean }>;
  shareDocument(options: { base64: string; fileName: string }): Promise<{ completed: boolean }>;
  setSecureValue(options: { key: string; value: string }): Promise<void>;
  getSecureValue(options: { key: string }): Promise<{ value: string | null }>;
  removeSecureValue(options: { key: string }): Promise<void>;
  addListener(
    eventName: 'speechResult',
    listener: (event: { transcript: string; isFinal: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechError',
    listener: (event: { message: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const nativeProductivity = registerPlugin<NativeProductivityPlugin>('NativeProductivity');

export function isNativeProductivityAvailable() {
  return Capacitor.isNativePlatform()
    && Capacitor.getPlatform() === 'ios'
    && Capacitor.isPluginAvailable('NativeProductivity');
}

export { nativeProductivity };

type NativeSpeechResultHandler = ((event: {
  results: ArrayLike<{ 0: { transcript: string } }>;
}) => void) | null;

type NativeSpeechErrorHandler = ((event: { error: string }) => void) | null;

export class NativeSpeechRecognitionAdapter {
  continuous = false;
  interimResults = false;
  lang = 'en-US';
  onend: (() => void) | null = null;
  onerror: NativeSpeechErrorHandler = null;
  onresult: NativeSpeechResultHandler = null;

  private handles: PluginListenerHandle[] = [];
  private stopped = false;

  start() {
    this.stopped = false;
    void this.begin();
  }

  stop() {
    this.stopped = true;
    void nativeProductivity.stopSpeechRecognition();
    void this.removeListeners();
    this.onend?.();
  }

  private async begin() {
    try {
      const resultHandle = await nativeProductivity.addListener('speechResult', (event) => {
        if (this.stopped || !event.isFinal) return;
        this.onresult?.({ results: [{ 0: { transcript: event.transcript } }] });
        this.stopped = true;
        void this.removeListeners();
        this.onend?.();
      });
      const errorHandle = await nativeProductivity.addListener('speechError', (event) => {
        if (this.stopped) return;
        this.onerror?.({ error: event.message.toLowerCase().includes('permission') ? 'not-allowed' : 'native-error' });
        this.stopped = true;
        void this.removeListeners();
        this.onend?.();
      });
      this.handles = [resultHandle, errorHandle];
      await nativeProductivity.startSpeechRecognition({ locale: this.lang });
    } catch (error) {
      this.onerror?.({
        error: error instanceof Error && error.message.toLowerCase().includes('permission')
          ? 'not-allowed'
          : 'native-error',
      });
      await this.removeListeners();
      this.onend?.();
    }
  }

  private async removeListeners() {
    const handles = this.handles;
    this.handles = [];
    await Promise.all(handles.map((handle) => handle.remove()));
  }
}