# Workout

A phone app for my 3-day hybrid workout plan. Dark, big buttons, stick-figure moves, rest timer that vibrates (no sound), and sessions saved to the Session Log tab of my Google Sheet.

Works offline. Sessions wait on the phone and are sent to the sheet when there is a connection.

## Setup

### 1. Connect the sheet (Apps Script)
1. Open the sheet, then **Extensions > Apps Script**.
2. Delete what is in `Code.gs` and paste the contents of `apps-script/Code.gs`. Save.
3. **Project Settings** (gear icon) > **Script properties** > **Add script property**: name `TOKEN`, value any long random text. Save.
4. **Deploy > New deployment** > type **Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and allow access.
5. Copy the **Web app URL** (ends in `/exec`).
6. In the app: **Settings** > paste the URL and the TOKEN > **Connect and load**.

The URL and token are kept only on the phone, never in this repository.
After editing `Code.gs` later, use **Deploy > Manage deployments > Edit > New version** so the same URL keeps working.

### 2. Put the app online (GitHub Pages)
Repository **Settings > Pages** > Source: **Deploy from a branch**, branch `main`, folder `/ (root)`.
On a free GitHub account the repository has to be public for Pages.

### 3. Install on Android
Open the Pages link in Chrome > menu (⋮) > **Add to Home screen** / **Install app**.
Allow notifications when asked: that is how the rest alert reaches you with the screen off.
If the alert makes a sound, long-press the notification > settings, turn sound off and keep vibration on.

## Files
- `index.html`, `styles.css`, `app.js`: the app
- `figures.js`: stick-figure drawings
- `data.js`: built-in copy of the plan, used until the sheet is connected (health notes left out on purpose)
- `sw.js`, `manifest.json`, `icons/`: offline use and install
- `apps-script/Code.gs`: the sheet bridge

## What's in the app
- Workout: Days A, B, C from your Plan tab, 8-week block strip (tap a week), deload week fills in half the sets and about 10% less weight, mobility test inputs in test weeks.
- During a session: weight and reps per set, vibrating rest timer, add or remove sets, swap, skip, add an exercise (from your plan or a new name), remove one for today.
- After a session: summary with time, sets, kg lifted and new personal records.
- History: month calendar of training days (this phone and your sheet) and each session's details.
- Progress: sessions per week, per-exercise best weight, estimated max and volume charts, body weight log (saved to Session Log as "Body weight"), mobility test results.
- Settings > Edit days: add, remove or reorder exercises per day. Changes stay on the phone; your sheet is not changed.
