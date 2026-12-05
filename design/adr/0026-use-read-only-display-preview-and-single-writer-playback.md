# ADR 0026: Use a Read-Only Display Preview and a Single-Writer Playback Contract

- Status: Accepted
- Date: 2026-12-05

## Context

ADR `0024` moved slideshow ordering and the playback cursor into DecentDB so that the "show every photograph once before repeating" guarantee survives reloads, crashes, and kiosk restarts. That design deliberately assumes a single display client: one persisted `display_playback_state` row per playable scope, advanced by one fire-and-forget progress report per committed slide.

The admin UI nonetheless linked "Open display" to the public `/display` route. Opening that link on a laptop created a second client against the same row. Both tabs walked the same order, both reported progress, and the later reporter could advance the cursor past the other tab's on-screen photograph. The observable result was the exact skip/repeat behaviour ADR `0024` removed, and it could be triggered by ordinary administration rather than a fault.

`GET /api/display/playlist` is also not a pure read: it reconciles the eligible set and deals the next cycle when the cursor reaches the end. A second consumer calling the endpoint at a pass boundary could therefore deal a fresh pass behind the kiosk's back.

Separately, the public playlist exposes asset ids, and `GET /api/assets/{id}/variants/{kind}` accepted `kind=original`. Asset ids are enough to construct that URL, so any LAN client that could load the public display could download every full-resolution source photograph. The display contract only needs the display and thumbnail derivatives.

## Decision

### Preview is an explicit, read-only mode

`/display?preview=1` renders the current pass for an administrator, and `GET /api/display/playlist?preview=1` serves it without mutating playback state:

- a preview never deals a cycle
- a preview never reconciles a changed eligible set into the database
- a preview never persists the cursor
- a preview page never sends progress reports
- when the real cursor is already at the end of a pass, the preview loops the existing order at position `0` instead of performing the rollover a normal read would perform

The admin display settings page links "Preview display" to the preview URL. The kiosk continues to use plain `/display` and remains the single writer for a playable scope.

### The single-writer contract is explicit

Two simultaneous plain `/display` clients are not supported. Only the kiosk should run as the writer; administrators who want to watch playback use the read-only preview. This is a documented product contract rather than an enforcement mechanism: a second writer is a misconfiguration, not a supported multi-display feature. Multi-display support would require per-client playback state and a follow-up ADR, and it would conflict with the incognito kiosk's inability to retain a stable client identity across restarts.

### Derivative visibility follows the display boundary

`display` and `thumbnail` variants remain public because `/display` is public. `original` requires an admin session. Variant URLs are keyed by the source checksum, so they are served with a bounded long-lived `Cache-Control` policy (`max-age=3600`, then revalidate) and without an attachment `Content-Disposition`.

## Consequences

### Positive

- Opening the admin preview cannot move the kiosk's cursor, skip photographs, or roll a pass.
- The preview is a faithful read of the current pass, including sleep state, alert overlays, transitions, and every background mode.
- Full-resolution originals are no longer reachable from the public display surface even though asset ids are public.
- Derivatives can be cached by the kiosk for an hour without re-downloading every slide. The cache window is bounded because the URL is keyed by the source checksum, so a derivative regenerated at the same URL could change.

### Negative

- There is still no server-enforced lease preventing a determined operator from opening two plain `/display` tabs. The contract is documented, and the supported preview path is read-only.
- Preview requests bypass the playlist cache and rebuild the view, which is deliberate for a low-frequency administrator action.
- Existing derivative files keep the fit mode they were generated with. Changing `fit_mode` affects future imports only; existing derivatives are not regenerated automatically.

### Neutral

- The preview flag is a query parameter on the existing public playlist endpoint rather than a new route, so the response shape and client normalizer stay unchanged.
- The playback-state schema does not change.

## Related decisions

- ADR `0009` — `/display` remains public, which is why the preview endpoint stays public.
- ADR `0024` — defines the server-owned cycle and the single-cursor model this ADR protects.
- ADR `0025` — bounds the public playlist and progress endpoints; the preview path uses the same limit.
