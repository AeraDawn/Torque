# AI instructions for Torque

This file is the persistent project brief for AI assistants and contributors. Read it before changing the app. Keep it updated when the owner makes new decisions or requirements.

## Project identity and workflow

- Repository: https://github.com/AeraDawn/Torque
- Main branch: `main`
- Product name: **Torque** (do not rename it).
- Torque is a browser-based music player. The user expects code changes to be made directly in this repository when GitHub access is available, not just described.
- After every push/commit that changes the app, increment the patch version in `package.json`, update the visible app version in `index.html`, update this document/README when relevant, and tell the user the new version number in the response.
- Use semantic versioning. For routine fixes/features, increment patch (e.g. 1.1.1 → 1.1.2); increment minor/major only for meaningful feature/API or breaking changes.
- Keep all files in a coherent single commit where possible so one deployment corresponds to one version.
- Never claim a change was pushed, deployed, tested, or fixed unless the relevant tool/test confirms it. A GitHub commit does not prove Render has deployed it or that playback works.
- Before editing, fetch the current files from `main`; do not rely on stale copies from prior turns. Inspect existing architecture and preserve working features.
- After edits, run syntax checks/tests when available and inspect the resulting diff/content. State clearly what was and was not verified.

## Product requirements

### Theme system
- Keep theme identity separate from light/dark/AMOLED brightness. Fixed-accent themes (Ocean, Sunset, Forest, Frutiger Aero) hide the custom accent picker; Classic and Midnight expose it.
- AMOLED uses true black for all non-button surfaces and backgrounds. Preserve theme-aware button gradients in every theme/variant.
- Keep all user-facing third-party attribution and license references together in the final Settings → Licenses section.
- Theme palette behavior should follow Riptide's preset model: themes own their colors, brightness is a separate choice, and optional custom accent pairs are only available for themes that support them.

### Catalog integration
- Deezer's public API, loaded as JSONP from the browser, is the catalog. No API keys and no server. Deezer ids are stored with a `dz` prefix.
- Cache searches for 30 minutes and album/artist lookups for six hours in a bounded in-memory cache.
- Match track title, artist and duration to Invidious results; keep only confident matches.

## Product requirements

### Platform and interface
- Browser-only app; users should not need to install a native app or run local commands.
- Responsive desktop and mobile browser layouts.
- Polished, attractive interface with configurable settings.
- Show the current app version in Settings → About Torque. Keep it synchronized with `package.json`.
- Include a Logs/Diagnostics view with useful browser and server errors, timestamps, source labels, and a copy-logs action.
- Keep logs bounded in memory; do not introduce persistent high-volume logging without a clear need.

### Search and playback
- Use one unified search field with no separate Videos, Albums, or Artists category selector.
- For each query, show matching albums first, matching artists second, and matching songs third. Keep album and artist cards opening their existing detail pages.
- Do not reintroduce category tabs or a default search-category setting.
- Search results may include videos, but do not display video playback.
- Do not embed or show a YouTube video player. The user wants Torque's own player/control panel and album-art display.
- Torque's own controls should operate playback: play/pause, previous/next, progress/seek, volume, queue, and related existing controls.
- Current architecture uses Torque's own HTML audio element and custom player UI. Piped is used as an upstream source of stream metadata/URLs. Do not represent this as a hidden Piped player; it is Torque's player using upstream audio streams.
- Keep audio-only playback. Never add a visible video element/player.
- Do not add login, cookies, account authentication, or require users to sign into YouTube.
- Be candid that unofficial Piped instances/YouTube delivery can fail, be rate-limited, region-restricted, or block Render egress.

### SponsorBlock
- Include a setting to toggle skipping community-submitted creator sponsorship/self-promotion segments (SponsorBlock-style).
- Clearly distinguish creator-sponsor segment skipping from YouTube-served ads. Do not promise to remove platform-served ads.

### Piped upstream and network behavior
- Piped instances are unreliable and may be down, return 403/5xx, or reject requests from Render.
- Browser-like HTTP headers may be used consistently for upstream requests, but do not claim this changes Render's IP address, TLS fingerprint, or hosting identity. Do not implement deceptive or brittle fingerprint spoofing.
- Header changes alone cannot solve IP-based blocks, provider restrictions, or offline instances.
- Prefer dynamic instance discovery, modest timeouts, bounded failover, and real response validation over hardcoded assumptions.
- Validate that stream resolution returns a genuine audio stream. Never pass an upstream JSON/HTML error response to the browser audio element as if it were audio.
- Distinguish Piped API failure from audio-host failure and browser codec/decode errors in diagnostics.
- Health checks should not be expensive. A health endpoint should remain cheap and should not trigger multiple redundant upstream refreshes.
- Avoid repeated probes and unnecessary automatic diagnostics. Cache search and stream-resolution results with bounded TTL/size.
- Avoid background polling, cron jobs, repeated instance sweeps, or excessive requests.
- If instance testing is added, prefer explicit user-triggered testing in Logs/Diagnostics and cap concurrency/timeouts.
- Do not add heavyweight dependencies unless clearly necessary.

