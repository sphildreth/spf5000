import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { buildBackgroundStyle, getDefaultDisplayConfig, reportPlaybackProgress } from '../api/display'
import type {
  BackgroundFillMode,
  DisplayConfig,
  DisplayPlaylist,
  PlaylistItem,
} from '../api/types'

type LayerStage = 'hidden' | 'prepped' | 'visible' | 'incoming' | 'outgoing'

interface DisplayLayer {
  item: PlaylistItem | null
  stage: LayerStage
}

interface DisplayBackgroundPresentation {
  resolvedMode: ResolvedBackgroundFillMode
  style: CSSProperties
}

type ResolvedBackgroundFillMode = Exclude<BackgroundFillMode, 'adaptive_auto'>

// Fallback pacing used when a slide cannot be shown, so the playback loop can never stall.
const TRANSITION_RETRY_DELAY_MS = 1_000
const LOAD_RETRY_DELAY_MS = 5_000
// A broken derivative must not be retried forever: after this many attempts the engine consumes
// the position and moves on. The same budget applies to the first frame during boot.
const MAX_ASSET_LOAD_ATTEMPTS = 3
const MAX_BOOT_LOAD_ATTEMPTS = 5
const PRELOAD_TIMEOUT_MS = 12_000
const MAX_PRELOAD_CACHE_ENTRIES = 8

const INITIAL_LAYERS: DisplayLayer[] = [
  { item: null, stage: 'hidden' },
  { item: null, stage: 'hidden' },
]

const EMPTY_PLAYLIST: DisplayPlaylist = {
  collection_id: null,
  collection_name: null,
  shuffle_enabled: false,
  playlist_revision: 'empty',
  playback_mode: '',
  playback_cycle_id: '',
  playback_position: 0,
  profile: getDefaultDisplayConfig(),
  items: [],
  sleep_schedule: null,
}

interface BootPlaylistResult {
  idleMessage: {
    kicker: string
    title: string
    detail: string
    secondary?: string
    tone: 'booting' | 'empty' | 'error'
    animateDots?: boolean
  }
  loading: false
  error: null
}

interface SlideshowCallbacks {
  onBootMessage: (msg: BootPlaylistResult['idleMessage']) => void
  /**
   * Called when the current playback cycle is exhausted. The backend owns ordering (ADR 0024), so
   * the engine asks for a refreshed playlist and reads the next cycle off `playlistRef`.
   */
  onCycleComplete: () => Promise<void>
}

interface SlideshowEngineOptions {
  /** A preview walks the served order but never advances the server cursor (ADR 0026). */
  reportProgress?: boolean
}

