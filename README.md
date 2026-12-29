# Torque

Torque is a YouTube audio player with a compact mini-player, search, library, favorites, playlists, queue, Auto DJ, and crossfade. It plays audio streams without creating a YouTube video iframe. It does not require a Google login.

## Browser storage

Library items, favorites, playlists, queue, Auto DJ, and crossfade settings are stored in the visitor's browser using `localStorage`. They remain on that browser profile and are not synced between devices. Existing data saved under the previous `crate` storage key is migrated to `torque` on first launch.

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

- The server-side resolver uses `youtubei.js` and the YouTube InnerTube interface. This is an unofficial integration; changes by YouTube can interrupt search or playback.
- Audio availability depends on the video, region, age restrictions, and YouTube's current delivery behavior. This is not a guarantee that every YouTube item can be played.
- Creator-recorded sponsor segments that are part of the source audio remain part of the track.
- The service exposes a public search and audio-streaming endpoint. Monitor usage and service limits before sharing it widely.
- This project is not affiliated with or endorsed by YouTube or Google.

## Hosting references

- [Render Blueprints](https://render.com/docs/infrastructure-as-code)
- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
