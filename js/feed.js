import { db } from "./firebase.js";
import {
  collection,
  query,
  orderBy,
  limit,
  startAfter,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

// imgPaths stores full Firebase Storage download URLs (with token), so they
// can be used directly as img.src with no transformation needed.

// Practice start date — used to compute noteNumber for entries that pre-date
// the Cloud Function (which now stores noteNumber directly on the document).
const PRACTICE_START = new Date("2023-02-01T12:00:00Z");

const PAGE_SIZE = 20;

const feedEl      = document.getElementById("feed");
const loadMoreBtn = document.getElementById("load-more");
const emptyState  = document.getElementById("empty-state");
const errorState  = document.getElementById("error-state");

let lastDoc = null;  // cursor for pagination

// Build a Firestore query, optionally continuing from the last loaded document.
function buildQuery() {
  const entriesRef = collection(db, "entries");
  if (lastDoc) {
    return query(entriesRef, orderBy("date", "desc"), startAfter(lastDoc), limit(PAGE_SIZE));
  }
  return query(entriesRef, orderBy("date", "desc"), limit(PAGE_SIZE));
}

// Fetch one page of posts and append them to the feed.
async function loadPage() {
  loadMoreBtn.disabled = true;

  try {
    const snapshot = await getDocs(buildQuery());

    // First load, nothing returned → show empty state.
    if (snapshot.empty && !lastDoc) {
      emptyState.hidden = false;
      loadMoreBtn.hidden = true;
      return;
    }

    for (const docSnap of snapshot.docs) {
      feedEl.appendChild(buildArticle(docSnap.data()));
    }

    if (snapshot.docs.length > 0) {
      lastDoc = snapshot.docs[snapshot.docs.length - 1];
    }

    // Hide load-more when the page is smaller than PAGE_SIZE (no more data).
    if (snapshot.docs.length < PAGE_SIZE) {
      loadMoreBtn.hidden = true;
    } else {
      loadMoreBtn.disabled = false;
    }
  } catch (err) {
    console.error("Failed to load posts:", err);
    errorState.hidden = false;
    loadMoreBtn.hidden = true;
  }
}

// Format a Firestore Timestamp for display as YYYY-MM-DD.
function formatDate(timestamp) {
  const d = timestamp.toDate();
  const yyyy = d.getFullYear();
  const mm   = String(d.getMonth() + 1).padStart(2, "0");
  const dd   = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// Return the note number for an entry. New entries have noteNumber stored
// directly; older entries that predate the Cloud Function get it computed here.
function getNoteNumber(entry) {
  if (entry.noteNumber != null) return entry.noteNumber;
  // Fall back: compute from date Timestamp using the practice start date.
  const msPerDay = 1000 * 60 * 60 * 24;
  const entryDate = entry.date.toDate();
  return Math.floor((entryDate.getTime() - PRACTICE_START.getTime()) / msPerDay);
}

// Stack multiple images in one cell; click cycles which layer is visible.
function buildImageStack(urls, dateLabel) {
  const stack = document.createElement("div");
  stack.className = "image-stack";
  const multi = urls.length > 1;
  if (multi) {
    stack.classList.add("image-stack--multi");
    stack.setAttribute("role", "button");
    stack.setAttribute("tabindex", "0");
    stack.setAttribute(
      "aria-label",
      `Photos from ${dateLabel}. Click to show next image.`
    );
  }

  urls.forEach((url, index) => {
    const img = document.createElement("img");
    img.src = url;
    img.alt = multi
      ? `Photo ${index + 1} of ${urls.length} from ${dateLabel}`
      : `Photo from ${dateLabel}`;
    img.decoding = "async";
    if (multi) {
      if (index === 0) img.classList.add("is-active");
    }
    stack.appendChild(img);
  });

  if (multi) {
    const counter = document.createElement("span");
    counter.className = "image-stack__counter";
    counter.setAttribute("aria-hidden", "true");
    counter.textContent = `1 / ${urls.length}`;
    stack.appendChild(counter);

    let index = 0;
    const images = stack.querySelectorAll("img");

    function showAt(i) {
      index = i;
      images.forEach((img, j) => {
        img.classList.toggle("is-active", j === index);
      });
      counter.textContent = `${index + 1} / ${urls.length}`;
    }

    function showNext() {
      showAt((index + 1) % urls.length);
    }

    stack.addEventListener("click", (e) => {
      e.preventDefault();
      showNext();
    });
    stack.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        showNext();
      }
    });
  }

  return stack;
}

// Build an <article> element for a single entry.
function buildArticle(entry) {
  const article = document.createElement("article");
  const dateLabel = formatDate(entry.date);

  if (entry.imgPaths && entry.imgPaths.length > 0) {
    article.appendChild(buildImageStack(entry.imgPaths, dateLabel));
  }

  // Text (new field) with fallback to caption (old field) for older entries.
  const bodyText = entry.text ?? entry.caption ?? "";
  if (bodyText) {
    const textEl = document.createElement("p");
    textEl.className = "entry-text";
    textEl.textContent = bodyText;
    article.appendChild(textEl);
  }

  // Date and note number line.
  const dateLine = document.createElement("p");
  dateLine.className = "entry-date";
  dateLine.textContent = `{ ${getNoteNumber(entry)} — ${formatDate(entry.date)} }`;
  article.appendChild(dateLine);

  let randomRotation = Math.random() * 5 - 2.5;
  article.style.transform = `rotate(${randomRotation}deg)`;
  return article;
}

// Wire up load-more button.
loadMoreBtn.addEventListener("click", loadPage);

// Initial page load.
loadPage();