export function useSlideshowEngine(
  callbacks: SlideshowCallbacks,
  options: SlideshowEngineOptions = {},
) {
  const [playlist, setPlaylist] = useState<DisplayPlaylist>(EMPTY_PLAYLIST)
  const [layers, setLayers] = useState<DisplayLayer[]>(INITIAL_LAYERS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const configRef = useRef<DisplayConfig>(getDefaultDisplayConfig())
  const playlistRef = useRef<DisplayPlaylist>(EMPTY_PLAYLIST)
  const layersRef = useRef<DisplayLayer[]>(INITIAL_LAYERS)
  const activeLayerRef = useRef(0)
  const currentIndexRef = useRef(0)
  const startedRef = useRef(false)
  const transitionRef = useRef(false)
  const advanceTimerRef = useRef<number | null>(null)
  const finalizeTimerRef = useRef<number | null>(null)
  const isSleepingRef = useRef(false)
  const isFullscreenAlertActiveRef = useRef(false)
  const reportProgressRef = useRef(options.reportProgress ?? true)
  const bootingRef = useRef(false)
  // The cycle id of the last photograph that actually committed. A playlist whose cycle id no
  // longer matches means a refresh dealt a fresh pass while we were dwelling.
  const committedCycleIdRef = useRef('')
  const progressFailureCountRef = useRef(0)
  const needsReanchorRef = useRef(false)
  const failedAssetAttemptsRef = useRef<Map<string, number>>(new Map())
  const preloadCacheRef = useRef<Map<string, Promise<void>>>(new Map())

  useEffect(() => {
    playlistRef.current = playlist
  }, [playlist])

  useEffect(() => {
    layersRef.current = layers
  }, [layers])

  useEffect(() => {
    reportProgressRef.current = options.reportProgress ?? true
  }, [options.reportProgress])

  const clearTimers = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current)
      advanceTimerRef.current = null
    }
    if (finalizeTimerRef.current !== null) {
      window.clearTimeout(finalizeTimerRef.current)
      finalizeTimerRef.current = null
    }
  }, [])

  const preloadImageCached = useCallback((src: string): Promise<void> => {
    const cached = preloadCacheRef.current.get(src)
    if (cached) return cached

    const promise = preloadImage(src).catch((caught: unknown) => {
      preloadCacheRef.current.delete(src)
      throw caught
    })
    preloadCacheRef.current.set(src, promise)
    while (preloadCacheRef.current.size > MAX_PRELOAD_CACHE_ENTRIES) {
      const oldest = preloadCacheRef.current.keys().next().value
      if (oldest === undefined) break
      preloadCacheRef.current.delete(oldest)
    }
    return promise
  }, [])

  const prefetchItem = useCallback(
    (item: PlaylistItem | undefined) => {
      if (!item?.display_url) return
      void preloadImageCached(item.display_url).catch(() => undefined)
    },
    [preloadImageCached],
  )

  const recordAssetFailure = useCallback((item: PlaylistItem): number => {
    const attempts = (failedAssetAttemptsRef.current.get(item.asset_id) ?? 0) + 1
    failedAssetAttemptsRef.current.set(item.asset_id, attempts)
    return attempts
  }, [])

  const reportCommittedAsset = useCallback(
    (assetId: string, collectionId?: string | null, cycleId?: string | null) => {
      if (!reportProgressRef.current) return
      void reportPlaybackProgress(assetId, collectionId, cycleId).then((response) => {
        if (response?.accepted) {
          progressFailureCountRef.current = 0
          return
        }
        progressFailureCountRef.current += 1
        // One dropped report is absorbed by the server's look-ahead. Two in a row mean the client
        // and the cursor have diverged, so the next advance re-anchors on the server's position.
        if (progressFailureCountRef.current >= 2) {
          needsReanchorRef.current = true
        }
      })
    },
    [],
  )

  const scheduleAdvance = useCallback(
    (delayMs: number) => {
      clearTimers()
      if (isSleepingRef.current || isFullscreenAlertActiveRef.current) return
      advanceTimerRef.current = window.setTimeout(() => {
        void advanceToNext()
      }, Math.max(delayMs, 1000))
    },
    [clearTimers],
  )

  const transitionToItem = useCallback(
    async (nextIndex: number) => {
      if (isSleepingRef.current || isFullscreenAlertActiveRef.current) return
      if (bootingRef.current) return
      // Bail out without consuming anything: a skipped pick must not burn a position in the cycle.
      if (transitionRef.current) {
        scheduleAdvance(TRANSITION_RETRY_DELAY_MS)
        return
      }
      const playlist = playlistRef.current
      const nextItem = playlist.items[nextIndex]
      if (!nextItem) {
        scheduleAdvance(LOAD_RETRY_DELAY_MS)
        return
      }

      // Capture the cycle and collection at transition start. A playlist refresh may land while
      // the image is preloading; the committed photograph still belongs to this cycle.
      const cycleId = playlist.playback_cycle_id
      const collectionId = playlist.collection_id

      try {
        await preloadImageCached(nextItem.display_url)
      } catch {
        if (isSleepingRef.current || isFullscreenAlertActiveRef.current) return
        const attempts = recordAssetFailure(nextItem)
        if (attempts >= MAX_ASSET_LOAD_ATTEMPTS) {
          failedAssetAttemptsRef.current.delete(nextItem.asset_id)
          // Consume the unreadable position so one file cannot block the rest of the collection.
          reportCommittedAsset(nextItem.asset_id, collectionId, cycleId)
          currentIndexRef.current = nextIndex
          scheduleAdvance(TRANSITION_RETRY_DELAY_MS)
          return
        }
        scheduleAdvance(LOAD_RETRY_DELAY_MS)
        return
      }
      failedAssetAttemptsRef.current.delete(nextItem.asset_id)
      if (isSleepingRef.current || isFullscreenAlertActiveRef.current) return
      if (transitionRef.current) {
        scheduleAdvance(TRANSITION_RETRY_DELAY_MS)
        return
      }

      const currentLayerIndex = activeLayerRef.current
      const incomingLayerIndex = currentLayerIndex === 0 ? 1 : 0
      const finalizeDelayMs = getTransitionFinalizeDelayMs(configRef.current)
      transitionRef.current = true

      setLayers((current) =>
        current.map((layer, index) => {
          if (index === incomingLayerIndex) return { item: nextItem, stage: 'prepped' }
          if (index === currentLayerIndex) return { ...layer, stage: 'visible' }
          return layer
        }),
      )

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setLayers((current) =>
            current.map((layer, index) => {
              if (index === incomingLayerIndex) return { ...layer, stage: 'incoming' }
              if (index === currentLayerIndex) return { ...layer, stage: 'outgoing' }
              return layer
            }),
          )
        })
      })

      finalizeTimerRef.current = window.setTimeout(() => {
        activeLayerRef.current = incomingLayerIndex
        // Resolve the committed item in the current playlist; a reconcile may have shifted it.
        const currentPlaylist = playlistRef.current
        const indexInCurrent = currentPlaylist.items.findIndex(
          (item) => item.asset_id === nextItem.asset_id,
        )
        currentIndexRef.current = indexInCurrent >= 0 ? indexInCurrent : nextIndex
        committedCycleIdRef.current = cycleId
        transitionRef.current = false
        // Commit first, then report: the server cursor only advances past photographs that made it
        // on screen (ADR 0024). The captured cycle id lets the server drop the report if it has
        // already rolled over to a fresh pass while we were animating.
        reportCommittedAsset(nextItem.asset_id, collectionId, cycleId)

        setLayers((current) =>
          current.map((layer, index) => {
            if (index === incomingLayerIndex) return { ...layer, stage: 'visible' }
            return { ...layer, stage: 'hidden' }
          }),
        )

        // Prefetch during the free dwell so the next transition starts on time.
        const followingIndex =
          (indexInCurrent >= 0 ? indexInCurrent : nextIndex) + 1
        if (currentPlaylist.playback_cycle_id === cycleId) {
          prefetchItem(currentPlaylist.items[followingIndex])
        }

        scheduleAdvance(configRef.current.slideshow_interval_seconds * 1000)
      }, finalizeDelayMs)
    },
    [
      prefetchItem,
      preloadImageCached,
      recordAssetFailure,
      reportCommittedAsset,
      scheduleAdvance,
    ],
  )

  const advanceToNext = useCallback(async () => {
    if (isSleepingRef.current || isFullscreenAlertActiveRef.current) return
    // A boot owns the layers and schedules its own advance on success; don't race it.
    if (bootingRef.current) return
    const intervalMs = configRef.current.slideshow_interval_seconds * 1000
    const items = playlistRef.current.items
    if (items.length === 0) {
      scheduleAdvance(intervalMs)
      return
    }

    if (needsReanchorRef.current) {
      needsReanchorRef.current = false
      progressFailureCountRef.current = 0
      // Enough progress reports were rejected that the local index and the server cursor diverged.
      // Re-fetch and resume from the server's position instead of drifting until the pass ends.
      await callbacks.onCycleComplete()
      const refreshed = playlistRef.current.items
      if (refreshed.length === 0) {
        scheduleAdvance(intervalMs)
        return
      }
      await transitionToItem(clampIndex(playlistRef.current.playback_position, refreshed.length))
      return
    }

    const committedCycleId = committedCycleIdRef.current
    if (committedCycleId && playlistRef.current.playback_cycle_id !== committedCycleId) {
      // A refresh dealt a new pass while we were dwelling. Anchor on the server cursor instead of
      // continuing at the on-screen photo's index in the new permutation (which would skip the
      // beginning of the fresh pass).
      await transitionToItem(clampIndex(playlistRef.current.playback_position, items.length))
      return
    }

    if (items.length <= 1) {
      scheduleAdvance(intervalMs)
      return
    }

    const nextIndex = currentIndexRef.current + 1
    if (nextIndex < items.length) {
      await transitionToItem(nextIndex)
      return
    }

    // This pass is exhausted. The backend deals the next one, so never wrap locally or photographs
    // would repeat before a fresh cycle is served.
    await callbacks.onCycleComplete()
    const nextItems = playlistRef.current.items
    if (nextItems.length === 0) {
      scheduleAdvance(intervalMs)
      return
    }
    await transitionToItem(clampIndex(playlistRef.current.playback_position, nextItems.length))
  }, [callbacks, scheduleAdvance, transitionToItem])

  const bootPlaylist = useCallback(
    async (nextPlaylist: DisplayPlaylist, nextConfig: DisplayConfig) => {
      if (isSleepingRef.current || isFullscreenAlertActiveRef.current) return
      if (bootingRef.current) return
      bootingRef.current = true
      clearTimers()
      // A re-anchor supersedes any transition that was in flight when the current photo left the
      // playlist; leaving `transitionRef` set would block the next advance forever.
      transitionRef.current = false
      try {
        // Resumable by design (ADR 0024): playback resumes at the server cursor instead of
        // discarding a partially completed pass. Nothing here resets ordering state.
        const items = nextPlaylist.items
        const firstIndex = clampIndex(nextPlaylist.playback_position, items.length)
        const firstItem = items[firstIndex]

        if (!firstItem) {
          startedRef.current = false
          transitionRef.current = false
          committedCycleIdRef.current = ''
          setLayers(INITIAL_LAYERS)
          setError(null)
          setLoading(false)
          callbacks.onBootMessage({
            kicker: 'SPF5000',
            title: nextPlaylist.collection_name ? 'No images in this collection' : 'No images found',
            detail: nextConfig.idle_message,
            secondary: nextPlaylist.collection_name
              ? `Selected collection: ${nextPlaylist.collection_name}.`
              : 'Add photos from the admin UI to build the first playlist.',
            tone: 'empty',
          })
          return
        }

        const maxAttempts = Math.min(items.length - firstIndex, MAX_BOOT_LOAD_ATTEMPTS)
        let lastError: unknown = null
        for (let offset = 0; offset < maxAttempts; offset += 1) {
          const index = firstIndex + offset
          const item = items[index]
          if (!item) break
          callbacks.onBootMessage({
            kicker: 'SPF5000',
            title: 'Loading media',
            detail: `Preloading "${item.filename}" for the first transition-free frame.`,
            secondary: nextPlaylist.collection_name
              ? `Collection: ${nextPlaylist.collection_name}.`
              : 'Preparing the default collection.',
            tone: 'booting',
            animateDots: true,
          })
          try {
            await preloadImageCached(item.display_url)
          } catch (caught) {
            lastError = caught
            failedAssetAttemptsRef.current.delete(item.asset_id)
            // Consume the unreadable position so retrying it cannot block the rest of the pass.
            reportCommittedAsset(
              item.asset_id,
              nextPlaylist.collection_id,
              nextPlaylist.playback_cycle_id,
            )
            continue
          }
          failedAssetAttemptsRef.current.delete(item.asset_id)
          if (isSleepingRef.current || isFullscreenAlertActiveRef.current) {
            startedRef.current = false
            return
          }
          activeLayerRef.current = 0
          currentIndexRef.current = index
          committedCycleIdRef.current = nextPlaylist.playback_cycle_id
          startedRef.current = true
          transitionRef.current = false
          reportCommittedAsset(
            item.asset_id,
            nextPlaylist.collection_id,
            nextPlaylist.playback_cycle_id,
          )
          setLayers([
            { item, stage: 'visible' },
            { item: null, stage: 'hidden' },
          ])
          setLoading(false)
          setError(null)
          callbacks.onBootMessage({
            kicker: 'SPF5000',
            title: 'Ready',
            detail: `Loaded ${items.length} photo${items.length === 1 ? '' : 's'} for playback.`,
            secondary: 'Starting the slideshow now.',
            tone: 'empty',
          })
          prefetchItem(items[index + 1])
          scheduleAdvance(nextConfig.slideshow_interval_seconds * 1000)
          return
        }

        startedRef.current = false
        setLayers(INITIAL_LAYERS)
        const detail = lastError instanceof Error ? lastError.message : 'Unable to prepare slideshow.'
        setLoading(false)
        setError(detail)
        callbacks.onBootMessage({
          kicker: 'SPF5000',
          title: 'Display unavailable',
          detail,
          secondary: 'The display will try again on the next playlist refresh.',
          tone: 'error',
        })
      } finally {
        bootingRef.current = false
      }
    },
    [
      callbacks,
      clearTimers,
      prefetchItem,
      preloadImageCached,
      reportCommittedAsset,
      scheduleAdvance,
    ],
  )

  return {
    playlist,
    playlistRef,
    layers,
    layersRef,
    loading,
    error,
    setPlaylist,
    setLoading,
    setError,
    configRef,
    activeLayerRef,
    currentIndexRef,
    startedRef,
    transitionRef,
    advanceTimerRef,
    finalizeTimerRef,
    isSleepingRef,
    isFullscreenAlertActiveRef,
    clearTimers,
    scheduleAdvance,
    advanceToNext,
    bootPlaylist,
  }
}

