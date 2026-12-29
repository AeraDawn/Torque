# Torque

**Current version: 1.1.28** (shown in Settings → About Torque).

Torque is a browser-based YouTube Music discovery interface with song, album, and artist search; artist and album pages; a custom HTML audio player; library, favorites, playlists, queue, and Auto DJ.

## Discovery and playback

- Search uses MusicBrainz for canonical artist, album, and recording metadata. When its recording-search cluster is unavailable, Torque falls back to direct Invidious video results for song discovery.
- Artist pages expose available top songs and album links. Album pages expose available tracks and a Play album action.
- Playback uses Torque's browser-native HTML audio element. The mini-player's play/pause, previous/next, seek, queue, and Auto DJ controls operate that element; no YouTube iframe is embedded.
- The server resolves an audio format for a selected YouTube video and proxies the media response to the browser, including byte-range requests where supported.
- Stream resolution is unofficial and can stop working when YouTube changes its player or delivery systems. Some tracks may be unavailable, region-restricted, or unsupported by the selected format.
- SponsorBlock can skip eligible community-submitted creator sponsorship and self-promotion segments in the audio timeline. It does not guarantee removal of platform-served advertising.

## Metadata resilience

- MusicBrainz requests are serialized to at most one request per 1.1 seconds and use the supplied `Retry-After` interval.
- Text search is sequential. Repeated search/global HTTP 503 responses trigger a short 20-second local cooldown rather than repeatedly requesting endpoints already known to be unavailable.
- When MusicBrainz recording search is unavailable, the browser can use Invidious video search as a temporary song-results fallback. Album and artist metadata still depend on MusicBrainz.

## Browser storage

Library items, favorites, playlists, queue, Auto DJ, and playback settings are stored in the visitor's browser using `localStorage`. They remain on that browser profile and are not synced between devices. Existing data saved under the previous `crate` storage key is migrated to `torque` on first launch.

## Deploy to Render

This repository includes a `render.yaml` Blueprint. To publish Torque:

1. Sign in to Render and choose **New → Blueprint**.
2. Connect the `AeraDawn/Torque` GitHub repository and select the `main` branch.
3. Review the `torque` web service and deploy the Blueprint.
4. Render builds the Node service and provides a public `onrender.com` URL. Visitors only need that URL; they do not install Node or run commands.

The Blueprint uses Render's free web-service plan. Free services can spin down after inactivity, so the first visit after a quiet period may take longer while the service wakes. Change the plan in `render.yaml` or the Render dashboard for an always-on service.

## Run locally (optional)

Requires Node.js 20 or newer:

```sh
npm install
npm start
```

Then open `http://localhost:8787`.

## Notes

- `youtubei.js` is an unofficial client for YouTube's internal catalogue and player interfaces. Search and stream resolution can change if YouTube changes those interfaces.
- Audio playback is proxied through the Torque server so the browser does not need direct cross-origin access to the media host.
- SponsorBlock uses its public K-anonymous API. Only the first four characters of a SHA-256 video-ID hash are sent; the client matches returned candidates locally.
- This project is not affiliated with or endorsed by YouTube or Google.

## Hosting references

