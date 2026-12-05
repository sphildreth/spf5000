import { useEffect, useMemo, useState } from 'react'

import { getCollections } from '../api/collections'
import { getDisplayConfig, refreshDisplayCache, updateDisplayConfig } from '../api/display'
import { getSettingsTimeReference, getSleepSchedule, updateSleepSchedule } from '../api/settings'
import {
  asBackgroundFillMode,
  asDisplayTransitionMode,
  BACKGROUND_FILL_MODE_OPTIONS,
  getBackgroundFillModeDescription,
  DISPLAY_TRANSITION_MODE_OPTIONS,
  getBackgroundFillModeLabel,
  getDisplayTransitionModeLabel,
  type DisplayConfig,
  type DisplayConfigUpdateRequest,
  type SettingsTimeReference,
  type SleepSchedule,
  type SleepScheduleUpdateRequest,
} from '../api/types'
import { Card } from '../components/Card'
import { PageHeader } from '../components/PageHeader'
import { StatusNotice } from '../components/StatusNotice'
import { useAsyncData } from '../hooks/useAsyncData'
import { toTitleCase } from '../utils/format'

interface DisplaySettingsData {
  config: DisplayConfig
  collections: Awaited<ReturnType<typeof getCollections>>
  sleepSchedule: SleepSchedule
  timeReference: SettingsTimeReference
}