function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0
  if (!Number.isFinite(index) || index < 0) return 0
  return Math.min(Math.floor(index), length - 1)
}

function preloadImage(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    let settled = false
    let timeout = 0

    function finish(caught?: unknown) {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      if (caught) {
        reject(caught instanceof Error ? caught : new Error(String(caught)))
      } else {
        resolve()
      }
    }

    timeout = window.setTimeout(() => {
      finish(new Error(`Timed out loading image: ${src}`))
    }, PRELOAD_TIMEOUT_MS)

    image.onload = () => {
      const decodePromise = typeof image.decode === 'function' ? image.decode() : Promise.resolve()
      // A decode failure means the photograph cannot be painted. Reject so the retry/skip budget
      // applies instead of counting a blank frame as a displayed photo.
      decodePromise.then(() => finish()).catch((caught: unknown) => finish(caught))
    }
    image.onerror = () => finish(new Error(`Could not load image: ${src}`))
    image.src = src
  })
}

function getTransitionDurationMs(config: Pick<DisplayConfig, 'transition_duration_ms' | 'transition_mode'>): number {
  return config.transition_mode === 'cut' ? 0 : Math.max(config.transition_duration_ms, 0)
}

function getTransitionFinalizeDelayMs(config: Pick<DisplayConfig, 'transition_duration_ms' | 'transition_mode'>): number {
  const durationMs = getTransitionDurationMs(config)
  return durationMs > 0 ? durationMs + 80 : 40
}


