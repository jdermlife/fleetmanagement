import { useLayoutEffect, useState, type RefObject } from 'react'
import { Capacitor } from '@capacitor/core'

import { mountAndroidNavigationBanner } from '../nativeAds'

const BANNER_GAP = 8

interface AndroidNavigationAdProps {
  navigationRef: RefObject<HTMLElement>
  enabled: boolean
}

export default function AndroidNavigationAd({ navigationRef, enabled }: AndroidNavigationAdProps) {
  const [layout, setLayout] = useState({ top: 0, width: 0 })
  const [height, setHeight] = useState(0)
  const isAndroid = Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform()

  useLayoutEffect(() => {
    const navigation = navigationRef.current
    if (!isAndroid || !enabled || !navigation) return

    const measure = () => {
      const bounds = navigation.getBoundingClientRect()
      const top = Math.ceil(bounds.height)
      const width = Math.floor(bounds.width)
      setLayout((previous) => previous.top === top && previous.width === width
        ? previous
        : { top, width })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(navigation)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [enabled, isAndroid, navigationRef])

  useLayoutEffect(() => {
    setHeight(0)
    if (!isAndroid || !enabled || layout.top <= 0 || layout.width <= 0) return

    // Recreate the native overlay when navigation size or screen orientation changes.
    return mountAndroidNavigationBanner(layout.top + BANNER_GAP, setHeight)
  }, [enabled, isAndroid, layout])

  if (!isAndroid || !enabled || height <= 0) return null

  return (
    <aside
      aria-label="Advertisement"
      className="android-navigation-ad"
      style={{ height: height + BANNER_GAP * 2, top: `calc(${layout.top}px + env(safe-area-inset-top))` }}
    />
  )
}
