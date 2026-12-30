# Torque

**Current version: 1.1.46** (shown in Settings → About Torque).

Torque is a browser-based music discovery and audio player with song, album, and artist search; artist and album pages; a library for individual tracks, albums, and artists; a custom HTML audio player; library, favorites, playlists, queue, and Auto DJ.

## Discovery and playback

- Apple's public iTunes Search API supplies artist, album, and track catalog results, metadata, album artwork, and Apple Music destination links. Artist profile images are looked up separately through Wikipedia's page-image API, cached in memory, and gracefully fall back to a placeholder. Torque caches catalog responses in memory to reduce repeat requests.
- Invidious is used separately to find playable YouTube audio for catalog tracks and resolve audio-only streams. Torque keeps its own HTML audio player and never embeds a visible YouTube video.
- Artist and album detail pages use Apple catalog lookups and expose the corresponding Apple Music destination links. A track's Apple metadata is matched against Invidious video results using title, artist, and duration; uncertain matches are discarded.
- Apple's catalog is not exhaustive and may omit releases or have different regional availability. If Apple song search is unavailable, Torque can show direct Invidious video-search results as a clearly identified fallback.
- Stream resolution is unofficial and can stop working when YouTube changes its player or delivery systems. Some tracks may be unavailable, region-restricted, or unsupported by the selected format.
- SponsorBlock can skip eligible community-submitted creator sponsorship and self-promotion segments in the audio timeline. It does not guarantee removal of platform-served advertising.

## Catalog requests and caching

- Catalog metadata comes from the public Apple Search API; these Search API requests do not require an Apple developer token.
- Search requests ask Apple for albums, artists, and songs separately. Successful responses are cached in memory for 30 minutes; entity lookups are cached for six hours, with a bounded cache.
- Requests are user-triggered. Torque does not poll Apple or run background catalog refreshes. Apple's service limits and terms may change; artwork and store links remain subject to Apple's Search API requirements.
- Logs show Apple catalog request counts, cache hits, cache size, failures, and response timing.

## Browser storage

Track, album, and artist library items, favorites, playlists, queue, Auto DJ, and playback settings are stored in the visitor's browser using `localStorage`. They remain on that browser profile and are not synced between devices. Existing data saved under the previous `crate` storage key is migrated to `torque` on first launch.

## Deploy to Render

This repository includes a `render.yaml` Blueprint. To publish Torque:

1. Sign in to Render and choose **New → Blueprint**.
2. Connect the `AeraDawn/Torque` GitHub repository and select the `main` branch.
3. Review the `torque` web service and deploy the Blueprint.

## Last.fm scrobbling

### With the Web Scrobbler browser extension (no API key)

1. Install Web Scrobbler and sign in to Last.fm from its settings.
2. Under Connectors, open **Navidrome**, choose **Add pattern** and enter `*://YOUR-TORQUE-ADDRESS/*`.
3. Reload Torque and play a song.

### Built in (needs your own API key)

Creating a new Last.fm API key requires Last.fm Pro. With a key, set `LASTFM_API_KEY` and `LASTFM_API_SECRET` on the server, then choose Settings > Connect. Use one method, not both, to avoid duplicate scrobbles.