- [Render Blueprints](https://render.com/docs/infrastructure-as-code)
- [Render Blueprint specification](https://render.com/docs/blueprint-spec)


### Browser-direct playback

Search and stream resolution run from the user's browser against public Piped API instances. The browser then loads the selected HTTPS audio stream directly. This avoids routing playback through the Render server; public-instance CORS and stream-host availability still apply.


Invidious is now the first browser-side provider for ordinary song/video search and audio-only stream resolution, with Piped retained as a fallback. Album and artist catalog search still uses Piped. Invidious stream URLs are requested with `local=true`, so the browser receives audio from the selected Invidious instance rather than Render.


## Logs and playback diagnostics (v1.1.9)

- The Logs view groups events into All, Playback, Network, and Errors filters, with expandable technical details.
- Every browser event includes the app version. The diagnostic report includes the active track, playback state, provider, stream hostname (never the signed stream URL), audio element readiness/network state, and server summary.
- Playback events distinguish a play request from actual playback start, and record metadata load, pause, buffering, stalls, seek requests, completion, and media errors.
- Browser logs are bounded to the latest 300 events. Diagnostics are user-triggered; no polling or additional server work was introduced.


## Icon navigation (v1.1.9)

- Replaced the top navigation text labels with compact icons. Each control retains an accessible name and hover/focus tooltip, including Clear data.


## Unified search (v1.1.10)

- Search is a single experience with no separate Videos, Albums, or Artists category tabs or default-category setting.
- One query loads matching albums first, artists second, and songs third. Album and artist cards continue to open their existing detail pages.
- Catalog groups load independently, so an unavailable album or artist endpoint does not hide the other results. Lookups remain browser-direct and user-triggered.


## Player controls and queue behavior (v1.1.11)

- The fixed player is grouped into track information, transport, timeline, and playback tools. It includes previous, stop, play/pause, next, seek, shuffle, repeat (off/queue/track), autoplay-next, queue shortcut, mute/volume, playback speed, Auto DJ, and its transition window.
- Search-result play starts a one-track queue; it does not queue every search result. Album track rows and playlist track rows retain their collection order. The queue shortcut opens the queue view, and individual results can be added to the queue.
- Material Symbols Rounded from Google Fonts are used consistently for navigation and action/player icons. Buttons retain accessible labels and titles.
- Keyboard shortcuts: Space play/pause, Left/Right seek five seconds, Up/Down volume, M mute, N next, P previous.
- The page background gradient is explicitly non-repeating to prevent visible tiling.
- These controls are browser-side only; no additional Render requests or background polling were introduced.


## Player polish and hosting architecture (v1.1.12)

- All visible navigation, player, list-action, and diagnostic disclosure icons use Google Material Symbols Rounded.
- Queue actions from the track More menu now immediately update the queue count and add a diagnostic event.
- Mobile bottom spacing is explicitly reserved for the expanded player so page content is not hidden behind it.
- Render currently serves the web app and the Logs diagnostics endpoint. The active search and audio playback paths run directly in the visitor's browser against public providers; the older server-side Piped search/resolve/audio proxy endpoints are not on the normal playback path.
- A future static-hosting migration must first replace the server-backed diagnostics view and repair the artist/album detail-page requests. The current server does not register `/api/artist/:id` or `/api/album/:id`, although the frontend still requests those paths.


## Styling recovery (v1.1.13)

- Fixed the malformed Google Material Symbols Rounded stylesheet link. Its missing closing quote caused the browser to misparse the following inline style block, rendering the app without its theme and icon font.


## MusicBrainz + Invidious search architecture (v1.1.14)

- MusicBrainz is the canonical metadata/catalog source for artist, release-group (album), and recording/song search.
- Torque's server proxies MusicBrainz requests with a meaningful User-Agent, shared one-request-per-second scheduling, and bounded in-memory caching. Search queries release groups, artists, and recordings.
- Torque independently searches Invidious for each MusicBrainz recording and ranks candidates by title, artist, and duration. Only confident matches become playable song rows.
- Album and artist detail views use MusicBrainz lookup data; album tracks and artist recordings are independently matched through Invidious.
- Piped has been removed from active frontend search, stream resolution, and server routes. Invidious is the only video/stream provider.
- Queue is accessed from the fixed bottom player. The Home view shows recent plays saved locally on this device, plus favorites and library shortcuts.
- MusicBrainz lookups are cached in memory and scheduled at least 1.1 seconds apart to honor the public one-request-per-second limit. Lookups remain user-initiated; no background polling is added.


## Search diagnostics polish (v1.1.15)

- Diagnostics now reports MusicBrainz upstream request count and memory-cache hits instead of the retired Piped instance count.
- Album release lookups request the documented recordings include only.
- The client diagnostic category no longer identifies Piped as a current network provider.


## Player layout refresh (v1.1.16)

- Reworked the fixed player into a compact three-zone layout: track art/metadata/favorite at left, centered shuffle/previous/play/next/repeat and progress timeline, and queue/volume/speed/automation utilities at right.
- All visible player controls are icon-only with tooltips and accessible labels; Queue shows only its icon and count.
- Auto DJ, autoplay-next, and transition duration are grouped inside one icon-only disclosure menu. The duplicate Auto DJ setting was removed from Settings.
- Responsive layout keeps the track, centered transport, and utilities legible on phones.


## Listening history and themes (v1.1.17)

- Listening history is independent from the 12-item recently played shortcut. Each successful playback session adds a timestamped entry to `db.history`, persisted in localStorage and capped at 500 sessions. Pausing/resuming the same playback does not duplicate an entry; replaying a track does.
- Added a History navigation view with play/add-to-queue controls and a Clear history action. Existing recent tracks are migrated without inventing timestamps.
- Added Ocean, Sunset, Forest, and Frutiger Aero themes alongside Dark, Midnight, Light, and System.
- Frutiger Aero uses a human-created Pixabay background photo by ThePixelman, listed on Wikimedia Commons under CC0 1.0. CSS adds slow background drift, bubble highlights, glass surfaces, and reduced-motion support. The browser loads the image directly from Wikimedia Commons, not through Render.
- Artwork source and license: https://commons.wikimedia.org/wiki/File:Frutiger_Aero_Bubbles_And_Grass.jpg


## Theme, layout and MusicBrainz resilience (1.1.18)

- Centralized theme application so the System theme follows live OS light/dark changes and Frutiger animation responds to both the in-app motion setting and OS reduced-motion preference.
- Frutiger Aero combines the existing CC0 grass-and-bubbles wallpaper by ThePixelman with an actual human-created loopable water-surface video by VFX FOOTAGE. The 10-second, 2.28 MB WebM is loaded directly from Wikimedia Commons only while Frutiger Aero is selected and motion is enabled. It is blended subtly over the wallpaper; other themes do not request the video.
- The visual treatment now leans into Windows Vista Aero: Segoe UI typography, luminous blue/green glass panels, glossy gradient controls, beveled surfaces and soft highlights.
- Settings and other views retain a stable scrollbar gutter and shared content width, preventing the horizontal shift when switching between views with different heights. Settings controls align consistently across desktop and mobile.
- MusicBrainz 503/429 responses receive at most one polite retry while preserving the serial request scheduler. If the service remains unavailable, the server returns the temporary status and the artist/album page offers an explicit retry action. No polling or background retries are added.


## Clickable home wordmark (1.1.21)

- The TORQUE wordmark in the top navigation is now a semantic, keyboard-accessible button that opens the Home/Search view. It uses the same navigation handler as the Search icon and retains the existing responsive wordmark styling.


## Loading feedback and Frutiger Aero refresh (1.1.23)

- Route changes now show a compact animated Torque loading mark and equalizer bars, with accessible status text and reduced-motion support. The animation is CSS-only and adds no requests, timers, dependencies, or Render work.
- Refreshed the Frutiger Aero wallpaper with Kurtkaiser's “Clear blue water” photograph from Wikimedia Commons, released under CC0 1.0. The composition is deliberately quieter and more open; the existing muted VFX FOOTAGE water loop remains the optional motion layer.
- Wallpaper source: https://commons.wikimedia.org/wiki/File:Clear_blue_water_.jpg


## Frutiger Aero gradient background (1.1.24)

- The Frutiger Aero theme now uses a clean aqua-to-deep-blue CSS gradient instead of a photographic wallpaper. The existing human-created VFX FOOTAGE water-surface video remains layered above it when Frutiger Aero and motion are enabled.
- The gradient is rendered locally in CSS; the only optional background media request remains the existing Wikimedia Commons WebM animation.


## Independent themes and appearance variants (1.1.25)

- Theme selects the visual identity (Classic, Midnight, Ocean, Sunset, Forest, or Frutiger Aero).
- Appearance is a separate per-theme choice: Light, Dark, or AMOLED. Each combination has its own coordinated surfaces, text, borders, and accents.
- Existing saved Dark, Light, and System theme preferences migrate to Classic with the corresponding appearance; other existing theme selections retain their theme and default to Dark.


## Player library shortcut (1.1.28)

The player now has an Add to library control beside the favorite control. It toggles the current track in the local library, updates its icon and accessible label to reflect saved state, and writes an event to diagnostics. The control is disabled when no track is loaded.