### Render resource constraints
- Minimize Render usage/compute/network consumption.
- No frequent health polling or always-on background work.
- Cache where appropriate, keep logs and caches bounded, avoid duplicate requests, and use sequential failover where practical.
- Be transparent that Render free services may sleep and cold-start.

## Current architecture notes

- Node.js server, ESM, Node >=20.
- `server.mjs` serves `index.html` and provides API routes for search, stream resolution, audio proxying, and diagnostics.
- `index.html` contains the browser UI, local library/favorites/playlists/settings, custom HTML audio player, and browser-side SponsorBlock integration.
- Browser storage uses localStorage; library data is local to the browser profile.
- No external runtime dependencies are currently declared in `package.json`.
- Piped public instance directory is used for discovery with fallback instances.
- Render deploys from the GitHub main branch.

## Change discipline

1. Read this file and inspect the relevant current source.
2. Make the smallest robust change that satisfies the request.
3. Preserve mobile support, settings, logs, storage compatibility, and the custom audio player.
4. Update version in both `package.json` and `index.html` for every app-changing commit/push.
5. Update this file when the owner adds or changes a lasting requirement.
6. Update README if user-facing behavior, setup, architecture, or version info changes.
7. Run available syntax checks and tests; inspect the final result.
8. Report the exact version and commit SHA, and distinguish committed from deployed/tested.

## Owner's explicit ongoing requests

- Keep the product named Torque.
- Make direct repository edits when possible.
- Make the UI mobile-friendly.
- Include a Settings area with useful customization.
- Include a Logs button/page to make troubleshooting faster.
- Minimize Render usage and unnecessary API calls.
- Use one unified search experience; show matching albums and artists before song results. Do not restore separate search-category options. Keep playback audio-only with Torque's own controls.
- Use Torque's own controls and album-art presentation.
- Provide a toggle for creator-sponsorship segment skipping.
- Show the app version in Settings and tell the owner the new version number after every push.
- Maintain this AI instructions document as the canonical project brief and keep it current.

## Current versioning convention

- The version in this document, `package.json`, `server.mjs`, `README.md`, and the UI must agree.
- Current version: **2.8.0**.


## Piped instance discovery update (v1.1.3)

- Prefer the live monitored instance directory when reachable.
- If that directory is unavailable, parse API URLs from the official TeamPiped public-instances Markdown page.
- Retain a curated HTTPS fallback list if both discovery sources fail.
- Attempt up to eight candidates sequentially for a request; do not fan out probes or add background polling.
- Cache discovered instances for 30 minutes.
- Discovery and API failures must remain visible in Logs. Public-list membership is not proof that an instance can resolve a stream; actual request success remains the validation.

- Expanded the emergency fallback candidate list to 16 official published Piped API hostnames; actual availability is still verified by the requested API call.


## Browser-direct playback update (v1.1.4)

- Search for songs/videos/albums/artists now requests Piped search endpoints directly from the user's browser, using CORS and omitting credentials.
- Playback resolves `/streams/:videoId` directly from the browser, selects an HTTPS audio-only stream, and assigns that URL to Torque's own HTML audio element.
- Audio bytes are fetched directly by the browser from the returned audio host. Render no longer proxies audio or resolves streams for the main search/playback path.
- The browser tries up to eight public API candidates sequentially and remembers the last successful API instance for the current page session.
- Browser-side failures log whether an API returned an HTTP status or a CORS/network error. API availability and CORS are not guaranteed; instance health from Render does not prove browser reachability.
- No cookies, login, browser fingerprint spoofing, background polling, or additional dependencies.

- v1.1.5: corrected escaped regular-expression literals in the browser-side audio MIME type and HTTPS URL validation. Keep the script syntax-checked after future frontend edits.


## Browser API fallback update (v1.1.6)

- Piped remains available as a fallback, but ordinary song/video search and audio stream resolution now try the official Invidious public-instance list first from the user's browser.
- Invidious API search uses `/api/v1/search?type=video`; stream resolution uses `/api/v1/videos/:id?local=true` and selects an audio-only adaptive format.
- `local=true` makes Invidious return instance-proxied stream URLs, so audio bytes still go from the user's browser to the selected Invidious instance, not through Torque/Render.
- The four Invidious candidates are drawn from the current official Invidious documentation. Public availability, CORS configuration, video resolution, and stream proxying can still vary by instance.
- Album/artist catalog search remains Piped-only; Invidious fallback covers ordinary song/video search.
- All provider requests are user-triggered; no polling or parallel instance scans were added.

- v1.1.7: corrected MIME-type checks in the Invidious/Piped browser audio-format selection and re-ran the frontend JavaScript syntax check.


