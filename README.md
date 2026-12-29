# Torque

Torque is a YouTube Music discovery interface with song, album, and artist search; artist and album pages; a custom mini-player; library, favorites, playlists, queue, and Auto DJ.

## Discovery and playback

- Search uses the YouTube Music catalogue through `youtubei.js` for songs, albums, and artists.
- Artist pages expose available top songs and album links. Album pages expose the available track list and a Play album action.
- Playback uses YouTube's official embedded player. Torque's own play/pause, previous/next, seek, queue, and Auto DJ controls operate that player.
- YouTube's embedded-player requirements specify a minimum 200 × 200 pixel viewport. Torque hides the native player controls, but keeps the video viewport visible at that minimum size rather than concealing the player.
- YouTube controls playback and its advertising. Torque does not extract direct media URLs or remove YouTube-served ads.
- SponsorBlock can skip eligible community-submitted creator sponsorship and self-promotion segments inside videos. It does not block YouTube pre-roll or mid-roll ads.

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

- `youtubei.js` is an unofficial client for YouTube Music's internal catalogue interface. Search and browse behavior can change if YouTube changes that interface.
- Album and artist pages depend on the metadata and sections returned by YouTube Music; some pages may have incomplete or unavailable sections.
- The official embedded player may show ads. Ad-free playback is available through YouTube's supported Premium experience where applicable.
- SponsorBlock uses its public K-anonymous API. Only the first four characters of a SHA-256 video-ID hash are sent; the client matches returned candidates locally.
- This project is not affiliated with or endorsed by YouTube or Google.

## Hosting references

- [Render Blueprints](https://render.com/docs/infrastructure-as-code)
- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
