import {
  AdMob,
  AdmobConsentStatus,
  BannerAdPosition,
  BannerAdPluginEvents,
  BannerAdSize,
  type AdmobConsentInfo,
  type BannerAdOptions,
} from '@capacitor-community/admob'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'

const ANDROID_TEST_BANNER_ID = 'ca-app-pub-3940256099942544/6300978111'
const ANDROID_PRODUCTION_BANNER_ID = 'ca-app-pub-2001944410031596/5270129152'
const PRIVACY_OPTIONS_REQUIRED = 'REQUIRED'

let latestConsentInfo: AdmobConsentInfo | null = null
let consentInfoRequest: Promise<AdmobConsentInfo> | null = null
let adsInitialized = false
let bannerOperations: Promise<void> = Promise.resolve()

const isNativeAndroid = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'

const requestConsentInfo = async () => {
  if (latestConsentInfo) {
    return latestConsentInfo
  }

  if (!consentInfoRequest) {
    consentInfoRequest = AdMob.requestConsentInfo()
      .then((consentInfo) => {
        latestConsentInfo = consentInfo
        return consentInfo
      })
      .finally(() => {
        consentInfoRequest = null
      })
  }

  return consentInfoRequest
}

const getAndroidBannerConfig = () => {
  if (import.meta.env.DEV) {
    return { adId: ANDROID_TEST_BANNER_ID, isTesting: true }
  }

  const adId = import.meta.env.VITE_ADMOB_ANDROID_BANNER_ID?.trim()
  return {
    adId: adId || ANDROID_PRODUCTION_BANNER_ID,
    isTesting: false,
  }
}

export const initializeNativeAds = async () => {
  if (!isNativeAndroid()) {
    return false
  }

  if (adsInitialized) return true

  let consentInfo = await requestConsentInfo()
  if (consentInfo.isConsentFormAvailable && consentInfo.status === AdmobConsentStatus.REQUIRED) {
    consentInfo = await AdMob.showConsentForm()
    latestConsentInfo = consentInfo
  }

  if (!consentInfo.canRequestAds) {
    return false
  }

  const bannerConfig = getAndroidBannerConfig()
  await AdMob.initialize({ initializeForTesting: bannerConfig.isTesting })
  adsInitialized = true
  return true
}

function enqueueBannerOperation(operation: () => Promise<void>): void {
  bannerOperations = bannerOperations.then(operation).catch((error: unknown) => {
    console.error('[AdMob] Navigation banner failed:', error)
  })
}

export function mountAndroidNavigationBanner(
  top: number,
  onHeightChange: (height: number) => void,
): () => void {
  if (!isNativeAndroid()) return () => undefined

  let disposed = false
  let bannerRequested = false
  const listeners: PluginListenerHandle[] = []

  const remove = async () => {
    try {
      if (bannerRequested) await AdMob.removeBanner()
    } finally {
      await Promise.all(listeners.map((listener) => listener.remove()))
    }
  }

  enqueueBannerOperation(async () => {
    if (disposed || !await initializeNativeAds() || disposed) return

    try {
      listeners.push(await AdMob.addListener(BannerAdPluginEvents.SizeChanged, ({ height }) => {
        if (!disposed) onHeightChange(height)
      }))
      listeners.push(await AdMob.addListener(BannerAdPluginEvents.FailedToLoad, (error) => {
        console.error('[AdMob] Navigation banner could not load:', error)
        if (!disposed) onHeightChange(0)
      }))
      if (disposed) return

      const bannerConfig = getAndroidBannerConfig()
      const bannerOptions: BannerAdOptions = {
        adId: bannerConfig.adId,
        adSize: BannerAdSize.ADAPTIVE_BANNER,
        position: BannerAdPosition.TOP_CENTER,
        margin: top,
        isTesting: bannerConfig.isTesting,
      }
      bannerRequested = true
      await AdMob.showBanner(bannerOptions)
    } catch (error) {
      if (!disposed) onHeightChange(0)
      await remove()
      bannerRequested = false
      listeners.length = 0
      throw error
    }
  })

  return () => {
    disposed = true
    enqueueBannerOperation(remove)
  }
}

export const isPrivacyOptionsFormRequired = async () => {
  if (!isNativeAndroid()) {
    return false
  }

  const consentInfo = await requestConsentInfo()
  return consentInfo.privacyOptionsRequirementStatus === PRIVACY_OPTIONS_REQUIRED
}

export const showPrivacyOptionsForm = async () => {
  if (!isNativeAndroid()) {
    throw new Error('Privacy choices are only available in the Android app.')
  }

  const consentInfo = await requestConsentInfo()
  if (consentInfo.privacyOptionsRequirementStatus !== PRIVACY_OPTIONS_REQUIRED) {
    throw new Error('A privacy options form is not required for this user.')
  }

  await AdMob.showPrivacyOptionsForm()
}