## Logs and playback diagnostics update (v1.1.9)

- Logs should be a readable event timeline with All, Playback, Network, and Errors filters; each event expands to show structured details.
- Include the app version on every browser log event and in copied diagnostic reports.
- Playback diagnostics must distinguish play requested from actual playback started, and record metadata loaded, paused/resumed, buffering/stalled, seek requests, track ended, and media errors with audio element readiness/network state.
- Include active track title/artist/video ID, provider, source hostname only, MIME type/bitrate when known, current time/duration, volume, online state, and server summary where available.
- Never include signed audio URLs, query tokens, cookies, or credentials in displayed/copied logs. Do not log every timeupdate/progress event.
- Keep browser logs bounded (300 entries maximum), avoid polling, and do not add unnecessary Render requests.
- v1.1.9 implements the tidy diagnostics timeline and playback lifecycle instrumentation.


## Icon navigation update (v1.1.9)

- The top navigation uses compact icons instead of visible text labels. Keep each control's `aria-label` and `title` so icon-only controls remain accessible and discoverable. Preserve mobile sizing and keyboard focus styling.


## Unified search update (v1.1.10)

- Removed the Videos, Albums, and Artists search-mode tabs and the matching default-category setting.
- A single query requests albums, artists, and songs, displaying them in that order.
- Search groups are displayed independently so a failed album or artist request does not prevent other results from appearing.
- Keep lookups user-triggered and browser-direct; do not add polling or extra Render search requests.


## Player and icon system update (v1.1.11)

- Use Google Material Symbols Rounded for all navigation, player, and common action icons. Do not introduce hand-drawn SVG or mixed Unicode glyphs for icon controls. Preserve accessible labels, titles, keyboard focus, and touch targets.
- Keep the player organized into now-playing metadata, transport, seek timeline, and playback tools. Required controls: previous, stop, play/pause, next, seek, shuffle, repeat off/queue/track, autoplay-next, queue access, mute/volume, playback speed, Auto DJ, and its transition threshold.
- Playing a song directly from search results must create a one-track queue. It must never implicitly queue the other search hits. Album and playlist track lists may queue their own collection in order.
- Individual search/list rows should offer an explicit add-to-queue action. Queue counts and control state should remain synchronized.
- The page's radial background must be explicitly non-repeating to avoid tiling.
- Preserve low resource use: all new player controls are client-side and must not introduce polling or redundant Render calls.


## Render dependency audit (v1.1.12)

- Render currently serves `index.html` and the Node HTTP server routes. The Logs view calls `/api/diagnostics`; `/api/health` is available as a server health endpoint.
- Main search and audio streaming are browser-direct through Invidious/Piped. The legacy server-side `/api/search`, `/api/resolve/:id`, `/api/diagnose/:id`, and `/api/audio/:id` routes are not used by the current normal search/playback path.
- The browser library, favorites, playlists, and preferences are stored in localStorage; there is no user database.
- The frontend's artist and album detail views still request `/api/artist/:id` and `/api/album/:id`, but those routes are not currently implemented in `server.mjs`. Fix those detail views before removing the Node host or moving to static hosting.
- The Material Symbols Rounded font is the single icon system for navigation, player controls, action buttons, and diagnostic disclosure indicators. Do not add hand-drawn or Unicode icon alternatives.
- Preserve the mobile space below the content for the fixed player. All queue mutations must update the queue counter.


## Styling recovery (v1.1.13)

- Close both the href and rel quotes in the Google Material Symbols Rounded stylesheet link before the closing angle bracket: `rel="stylesheet">`. A missing quote can cause the browser to misparse the inline style block and render Torque without its theme. Check head-link quoting when styling disappears.


## Catalog/search architecture decision (v1.1.14)

- Structured music metadata comes from Apple's Search API, not YouTube snippets. Search results are split into albums, artists, and songs.
- Invidious is the only video discovery and audio stream provider. Torque separately searches Invidious for each Apple catalog track, ranks candidates using title/artist/duration, and binds a playable video ID to canonical metadata. Never silently fall back to Piped.
- Album and artist detail pages use Apple Search API lookup endpoints and then map album tracks/artist recordings through Invidious.
- Apple Search API responses are cached in memory (30 minutes for search, six hours for entities) with bounded size and coalesced identical requests. Avoid polling or unnecessary API calls.
- The Home page shows local recently played tracks, favorites, and library items when no query is active. Track history is stored in localStorage and bounded to 12 items.
- The Queue button belongs in the fixed bottom player, not top navigation.
- Keep searches user-triggered, limit Invidious lookups to concurrency 2, and do not add polling or unnecessary Render workload.


## Historical MusicBrainz diagnostics follow-up (v1.1.15; superseded by Apple catalog migration)

