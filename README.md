
# Webcam Wavy Silhouette (Next.js on Vercel)

A 9:16 WebGL webcam app. The top half becomes a motion-tracked, wavy neon silhouette (frame-diff mask + glow); the bottom half shows the raw feed.
Includes live controls and a video-file fallback for environments that block camera.

## Local Dev
```bash
npm i
npm run dev
```
Open http://localhost:3000

## Deploy to Vercel
1. Push this repo to GitHub.
2. In Vercel, **Import Project** → select the repo → Framework: **Next.js** → Deploy.
3. Grant the browser camera permission when prompted.

No env vars needed.

## Notes
- Requires HTTPS (Vercel provides). `localhost` also works during dev.
- If you see a permissions error, check browser and OS camera privacy settings.
