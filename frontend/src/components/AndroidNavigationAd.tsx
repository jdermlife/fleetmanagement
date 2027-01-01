import { useLayoutEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'

import { mountAndroidNavigationBanner } from '../nativeAds'

export const BANNER_GAP = 8

interface AndroidNavigationAdProps {
  enabled: boolean
  height: number
  onHeightChange: (height: number) => void
}

export default function AndroidNavigationAd({ enabled, height, onHeightChange }: AndroidNavigationAdProps) {
  const [width, setWidth] = useState(0)
  const isAndroid = Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform()

  useLayoutEffect(() => {
    if (!isAndroid || !enabled) return

    const measure = () => {
      setWidth(window.innerWidth)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('resize', measure)
    }
  }, [enabled, isAndroid])

  useLayoutEffect(() => {
    onHeightChange(0)
    if (!isAndroid || !enabled || width <= 0) return

    const removeBanner = mountAndroidNavigationBanner(BANNER_GAP, onHeightChange)
    return () => {
      removeBanner()
      onHeightChange(0)
    }
  }, [enabled, isAndroid, width, onHeightChange])

  if (!isAndroid || !enabled || height <= 0) return null

  return (
    <aside
      aria-label="Advertisement"
      className="android-navigation-ad"
      style={{ height: height + BANNER_GAP * 2 }}
    />
  )
}