- Keep Logs and copied reports aligned with the active architecture: Apple catalog request/cache stats and Invidious browser search/playback. Do not show Piped instance counts or Piped as an active provider.
- For release lookup, request the supported `recordings` include; artist-credit information should be read from included recording/track metadata where present or fall back to the release-group artist credit.


## Player layout rules (v1.1.16)

- Keep the player in three zones: track metadata and favorite at left, centered shuffle/previous/play-pause/next/repeat with progress below, and compact utilities (queue, volume, speed, automation) at right.
- Player action controls are icon-only, with title and accessible aria-labels. The Queue label stays hidden; its count may remain visible.
- All DJ/automation behavior (Auto DJ, autoplay-next, transition duration) is only exposed inside one icon-only submenu opened by the tune/settings icon. Do not add visible DJ text or duplicate its toggle in Settings.
- Preserve keyboard focus outlines, adequate touch targets, and responsive stacked mobile layout.


## Persistent history and theme system (v1.1.17)

- Keep `db.recent` as a compact unique 12-track Home shortcut. Maintain `db.history` separately as timestamped playback sessions (maximum 500) persisted in localStorage.
- Record a history event once when a playback session actually reaches the audio `playing` state. Pause/resume does not duplicate an entry; starting the same song again is a new session. Migrate older `db.recent` items without inventing timestamps.
- Preserve history through ordinary save/restore and clear it only through the explicit Clear history action or Clear all local Torque data.
- Keep the History view accessible from navigation; display timestamp and provide play/queue actions.
- Supported theme IDs: dark, midnight, light, ocean, sunset, forest, frutiger, system. Persist the selected theme. System resolves to the OS light/dark preference without replacing the stored preference.
- Frutiger Aero uses a clean aqua-to-deep-blue CSS gradient as its base background. Keep the human-created VFX FOOTAGE water-surface video as the optional animated layer above it; the gradient itself needs no external image or asset.
- Frutiger Aero uses a CSS aqua-to-deep-blue gradient with a human-created loopable water-surface video by VFX FOOTAGE (CC BY 3.0) layered above it. Load the video directly in the browser only while Frutiger Aero and motion are enabled; do not proxy through Render. Credit the video creator and licence in Settings, README and CREDITS.md.
- Theme application must resolve System from the live OS color-scheme preference and react to OS changes. Frutiger motion must honor both the in-app motion setting and prefers-reduced-motion, with the static CSS gradient as its fallback.
- Preserve a stable scrollbar gutter and a shared nav/main content width so changing views cannot shift the page horizontally; Settings controls must retain consistent desktop/mobile spacing.


## Theme and layout resilience (1.1.18)

- Use a real licensed human-created loopable animation for Frutiger Aero, loaded only while that theme is active and motion is allowed. Keep the static CC0 wallpaper visible beneath it and provide attribution for both creators.
- (Historical) MusicBrainz requests were serialized and retried with bounded delays. This provider was replaced by Apple Search API in v1.1.29.
- Keep a stable scrollbar gutter across all app views; align nav and main widths and ensure Settings fields do not cause horizontal layout movement.


## Home wordmark (1.1.21)

- Keep the TORQUE wordmark in the top navigation clickable and keyboard accessible. It must route to the Home/Search view via the normal navigation handler and retain responsive styling.


## Frutiger Aero playback and wordmark polish (1.1.21)

- The Frutiger Aero navigation wordmark must have its own Vista-inspired glass treatment; explicitly override generic Frutiger button styling.
- Load the human-created VFX FOOTAGE water-surface clip only while Frutiger Aero and motion are enabled. Keep it muted, looping, inline, autoplay-enabled; log playing, buffering, media errors, and autoplay rejection. Keep the static CC0 wallpaper as fallback.
- Keep the video visibly blended over the wallpaper without obscuring controls. Respect the in-app motion toggle and prefers-reduced-motion.
- Current version: **1.1.21**.


## Historical MusicBrainz 503 resilience (1.1.21; superseded by Apple catalog migration)

- Keep MusicBrainz requests serialized with at least 1.1 seconds between upstream requests.
- For HTTP 503/429, honor Retry-After (seconds or HTTP date) and retry up to four total attempts with bounded exponential backoff. Log retry attempt, rate-limit zone, Retry-After, and wait.
- Retry transient network failures with bounded backoff; do not create parallel retry loops.
- If an expired successful cache entry exists and an upstream request fails, serve stale data with an explicit warning. Never fabricate metadata.
- Current version: **1.1.21**.


## Loading feedback and refreshed Frutiger Aero wallpaper (1.1.23)

- Route navigation/loading uses a centered Torque spinner mark and small equalizer bars, implemented in CSS only. Include an accessible status label and respect both the app motion preference and prefers-reduced-motion. Do not add timers, polling, network calls, dependencies, or Render work for the animation.
- Current Frutiger Aero wallpaper: “Clear blue water” by Kurtkaiser, Wikimedia Commons, CC0 1.0: https://commons.wikimedia.org/wiki/File:Clear_blue_water_.jpg. The prior ThePixelman wallpaper is no longer the active background.
- Keep the existing VFX FOOTAGE muted looping water video as an optional subtle layer, only loaded while Frutiger Aero and motion are enabled.
- Current version: **1.1.23**.


