# 8Count – learn any dance, count by count

Drop a dance video (TikTok / Reels / Shorts). 8Count:

- **captures the moves with AI** (Google MediaPipe Pose, 33 body points) and draws a stick figure,
- **finds the BPM and the beat**, numbering every beat 1-2-3-4-5-6-7-8,
- lets you **hear only the counts** (spoken "one, two…" or clicks), or the song with counts on top,
- **breaks every move down per count** in plain words ("step left foot out · both arms up high"),
- has slow-down (0.25×–1×), mirror, 8-count loops, count-by-count stepping and a side-by-side view.

Everything runs **on your device** — videos are never uploaded. Free, no server.

**Open it:** https://mnm1122000.github.io/8Count/ — on your phone tap *Share → Add to Home Screen* to use it like an app.

## Paste links (TikTok / Instagram / YouTube)

Websites can't read videos from those apps directly, so 8Count comes with a small **link helper** that runs on your computer:

1. Install [Node.js](https://nodejs.org) and [yt-dlp](https://github.com/yt-dlp/yt-dlp) (`winget install yt-dlp`).
2. Double-click **`Start 8Count.bat`** (or run `node serve.mjs`). Keep the window open.
3. Paste a link in 8Count → it fetches the clip, analyses it, and deletes the clip right away.
   Works at http://localhost:5177, on the published site on the same PC, and on your phone at the
   `http://<your-PC-IP>:5177` address the window shows (same Wi-Fi).

Without the helper, save the clip to your phone (or screen-record it) and drop it in.
For personal practice only — respect creators and each platform's terms.
