const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const sharp = require("sharp");

admin.initializeApp();

const db      = admin.firestore();
const storage = admin.storage();

// Practice start — use UTC noon so day math matches entry dates (also parsed at noon).
const PRACTICE_START_DATE = new Date("2023-02-01T12:00:00Z");

// ENTRY_SECRET is stored as a Firebase Secret (not an env var in plain text).
// Set it once with: firebase functions:secrets:set ENTRY_SECRET
const entrySecret = defineSecret("ENTRY_SECRET");

// Max decoded image size accepted per image in the images[] array.
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

// Max width for resized images uploaded to Storage.
const MAX_IMAGE_WIDTH = 640;

// Storage bucket for the project.
const BUCKET = "everyday-altar.firebasestorage.app";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Return the number of whole days between two Dates (b - a).
function daysBetween(a, b) {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.floor((b.getTime() - a.getTime()) / msPerDay);
}

// Compute the zero-indexed note number for a given entry date string (YYYY-MM-DD).
function computeNoteNumber(dateStr) {
  // Parse as UTC noon to avoid DST boundary issues.
  const entryDate = new Date(`${dateStr}T12:00:00Z`);
  return daysBetween(PRACTICE_START_DATE, entryDate);
}

// Decode a base64 string, validate its size, resize via sharp, and upload to
// Storage. Returns the public download URL with token.
async function processAndUploadImage(base64Str, storagePath) {
  const buffer = Buffer.from(base64Str, "base64");

  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    const mb = (buffer.byteLength / (1024 * 1024)).toFixed(1);
    throw Object.assign(
      new Error(`Image exceeds 2MB limit (got ${mb}MB)`),
      { statusCode: 400 }
    );
  }

  // Rotate based on EXIF orientation tag first, then strip EXIF.
  // iOS stores photos in sensor-native orientation with an EXIF correction hint;
  // without this, images appear sideways or upside-down after EXIF is stripped.
  const jpeg = await sharp(buffer)
    .rotate()
    .resize({ width: MAX_IMAGE_WIDTH, withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();

  const bucket = storage.bucket(BUCKET);
  const file   = bucket.file(storagePath);

  await file.save(jpeg, {
    metadata: { contentType: "image/jpeg" },
    // Make the file publicly readable via its download URL.
    public: false,
  });

  // Generate a signed download URL that doesn't expire for 100 years
  // (effectively permanent for a personal archive).
  const [signedUrl] = await file.getSignedUrl({
    action:  "read",
    expires: "01-01-2425",
  });

  return signedUrl;
}

// ---------------------------------------------------------------------------
// createEntry — HTTP Cloud Function
// ---------------------------------------------------------------------------

exports.createEntry = onRequest(
  {
    secrets:    [entrySecret],
    memory:     "512MiB",
    timeoutSeconds: 120,
    cors: false,
  },
  async (req, res) => {
    // Only accept POST.
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    // Validate shared secret.
    const authHeader = req.headers["authorization"] ?? "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";

    if (!token || token !== entrySecret.value()) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    // Parse and validate request body.
    const { date, text, images } = req.body;

    if (!date || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: "date is required (YYYY-MM-DD)" });
    }
    if (text !== undefined && typeof text !== "string") {
      return res.status(400).json({ error: "text must be a string" });
    }
    if (images !== undefined && !Array.isArray(images)) {
      return res.status(400).json({ error: "images must be an array" });
    }

    // Compute note number from date.
    const noteNumber = computeNoteNumber(date);

    // Process images (if any).
    const imgPaths = [];

    if (images && images.length > 0) {
      for (let i = 0; i < images.length; i++) {
        const storagePath = `entries/${date}-${i}.jpg`;
        const url = await processAndUploadImage(images[i], storagePath);
        imgPaths.push(url);
      }
    }

    // Build the Firestore document.
    const now       = admin.firestore.Timestamp.now();
    const entryDate = admin.firestore.Timestamp.fromDate(
      new Date(`${date}T12:00:00Z`)
    );

    // Upsert: check for an existing entry with this date string.
    const existing = await db
      .collection("entries")
      .where("dateStr", "==", date)
      .limit(1)
      .get();

    let docRef;
    let isNew = true;

    if (!existing.empty) {
      // Update the existing document.
      docRef = existing.docs[0].ref;
      isNew  = false;
    } else {
      // Create a new document with auto-generated ID.
      docRef = db.collection("entries").doc();
    }

    const writeData = {
      dateStr:    date,          // string "YYYY-MM-DD" — used for upsert lookup
      date:       entryDate,     // Timestamp — used for ordering in the feed
      updatedAt:  now,
      noteNumber,
      text:       text ?? "",
      imgPaths,
    };

    if (isNew) {
      writeData.createdAt = now;
    }

    await docRef.set(writeData, { merge: !isNew });

    return res.status(200).json({
      id:         docRef.id,
      noteNumber,
      date,
      text:       text ?? "",
      imgPaths,
      created:    isNew,
    });
  }
);