## Frutiger Aero gradient base (1.1.24)

- The current Frutiger Aero base is a plain CSS aqua-to-deep-blue gradient. Do not add a still-photo wallpaper or generated background image.
- Keep the existing VFX FOOTAGE muted looping water video layered above the gradient, only loaded while Frutiger Aero and motion are enabled. Respect the app motion setting and prefers-reduced-motion.
- Current version: **1.1.24**.


## Independent theme and appearance variants (1.1.25)

- Keep theme identity separate from appearance variant. Theme IDs: classic, midnight, ocean, sunset, forest, frutiger. Variant IDs: light, dark, amoled.
- Every theme must define all three variants with coordinated background, surface, card, text, muted text, border, accent, and pop colors. Do not model Light/Dark/AMOLED as themes.
- Persist both `prefs.theme` and `prefs.variant`; restore legacy `dark`, `light`, and `system` theme values as Classic plus the corresponding appearance. Legacy Midnight/Ocean/Sunset/Forest/Frutiger selections remain their theme and default to Dark.
- Frutiger Aero's water animation remains enabled by the existing motion preference and reduced-motion handling across variants. Its dark and AMOLED variants use dark aqua glass styling and a dark gradient base.
- Current version: **1.1.25**.


## Player library control (1.1.28)

- Keep the player Add to library button immediately beside the favorite button in the player track area.
- It toggles the current track in `db.lib` using the existing `toggle('lib', activeTrack)` helper, persists via the existing save path, and updates icon, pressed state, accessible label, and tooltip in `syncPlayerControls()`.
- Disable the control when there is no active track. Log add/remove actions.
- Current version: **1.1.31**.


## Apple catalog migration (1.1.31)

- Replace MusicBrainz entirely with the Apple Search API for catalog search and artist/album lookups.
- Apple Search API supplies metadata/artwork and Apple Music store destination links; Invidious remains responsible only for playable video discovery and audio stream resolution.
- Keep all Apple API calls user-triggered. Search three entity types (album, musicArtist, song) in parallel, preserve partial results, and cache successful responses for 30 minutes; entity lookups cache for six hours.
- Coalesce duplicate in-flight requests, bound the cache, and expose Apple request/cache statistics in Logs. Do not retain MusicBrainz scheduler, retry, or cooldown logic.
- Match Apple tracks to Invidious results by title, artist, and duration with concurrency capped at two; do not use Apple preview clips as playback sources.
- Current version: **1.1.31**.


## Library entity support (1.1.31)

- Support individual album and artist library entries alongside saved tracks. Store them in `db.albums` and `db.artists`; include empty arrays in the default DB shape so older local data restores safely.
- Album and artist detail pages must provide an add/remove library action with clear saved state.
- Search result entity cards and the Library page must also expose add/remove actions. Library must show separate Tracks, Albums, and Artists sections.
- Persist all entity changes using the existing localStorage save path. Keep IDs as strings and deduplicate by provider ID. Log add/remove actions.
- Keep artist and album saved objects lightweight: provider ID, kind, title, artist/genre, artwork URL, and year where available. Never save resolved playback streams as catalog metadata.
- Current version: **1.1.31**.


## Search ordering and queue control polish (v1.1.32)

- Unified search results must display Artists first, then Albums, then Songs.
- The fixed-player Queue control is icon-only; do not display a queued-track count beside it. Keep the accessible label and title.
- Current version: **1.1.32**.


## Artist detail save action placement (v1.1.33)

- On the artist detail page, place the Add artist to library / In your library action at the far right of the artist header row, separate from the artist title and metadata. Keep it responsive and accessible on narrow screens.
- Current version: **1.1.33**.


## Artwork reliability (v1.1.34)

- Album art is a single front-cover image. The fallback album icon must remain hidden while a cover loads and appear only when the image is missing or fails; `.entity-placeholder[hidden]` must use `display:none` so component display rules cannot override the hidden attribute.
- Apple catalog artist entries do not include profile photos. Artist detail pages may use a separate Wikipedia page-image lookup with a bounded in-memory cache and a graceful person-icon fallback. Keep lookups time-bounded and log failures without breaking the page.
- When saving an artist from its detail page, persist the resolved artwork URL with the artist metadata.
- Current version: **1.1.34**.


## Button alignment (v1.1.38)

- All buttons use a consistent inline-flex layout with centered alignment for their icon and label, consistent spacing, and centered text.
- Icon-only controls must center their icon in the hit area. Button-like cards such as `.entity-card` are an intentional layout exception: stack their artwork and text vertically, with labels centered; keep the separate save action centered within its own control.
- When adding new button variants or responsive overrides, preserve the global alignment contract unless a clearly documented component-specific layout is required.
- Current version: **1.1.38**.


