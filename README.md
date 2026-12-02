# everyday altar

A public archive of a daily creative practice. Something made, documented, every day.

Instagram archive: [@everydayaltar](https://instagram.com/everydayaltar)

---

## What it is

- Static site hosted on GitHub Pages
- Posts stored in Firebase Firestore (collection: `entries`, auto-generated doc IDs)
- Images stored in Firebase Storage under `entries/`
- No server, no build step, no framework

---

## Setup

### 1. Create a Firebase project

1. Go to [console.firebase.google.com](https://console.firebase.google.com) and create a new project.
2. Enable **Firestore** (native mode).
3. Enable **Storage**.
4. Register a **Web app** inside the project.

### 2. Add the Firebase config

Open `js/firebase.js` and replace all `"REPLACE_ME"` values with the config object from:

> Firebase Console → Project Settings → Your apps → Web app → SDK setup and configuration

```js
const firebaseConfig = {
  apiKey:            "...",
  authDomain:        "....firebaseapp.com",
  projectId:         "...",
  storageBucket:     "....appspot.com",
  messagingSenderId: "...",
  appId:             "..."
};
```

The web config object is intentionally public and safe to commit.

### 3. Deploy Firebase rules

Install the Firebase CLI if you haven't:

```sh
npm install -g firebase-tools
firebase login
firebase use --add   # select your project
```

Then deploy rules:

```sh
firebase deploy --only firestore,storage
```

---

## Running locally

No build step. Just open `index.html` in a browser. Since the Firebase SDK is loaded
over CDN and uses ESM modules, you need a local HTTP server (not `file://`):

```sh
# Python
python3 -m http.server 8000

# Node (npx)
npx serve .
```

Then open `http://localhost:8000`.

---

## Deploying to GitHub Pages

Push to the `main` branch. The GitHub Actions workflow at `.github/workflows/deploy.yml`
automatically publishes the site to the `gh-pages` branch via `peaceiris/actions-gh-pages`.

Enable Pages in repo settings:

> Settings → Pages → Source: Deploy from branch → Branch: `gh-pages` / `/ (root)`

The site will be available at `https://{your-github-username}.github.io/{repo-name}/`.

---

## DNS (custom domain — do this at your registrar)

To serve from a custom domain, add a `CNAME` file to the repo root containing the domain,
and add a DNS record at your registrar:

| Type  | Name      | Value                        |
|-------|-----------|------------------------------|
| CNAME | everyday  | {your-github-username}.github.io |

Then in GitHub repo settings:

> Settings → Pages → Custom domain → enter the domain → Save → Enforce HTTPS (after cert is ready)

Do not touch the apex domain records for your primary site.

---

## Data model

Firestore collection `entries`, document ID = auto-generated:

```json
{
  "date":      "Timestamp",
  "createdAt": "Timestamp",
  "caption":   "Caption or writing. Can be empty.",
  "imgPaths":  ["https://firebasestorage.googleapis.com/v0/b/...entries%2Ffilename.jpg?alt=media&token=..."]
}
```

`imgPaths` stores full Firebase Storage download URLs (with `?alt=media&token=...`). The feed uses them directly as `img.src` — no SDK resolution needed.

Storage layout:

```
entries/
  filename.jpg
  another-image.jpg
```

---

## Firebase authorized domains

For Auth to work (needed for the future write page), add these to:

> Firebase Console → Authentication → Settings → Authorized domains

- `localhost`
- `{your-github-username}.github.io`
- The custom domain, once configured

---

## Adding posts via Apple Shortcuts

New entries are created by calling a Firebase Cloud Function from an Apple Shortcut. The function handles auth, note number calculation, image resizing, Storage upload, and the Firestore write — the Shortcut makes one HTTP call.

### Prerequisites

- Firebase project must be on the **Blaze (pay-as-you-go)** plan — required for Cloud Functions. The free usage tier still applies (2M invocations/month free).

### One-time: deploy the Cloud Function

```sh
npm install -g firebase-tools
firebase login
cd functions && npm install && cd ..
firebase functions:secrets:set ENTRY_SECRET
# paste any long random string when prompted — this is your auth token for Shortcuts
firebase deploy --only functions
```

The function URL after deploy:
```
https://us-central1-everyday-altar.cloudfunctions.net/createEntry
```

### How the Shortcut works (one HTTP call per post)

**POST** to the function URL:

```
Authorization: Bearer YOUR_ENTRY_SECRET
Content-Type: application/json

{
  "date":   "2026-11-30",
  "text":   "today's note",
  "images": ["<base64-encoded JPEG — optional>"]
}
```

- `date`: required, `YYYY-MM-DD` string
- `text`: optional string
- `images`: optional array of base64 strings; each decoded image must be under 2MB (the function resizes to 640px wide before uploading)

**Response on success:**

```json
{
  "id":         "<firestore doc id>",
  "noteNumber": 1398,
  "date":       "2026-11-30",
  "text":       "today's note",
  "imgPaths":   ["https://firebasestorage.googleapis.com/..."],
  "created":    true
}
```

`created: false` means an existing entry for that date was updated (upsert behavior — running the Shortcut twice on the same day overwrites, never duplicates).

### Firestore indexes

The upsert query (`where dateStr == date`) requires a single-field index on `dateStr`. Firestore creates this automatically on the first write; if the console prompts you to create it manually, follow the link it provides.