export function getDisplayBackgroundPresentation(
  mode: BackgroundFillMode,
  item: PlaylistItem | null,
  viewportAspectRatio: number,
): DisplayBackgroundPresentation {
  const resolvedMode = resolveBackgroundFillMode(mode, item, viewportAspectRatio)
  const background = item?.background
  const palette = getBackgroundPalette(background)
  const dominant = background?.dominant_color ?? palette[0] ?? '#000'

  return {
    resolvedMode,
    style: {
      background: buildBackgroundStyle(resolvedMode, background),
      ['--display-bg-image' as string]: item?.display_url ? `url("${item.display_url}")` : 'none',
      ['--display-bg-dominant' as string]: dominant,
      ['--display-bg-color-1' as string]: palette[0] ?? dominant,
      ['--display-bg-color-2' as string]: palette[1] ?? dominant,
      ['--display-bg-color-3' as string]: palette[2] ?? dominant,
    },
  }
}

function resolveBackgroundFillMode(
  mode: BackgroundFillMode,
  item: PlaylistItem | null,
  viewportAspectRatio: number,
): ResolvedBackgroundFillMode {
  if (mode !== 'adaptive_auto') return mode

  const background = item?.background
  if (!background?.ready) return 'black'

  const imageAspectRatio = getImageAspectRatio(item)
  const mismatch = Math.max(imageAspectRatio / viewportAspectRatio, viewportAspectRatio / imageAspectRatio)
  const paletteSize = background.gradient_colors?.filter((color) => color.length > 0).length ?? 0

  if (mismatch >= 1.55) return 'blurred_backdrop'
  if (mismatch >= 1.28) return 'mirrored_edges'
  if (paletteSize >= 2) return 'palette_wash'
  if (background.dominant_color) return 'soft_vignette'
  return paletteSize > 0 ? 'gradient' : 'black'
}

function getImageAspectRatio(item: PlaylistItem | null): number {
  if (!item || item.width <= 0 || item.height <= 0) return 16 / 9
  return item.width / item.height
}

function getBackgroundPalette(itemBackground: PlaylistItem['background'] | undefined): string[] {
  const colors = itemBackground?.gradient_colors?.filter((color) => color.length > 0) ?? []
  const dominant = itemBackground?.dominant_color ?? null

  if (colors.length >= 3) return colors.slice(0, 3)
  if (colors.length === 2 && dominant) return [colors[0], colors[1], dominant]
  if (colors.length === 1 && dominant) return [colors[0], dominant, dominant]
  if (dominant) return [dominant, dominant, dominant]
  if (colors.length === 2) return [colors[0], colors[1], colors[1]]
  if (colors.length === 1) return [colors[0], colors[0], colors[0]]
  return ['#000', '#000', '#000']
}