## Library navigation and entity actions (1.1.38)

- Library album cards must always open the album detail page; artist cards must always open the artist detail page. Determine the destination from the containing collection/group, not a possibly stale or missing item.kind field.
- The current artist name in the fixed player is an accessible, keyboard-operable link-style button. It opens the matching artist detail page; use a locally saved artist match first, otherwise perform one user-triggered Apple catalog search and navigate to the best artist match. Do not add polling or background requests.
- Keep the album detail page's Add album to library / In your library action aligned at the far right of its header, matching the artist detail page. Preserve a clean, evenly spaced header and allow the action to wrap naturally on narrow screens.
- Current version: **1.1.38**.


## Entity card balance and library type safety (v1.1.38)

- Entity card type must come from explicit collection semantics: group names ending in `Artists` are artists; group names ending in `Albums` are albums. In particular, `artistAlbums` contains albums, not artists. Never infer entity type using a substring search for “artist”. Use the same resolver for card rendering, save actions, and navigation.
- Album/artist cards use a fluid responsive grid, square artwork, a two-line clamped title, one-line metadata, and a compact in-flow save-action footer. Do not absolutely position the save button over card content or reserve oversized empty padding beneath it.
- Keep card content and actions inside the card flow, with stable artwork proportions and wrapping/clamping for long names so controls cannot overlap text.
- On restore, migrate legacy misfiled artist-collection entries that clearly carry album identity (album kind or a four-digit release year) into the album collection, deduplicating by ID. Persist the repair through the existing local save path.
- Reject unknown entity types in the save handler rather than silently assigning them to a collection.
- Current version: **1.1.38**.


## Library repair validation correction (v1.1.38)

- The restore-time four-digit album-year test must use the JavaScript regular-expression digit class `/^\\d{4}$/` in source. Keep the escaping correct so existing misfiled album records with a year are actually moved into `db.albums` and persisted.
- Current version: **1.1.38**.


## Playback, queue and matching rules (1.1.39)

- The latest play request wins; a slower earlier stream lookup must never replace it. Play retries a failed resolution.
- "Add to queue" appends to the end; "Play next" inserts after the current track. Playing from the Queue view keeps the queue intact.
- Repeat queue advances and wraps. Shuffle plays each queued track once before stopping (or restarting under Repeat queue). Auto DJ never cuts off a track on Repeat track.
- Video matching requires a title match; artist and duration alone are not enough. Matching must work for non-Latin titles.
- Current version: **1.1.39**.


## Phone layout and search (1.1.40)

- At 700px and below: brand, Settings, Logs and Clear data on top; Search, Library, Favorites, History and Playlists as bottom tabs; one-line player that expands for all other controls.
- Search shows artists and albums as soon as Apple responds (horizontal rows on phones), then adds songs as they are matched. Never block the page on video matching.
- Tapping a song row plays it. Other actions are in the track action sheet.
- Current version: **1.1.40**.


## Desktop layout (1.1.41)

- At 900px and above, navigation is a labelled left sidebar with the current view highlighted. Song rows are borderless until hovered or focused; secondary actions appear then (always visible on touch).
- Play album sits in the album header.
- Current version: **1.1.41**.


## Crossfade, result limits and outages (1.1.42)

- Auto DJ crossfades with two audio elements where the browser allows volume control; otherwise (iOS) tracks play to the end.
- Search honours "Visible results" (up to 30).
- Failing Invidious instances are skipped for a minute and slow ones are raced. Search, artist and album pages add songs progressively.
- Current version: **1.1.42**.

## Library tabs (1.1.43)

- Library has Albums (default), Songs and Artists tabs. Empty tabs show no placeholder message.
- Current version: **1.1.43**.

## Web Scrobbler support (1.1.46)

- `#nowFeed` (`.music-player-panel`, `.songTitle`, `.songArtist`, `.current-time`, `.duration`, `.img-rotate-pause` when not playing) is an interface for the extension's Navidrome connector. Do not rename it.
- Torque has no built-in Last.fm client or API keys; scrobbling is the extension's job.
- Current version: **1.1.47**.

## Hosting (1.2.0)

- The app is the static `index.html`, served by GitHub Pages from `main` (root). No server code may be required.
- `server.mjs` and `render.yaml` only keep the old Render address serving the page while the owner exports data. Delete them once the owner confirms.
- Current version: **1.2.0**.

## History import (1.3.0)

- History keeps every play in IndexedDB (`torque` / `plays`) and renders 100 at a time. Play counts are separate stored numbers (`torque` / `counts`): each new play adds one. Recalculate them from history only after a Last.fm import, on first run, or for a backup without them. Clearing history keeps them. Last.fm history is imported from a CSV/JSON file (no API key). Imported plays have an empty `id` until first played.
- Current version: **1.3.1**.