export function DisplaySettingsPage() {
  const { data, loading, error, reload, setData } = useAsyncData<DisplaySettingsData>(
    async () => {
      const [config, collections, sleepSchedule, timeReference] = await Promise.all([
        getDisplayConfig(),
        getCollections(),
        getSleepSchedule(),
        getSettingsTimeReference(),
      ])
      return { config, collections, sleepSchedule, timeReference }
    },
    [],
  )
  const [draft, setDraft] = useState<DisplayConfig | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const [sleepDraft, setSleepDraft] = useState<SleepSchedule | null>(null)
  const [sleepSaveError, setSleepSaveError] = useState<string | null>(null)
  const [sleepSaved, setSleepSaved] = useState(false)
  const [cacheRefreshError, setCacheRefreshError] = useState<string | null>(null)
  const [cacheRefreshSuccess, setCacheRefreshSuccess] = useState(false)
  const [cacheRefreshing, setCacheRefreshing] = useState(false)
  const [clockElapsedMs, setClockElapsedMs] = useState(0)

  useEffect(() => {
    if (data) {
      setDraft(data.config)
      setSleepDraft(data.sleepSchedule)
    }
  }, [data])

  const selectedCollectionName = useMemo(() => {
    if (!draft?.selected_collection_id) {
      return 'All active photos'
    }

    return (
      data?.collections.find((collection) => collection.id === draft.selected_collection_id)?.name ??
      draft.selected_collection_id
    )
  }, [data, draft])

  const shuffleRepeatSummary = useMemo(() => {
    if (!draft?.shuffle_enabled) {
      return 'Photos play in collection order (newest first).'
    }
    if (!draft.shuffle_bag_enabled) {
      return 'Photos are drawn one at a time at random, so a photo can appear again before every other photo has been shown.'
    }

    return 'Each photo is shown once before any repeat. The frame tracks progress on the server, so a reload or restart resumes the same pass.'
  }, [draft])

  useEffect(() => {
    const utcTimestamp = data?.timeReference.current_server_utc_timestamp
    if (!utcTimestamp) {
      return
    }

    setClockElapsedMs(0)
    const startedAtMs = Date.now()
    const timer = window.setInterval(() => {
      setClockElapsedMs(Date.now() - startedAtMs)
    }, 1_000)

    return () => window.clearInterval(timer)
  }, [data?.timeReference.current_server_utc_timestamp])

  const serverNow = useMemo(() => {
    const utcTimestamp = data?.timeReference.current_server_utc_timestamp
    if (!utcTimestamp) {
      return null
    }

    const baseUtcMs = Date.parse(utcTimestamp)
    if (Number.isNaN(baseUtcMs)) {
      return null
    }

    return new Date(baseUtcMs + clockElapsedMs)
  }, [clockElapsedMs, data?.timeReference.current_server_utc_timestamp])

  const selectedDisplayTimezone = useMemo(() => normalizeTimezone(sleepDraft?.display_timezone), [sleepDraft?.display_timezone])

  const effectiveDisplayTimezone =
    selectedDisplayTimezone ?? data?.timeReference.effective_display_timezone ?? data?.timeReference.pi_local_timezone ?? null
  const piClock = useMemo(
    () => formatClockForTimezone(serverNow, data?.timeReference.pi_local_timezone ?? null),
    [data?.timeReference.pi_local_timezone, serverNow],
  )
  const displayClock = useMemo(() => formatClockForTimezone(serverNow, effectiveDisplayTimezone), [effectiveDisplayTimezone, serverNow])

  async function handleSleepSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!sleepDraft) {
      return
    }

    if (sleepDraft.sleep_schedule_enabled && sleepDraft.sleep_start_local_time === sleepDraft.sleep_end_local_time) {
      setSleepSaveError('Start time and end time must differ when the sleep schedule is enabled.')
      return
    }

    try {
      setSleepSaveError(null)
      setSleepSaved(false)
      const request: SleepScheduleUpdateRequest = {
        sleep_schedule_enabled: sleepDraft.sleep_schedule_enabled,
        sleep_start_local_time: sleepDraft.sleep_start_local_time,
        sleep_end_local_time: sleepDraft.sleep_end_local_time,
        display_timezone: selectedDisplayTimezone,
      }
      const [updated, timeReference] = await Promise.all([updateSleepSchedule(request), getSettingsTimeReference()])
      setData((current) => (current ? { ...current, sleepSchedule: updated, timeReference } : current))
      setSleepDraft(updated)
      setSleepSaved(true)
    } catch (caught) {
      setSleepSaveError(caught instanceof Error ? caught.message : 'Unable to save sleep schedule.')
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) {
      return
    }

    try {
      setSaveError(null)
      setSaved(false)
      const request: DisplayConfigUpdateRequest = {
        name: draft.name.trim(),
        selected_collection_id: draft.selected_collection_id,
        slideshow_interval_seconds: draft.slideshow_interval_seconds,
        transition_mode: draft.transition_mode,
        transition_duration_ms: draft.transition_duration_ms,
        fit_mode: draft.fit_mode,
        shuffle_enabled: draft.shuffle_enabled,
        shuffle_bag_enabled: draft.shuffle_bag_enabled,
        idle_message: draft.idle_message,
        refresh_interval_seconds: draft.refresh_interval_seconds,
        background_fill_mode: draft.background_fill_mode,
      }
      const updated = await updateDisplayConfig(request)
      setData((current) => (current ? { ...current, config: updated } : current))
      setDraft(updated)
      setSaved(true)
    } catch (caught) {
      setSaveError(caught instanceof Error ? caught.message : 'Unable to save display config.')
    }
  }

  async function handleCacheRefresh() {
    try {
      setCacheRefreshing(true)
      setCacheRefreshError(null)
      setCacheRefreshSuccess(false)
      await refreshDisplayCache()
      await reload()
      setCacheRefreshSuccess(true)
    } catch (caught) {
      setCacheRefreshError(caught instanceof Error ? caught.message : 'Unable to refresh the display cache.')
    } finally {
      setCacheRefreshing(false)
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Display settings"
        description="Controls for the fullscreen slideshow surface. These values shape how /display behaves on the device."
        actions={
          <div className="button-row">
            <button type="button" className="button button--ghost" onClick={() => void reload()}>
              Reload
            </button>
            <a
              href="/display?preview=1"
              className="button button--ghost"
              title="Read-only preview: does not advance or persist the frame's playback"
            >
              Preview display
            </a>
          </div>
        }
      />

      <p className="card-muted">
        “Preview display” opens the current pass in a read-only tab. It never deals a new cycle or
        advances the server-owned playback cursor, so previewing does not move the kiosk's place in
        the slideshow. Only the kiosk at <code>/display</code> should be the active writer.
      </p>

      {loading ? <StatusNotice variant="loading" title="Loading display settings…" /> : null}
      {error ? <StatusNotice variant="error" title="Could not load display settings" detail={error} /> : null}
      {saveError ? <StatusNotice variant="error" title="Could not save display settings" detail={saveError} /> : null}
      {saved ? <StatusNotice variant="success" title="Display settings saved" /> : null}
      {sleepSaveError ? <StatusNotice variant="error" title="Could not save sleep schedule" detail={sleepSaveError} /> : null}
      {sleepSaved ? <StatusNotice variant="success" title="Sleep schedule saved" /> : null}
      {cacheRefreshError ? <StatusNotice variant="error" title="Could not refresh display cache" detail={cacheRefreshError} /> : null}
      {cacheRefreshSuccess ? (
        <StatusNotice
          variant="success"
          title="Display cache refresh requested"
          detail="The backend accepted the request. /display should rebuild its playlist cache on the next fetch."
        />
      ) : null}

      {draft ? (
        <div className="two-column-grid">
          <Card title="Slideshow behavior" eyebrow="/display config">
            <form className="form-grid" onSubmit={(event) => void handleSubmit(event)}>
              <label>
                <span>Profile name</span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            name: event.target.value,
                          }
                        : current,
                    )
                  }
                />
              </label>
              <label>
                <span>Selected collection</span>
                <select
                  value={draft.selected_collection_id ?? ''}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            selected_collection_id: event.target.value || null,
                          }
                        : current,
                    )
                  }
                >
                  <option value="">All active photos</option>
                  {(data?.collections ?? []).map((collection) => (
                    <option key={collection.id} value={collection.id}>
                      {collection.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Dwell time (seconds)</span>
                <input
                  type="number"
                  min={5}
                  step={1}
                  value={draft.slideshow_interval_seconds}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            slideshow_interval_seconds: Number(event.target.value),
                          }
                        : current,
                    )
                  }
                />
              </label>
              <label>
                <span>Transition duration (ms)</span>
                <input
                  type="number"
                  min={100}
                  step={100}
                  value={draft.transition_duration_ms}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            transition_duration_ms: Number(event.target.value),
                          }
                        : current,
                    )
                  }
                />
              </label>
              <label>
                <span>Fit mode</span>
                <select
                  value={draft.fit_mode}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            fit_mode: event.target.value as DisplayConfig['fit_mode'],
                          }
                        : current,
                    )
                  }
                >
                  <option value="contain">Contain</option>
                  <option value="cover">Cover</option>
                </select>
              </label>
              <label>
                <span>Transition mode</span>
                <select
                  value={draft.transition_mode}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            transition_mode: asDisplayTransitionMode(event.target.value, current.transition_mode),
                          }
                        : current,
                    )
                  }
                >
                  {DISPLAY_TRANSITION_MODE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Image background fill</span>
                <select
                  value={draft.background_fill_mode}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            background_fill_mode: asBackgroundFillMode(event.target.value, current.background_fill_mode),
                          }
                        : current,
                    )
                  }
                >
                  {BACKGROUND_FILL_MODE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Refresh playlist every (seconds)</span>
                <input
                  type="number"
                  min={15}
                  step={15}
                  value={draft.refresh_interval_seconds}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            refresh_interval_seconds: Number(event.target.value),
                          }
                        : current,
                    )
                  }
                />
              </label>
              <div className="field-span-full settings-toggle-row">
                <label className="checkbox-field settings-toggle-card">
                  <input
                    type="checkbox"
                    checked={draft.shuffle_enabled}
                    onChange={(event) =>
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              shuffle_enabled: event.target.checked,
                            }
                          : current,
                      )
                    }
                  />
                  <span className="settings-toggle-card__copy">
                    <span>Shuffle playlist order</span>
                    <span className="settings-toggle-card__note">Plays photos in random order instead of newest first.</span>
                  </span>
                </label>
                <label className="checkbox-field settings-toggle-card">
                  <input
                    type="checkbox"
                    checked={draft.shuffle_bag_enabled}
                    disabled={!draft.shuffle_enabled}
                    onChange={(event) =>
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              shuffle_bag_enabled: event.target.checked,
                            }
                          : current,
                      )
                    }
                  />
                  <span className="settings-toggle-card__copy">
                    <span>Show every photo before repeating</span>
                    <span className="settings-toggle-card__note">
                      {draft.shuffle_enabled
                        ? 'Deals a fresh cycle that plays each photo once per pass. Turn off to allow repeats inside a pass.'
                        : 'Applies once shuffle is on.'}
                    </span>
                  </span>
                </label>
              </div>
              <label className="field-span-full">
                <span>Idle message</span>
                <textarea
                  rows={4}
                  value={draft.idle_message}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            idle_message: event.target.value,
                          }
                        : current,
                    )
                  }
                />
              </label>
              <div className="form-actions">
                <button type="submit" className="button">
                  Save display settings
                </button>
              </div>
            </form>
          </Card>

          <Card title="What this changes" eyebrow="Behavior summary">
            <dl className="detail-list">
              <div>
                <dt>Playback mode</dt>
                <dd>{draft.shuffle_enabled ? 'Shuffle' : 'Sequential'}</dd>
              </div>
              <div>
                <dt>Repeat handling</dt>
                <dd>
                  <span className="detail-list__value-block">
                    <span className="detail-list__value-heading">
                      {draft.shuffle_enabled
                        ? draft.shuffle_bag_enabled
                          ? 'Show all before repeating'
                          : 'Random with repeats'
                        : 'Sequential loop'}
                    </span>
                    <span className="detail-list__value-note">{shuffleRepeatSummary}</span>
                  </span>
                </dd>
              </div>
              <div>
                <dt>Collection</dt>
                <dd>{selectedCollectionName}</dd>
              </div>
              <div>
                <dt>Fit</dt>
                <dd>{toTitleCase(draft.fit_mode)}</dd>
              </div>
              <div>
                <dt>Transition</dt>
                <dd>{getDisplayTransitionModeLabel(draft.transition_mode)}</dd>
              </div>
              <div>
                <dt>Background fill</dt>
                <dd>
                  <span className="detail-list__value-block">
                    <span className="detail-list__value-heading">{getBackgroundFillModeLabel(draft.background_fill_mode)}</span>
                    <span className="detail-list__value-note">
                      {getBackgroundFillModeDescription(draft.background_fill_mode)}
                    </span>
                  </span>
                </dd>
              </div>
              <div>
                <dt>Playlist refresh</dt>
                <dd>{draft.refresh_interval_seconds} seconds</dd>
              </div>
            </dl>
            <p className="card-muted">
              The display renderer keeps two image layers mounted so the next frame is decoded before the slide begins.
            </p>
          </Card>

          <Card
            title="Playlist cache"
            eyebrow="Manual refresh"
            actions={
              <button type="button" className="button" disabled={cacheRefreshing} onClick={() => void handleCacheRefresh()}>
                {cacheRefreshing ? 'Refreshing…' : 'Reset cache'}
              </button>
            }
          >
            <dl className="detail-list detail-list--compact">
              <div>
                <dt>Display route</dt>
                <dd>/display</dd>
              </div>
              <div>
                <dt>Current collection</dt>
                <dd>{selectedCollectionName}</dd>
              </div>
              <div>
                <dt>Automatic refresh</dt>
                <dd>Every {draft.refresh_interval_seconds} seconds</dd>
              </div>
            </dl>
            <p className="card-muted">
              Use this when the fullscreen display is still showing an older playlist after imports or collection changes.
              The button asks the backend to clear the cached display playlist so the next /display fetch rebuilds it.
            </p>
          </Card>

          {sleepDraft ? (
            <Card title="Sleep schedule" eyebrow="Display power">
              <form className="form-grid" onSubmit={(event) => void handleSleepSubmit(event)}>
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={sleepDraft.sleep_schedule_enabled}
                    onChange={(event) =>
                      setSleepDraft((current) => (current ? { ...current, sleep_schedule_enabled: event.target.checked } : current))
                    }
                  />
                  <span>Enable sleep schedule</span>
                </label>
                <label>
                  <span>Sleep start</span>
                  <input
                    type="time"
                    value={sleepDraft.sleep_start_local_time}
                    onChange={(event) =>
                      setSleepDraft((current) => (current ? { ...current, sleep_start_local_time: event.target.value } : current))
                    }
                  />
                </label>
                <label>
                  <span>Sleep end</span>
                  <input
                    type="time"
                    value={sleepDraft.sleep_end_local_time}
                    onChange={(event) =>
                      setSleepDraft((current) => (current ? { ...current, sleep_end_local_time: event.target.value } : current))
                    }
                  />
                </label>
                <label className="field-span-full">
                  <span>Display timezone</span>
                  <select
                    value={sleepDraft.display_timezone ?? ''}
                    onChange={(event) =>
                      setSleepDraft((current) =>
                        current
                          ? {
                              ...current,
                              display_timezone: normalizeTimezone(event.target.value),
                            }
                          : current,
                      )
                    }
                  >
                    <option value="">Use Pi local timezone ({data?.timeReference.pi_local_timezone ?? 'Pi local timezone'})</option>
                    {(data?.timeReference.available_timezones ?? []).map((timezone) => (
                      <option key={timezone} value={timezone}>
                        {timezone}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="field-span-full settings-inline-hint">
                  Quiet hours are evaluated in the selected display timezone. Leave this blank to follow the Pi local timezone.
                </p>
                <div className="field-span-full timezone-clock-grid" aria-label="Sleep schedule timezone reference clocks">
                  <div className="timezone-clock">
                    <span className="timezone-clock__eyebrow">Pi local time</span>
                    <strong className="timezone-clock__time">{piClock.time}</strong>
                    <span className="timezone-clock__date">{piClock.date}</span>
                    <span className="timezone-clock__meta">{data?.timeReference.pi_local_timezone ?? 'Pi local timezone'}</span>
                  </div>
                  <div className="timezone-clock">
                    <span className="timezone-clock__eyebrow">Display timezone time</span>
                    <strong className="timezone-clock__time">{displayClock.time}</strong>
                    <span className="timezone-clock__date">{displayClock.date}</span>
                    <span className="timezone-clock__meta">
                      {effectiveDisplayTimezone ?? 'Pi local timezone'}
                      {selectedDisplayTimezone ? '' : ' · following Pi local timezone'}
                    </span>
                  </div>
                </div>
                <dl className="field-span-full detail-list detail-list--compact">
                  <div>
                    <dt>Configured timezone</dt>
                    <dd>{selectedDisplayTimezone ?? 'Follow Pi local timezone'}</dd>
                  </div>
                  <div>
                    <dt>Effective display timezone</dt>
                    <dd>{effectiveDisplayTimezone ?? 'Pi local timezone'}</dd>
                  </div>
                </dl>
                <p className="card-muted">
                  SPF5000 compares these times against the configured display timezone for quiet hours. Overnight windows
                  (for example 22:00 → 06:00) are supported, and the display wakes at the configured end time.
                </p>
                <div className="form-actions">
                  <button type="submit" className="button">
                    Save sleep schedule
                  </button>
                </div>
              </form>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function normalizeTimezone(value: string | null | undefined): string | null {
  const normalized = value?.trim() ?? ''
  return normalized.length > 0 ? normalized : null
}

function formatClockForTimezone(date: Date | null, timeZone: string | null): { time: string; date: string } {
  if (!date) {
    return {
      time: '—',
      date: 'Waiting for server time',
    }
  }

  const options = timeZone ? { timeZone } : undefined

  try {
    return {
      time: new Intl.DateTimeFormat(undefined, {
        ...options,
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      }).format(date),
      date: new Intl.DateTimeFormat(undefined, {
        ...options,
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }).format(date),
    }
  } catch {
    return {
      time: new Intl.DateTimeFormat(undefined, {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      }).format(date),
      date: new Intl.DateTimeFormat(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }).format(date),
    }
  }
}