- Current version: **1.4.0**.
- Current version: **1.5.0**.

## Home (1.6.0)

- Home shows the ten most played artists and albums from the stored counts, with artwork looked up on Deezer.
- Current version: **1.6.0**.

## Home options (1.7.0)

- Top artists/albums can cover week (7 days), month (30), year (365) or all time. All time uses stored counts; the others are computed from history dates.
- Settings > Home page switches each home section on or off.
- Current version: **1.7.0**.

## Artist and album pages (1.8.0)

- Hero header with artwork, then round Play, Shuffle and Save. All songs are listed immediately and become playable as they match. Cards are flat with square covers (circles for artists); save actions stay in flow.
- Current version: **1.8.0**.

## Saved matches and installable app (1.9.0)

- Confident video matches persist in IndexedDB (`matches`); stream addresses are never saved. Unreachable servers mean retry, never "Not available".
- `manifest.webmanifest`, `sw.js` (network first) and the icons make the site installable. Media Session provides system controls.
- Current version: **1.9.0**.
- Current version: **1.9.1**.

- Track rows always show every button (no hover-only or phone-hidden actions); on phones the buttons take a second line. This replaces the earlier hover and compact-row notes.

## Layout options, presets and explicit versions (2.0.0)

- Phones (and the compact setting) show only Play and More on song rows; everything else is in the action sheet. This replaces the earlier "every button visible" note for phones.
- `LOOK` defines the layout options, applied as `data-l-*` attributes. Presets are styled after popular services, without their logos or assets.
- Home pairs (recent tracks/albums, top artists/albums) are two columns on desktop; each section is a list or cards.
- "Prefer explicit versions" (off by default) affects catalog duplicates and video scoring; saved matches are keyed per setting.
- Songs are listed from Deezer without any video lookup (id `dz:<id>`). The video is found when a song is played (or up to 25 s before the next queued song). Compare songs with `same()`, never by `id` alone.
- Current version: **2.0.0**.

## Layout presets (2.1.0)

- Presets rearrange layout and navigation to resemble each service's site and app. They must never change the theme, palette, accent, font, text size or corners.
- `MENUS` defines the sidebar groups, phone tabs and header icons per service; `renderMenu()` builds them. Every part of a preset is also its own option in `LOOK`.
- Views: `playlist`, `search` and `explore` (Deezer charts and new releases). Pages use browser history, so Back works. Use `pageY()`/`setPageY()`, not `scrollY`: the panel layout scrolls `#main`.
- Current version: **2.1.0**.

## Mixed presets, Mixes and Auto DJ (2.2.0)

- Each part (`PARTS`: menus, player, home, library, pages) has its own preset in `prefs.parts`. Choices made by hand live in `prefs.own` and always win, whichever preset is selected.
- Auto DJ keeps at least three songs queued using Deezer artist mixes and related artists, without repeats. Never go back to YouTube text searches for similar music.
- Mixes (`buildMix`): genres, stations, artists, listening history and a custom builder; any mix can be saved as a playlist.
- Current version: **2.2.0**.

## Spotify default and Custom (2.3.0)

- There is no Torque preset. Spotify is the default for new listeners and replaces Torque in older settings. Editing any layout option or picking a preset for one part switches to **Custom** (`prefs.custom`), which is remembered. Card/list choices (`CARD_KEYS`) stay with every preset.
- Presets should match each service's layout and behaviour as closely as possible, without copying logos, icons, brand names in the interface or artwork.
- Desktop: double-click plays (per preset), right-click opens the song menu, covers have a hover play button, the top search updates while typing, and the player artwork opens the now playing page. Search result filters are allowed; there is still one search box.
- Picking a song queues what follows only in albums and playlists (mixes, favorites and saved songs count as playlists). From recently played, top lists, quick picks, search, history and artist pages, only that song is queued.
- Current version: **2.3.0**.

- Volume (2.3.1): `userVolume` is the slider position; loudness is `loudness()` (a 2.5 power curve). Scrolling over the control changes it. Keep the bar its current length.
- Current version: **2.3.1**.

- Scrollbars (2.3.2): the page scrollbar is drawn by the app (`#pageBar`); other scrolling areas are styled to match with `--bar`/`--bar-on`. Give any new scrolling area the same styling. Touch screens keep native scrollbars.
- Current version: **2.3.2**.

- Settings (2.3.3): eight sections (`SETTINGS_PAGES`) with grouped cards at full width and a search box. Put each new option in the fitting card (`LOOK_CARDS` for layout options); never go back to one long page.
- Current version: **2.3.3**.

- Albums (2.3.4): artist pages load every release (paged) with separate Albums, Singles & EPs and Compilations. Same-titled albums from different years are never merged. Plays without an album name are filled in from Deezer, slowly in the background. Song menus include Go to album.
- Never use the browser's `prompt`, `confirm` or `alert`: use `ask()` and `notify()`, which match the theme.
- Current version: **2.3.4**.

- Playing song (2.3.5): `markPlaying()` highlights it, with animated bars, in every list and on song and album covers. It runs after any change to `#main`, so new views need nothing extra.
- The player has the same song menu as the lists (`#playerMore`, or right-click on the song).
- Current version: **2.3.5**.

- Release years (2.3.6): show the original release, never the reissue. `withOriginalYears()` corrects Deezer dates from MusicBrainz (batched, one request a second, remembered in `torque-years`).
- Current version: **2.3.6**.

## Explicit versions (2.4.0)

- With "Prefer explicit versions" on, `versionRank()` decides before the match score: marked explicit, then lengths that only fit the explicit edition, then unmarked, and clean only as a last resort. Never let an unmarked official upload outrank one marked explicit.
- Songs whose video was chosen before the setting was on are checked again when played (`needsVideo`). Videos that refuse to play are skipped for the next best (`badVideos`).
- "Choose another version" in the song menu lets the listener pick; that choice (`version:'chosen'`) always stays.
- Current version: **2.4.0**.

## Artist pages (2.5.0)

- Genres, members, origin and links come from MusicBrainz; the description is Wikipedia's introduction and must keep its CC BY-SA credit and link. Artists are identified by their albums, never by name alone. Kept 30 days in `torque-artists`.
- "Fans also like", songs and albums you might like come from Deezer's related artists, leaving out what the listener already has. All of it loads after the page appears.
- Every MusicBrainz request goes through `musicBrainzGet()` (one a second).
- Current version: **2.5.0**.

- Seek bar (2.5.1): drawn by `#seekBar` under an invisible native slider; `moveSeekBar()` is the only thing that positions it. Styles: wave (default), glow, none (`seekStyle`). Everything stops when motion is off. Fan counts always say they are from Deezer.
- Current version: **2.8.0**.
- Seek bar scenes (2.6.0): `SCENES` draws the whole bar on `#seekArt` (one function per style, no state kept in them); `moveSeekBar()` runs the clock and `paintSeek()` sets up the canvas. `settle()` fades any movement out towards the playhead so it runs into the plain line; never clip it. To add a style, add it to `SEEK_STYLES` and `SCENES`; the Settings gallery picks it up. `prefs.seekStyle` is personal and no preset changes it. The collapsed phone player keeps the plain HTML line. Nothing is drawn while paused and settled (except `RESTLESS` styles: the sleeping cat breathes at 25 fps), and with motion off scenes are drawn still.
- Lyrics (2.7.1): they belong on the page that opens from the artwork in the player (`data-nowpage`; the owner calls it the "album view"), not on album pages. Desktop shows them beside the artwork with a Lyrics / Next in queue switch (`prefs.lyrics`); phones show them in place of the artwork in the full-screen player (`prefs.phoneLyrics`). Source is LRCLIB in the browser (no key, no custom headers, memory cache only; never store or ship lyric text). `updateLyrics()` draws them for the playing song, `followLyrics()` highlights the line. Times are only used when the recording lengths match within 3 s. Per-song timing is in `torque-lyric-times`.
- Song lists (2.7.0): artist and album names are links everywhere (`songBy()`), and every song list shows the album except the album page itself. Songs with no album name are looked up by `nameAlbums()`.
- Seek bar fit (2.7.0): every style stays within 13 px above and 12 px below the line (`SEEK_BELOW`), and `seekLift()` moves it over the page when the bar is on the player's edge. The invisible slider is 7 px wider on each side so its handle, the drawing, the click position and the time bubble all agree.
- The tightrope cat is the one scene with state (`moveCat()`): it runs, crouches, pounces and lands whenever the play spot jumps, and sleeps when paused.
- 2.8.0 block (just before `restore()`): click actions are functions in `ACTIONS`, looked up before the older `if(a===...)` chain.
  - Undo: `offerUndo(text,run)` puts back one item, never a whole snapshot, so later changes survive. Removing things should offer undo rather than ask first. Starting other music drops queue entries (`forgetQueueUndo`).
  - Reordering: rows get `data-order`/`data-at` and a `.grip`; `moveSong()` does the move for drag and arrow keys. The playing song and those before it stay put.
  - Smart playlists: `db.smart` holds rules only; `smartSongs()` works the songs out from `songFacts()` each time.
  - Share links: everything is after `#`. Links are untrusted: keep the size caps and the text and number checks in `unpackList()`.
  - Import: `readPlaylists()` handles CSV, JSON, XML, M3U, XSPF and text. Songs carry `look` until `lookUpImports()` has found them on Deezer (about 6 a second at most).
  - New releases are cached in `torque-releases` for 12 hours. Recaps need 10 plays. The mini player uses Document Picture-in-Picture and its window's own animation clock.
