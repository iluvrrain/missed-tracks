import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const OWNER_UID = "g51AEVOtCrgIMdPnX4teL3oeHCS2";

// Sostituisci con i valori del tuo progetto Firebase
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_AUTH_DOMAIN",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_STORAGE_BUCKET",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const state = {
  lang: "en",
  mood: "all",
  status: "all",
  search: "",
  user: null,
  isOwner: false,
  tracks: [],
  playingId: null,
  unsub: null
};

const grid = document.getElementById("grid");
const statusLine = document.getElementById("statusLine");
const modBar = document.getElementById("modBar");
const ownerInfo = document.getElementById("ownerInfo");

const i18n = {
  en: {
    subtitle: "late-night cassette archive · anonymous tracks & dedications",
    compose: "+ leave a track",
    search: "search recipient, song, message...",
    empty: "no cassettes match this filter yet.",
    loading: "loading cassettes...",
    report: "flag",
    copy: "copy link",
    copied: "copied!",
    invalidUrl: "use an https link from spotify or apple music."
  },
  it: {
    subtitle: "archivio cassette notturne · tracce e dediche anonime",
    compose: "+ lascia una traccia",
    search: "cerca destinatario, canzone, messaggio...",
    empty: "nessuna cassetta corrisponde a questo filtro.",
    loading: "caricamento cassette...",
    report: "segnala",
    copy: "copia link",
    copied: "copiato!",
    invalidUrl: "usa un link https di spotify o apple music."
  }
};

function applyLang() {
  const t = i18n[state.lang];
  document.getElementById("subtitle").textContent = t.subtitle;
  document.getElementById("openComposeBtn").textContent = t.compose;
  document.getElementById("searchInput").placeholder = t.search;
}

function parseMusicUrl(raw) {
  const value = (raw || "").trim();
  if (!value) return { url: "", platform: "" };
  try {
    const u = new URL(value);
    if (u.protocol !== "https:") return { url: "", platform: "" };
    const host = u.hostname.toLowerCase();
    if (host === "open.spotify.com" || host.endsWith(".spotify.com")) {
      return { url: u.toString(), platform: "spotify" };
    }
    if (host === "music.apple.com" || host.endsWith(".music.apple.com")) {
      return { url: u.toString(), platform: "apple" };
    }
    return { url: "", platform: "" };
  } catch {
    return { url: "", platform: "" };
  }
}

async function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(ta);
  return ok;
}

function subscribeTracks() {
  if (state.unsub) state.unsub();
  statusLine.textContent = i18n[state.lang].loading;

  const colRef = collection(db, "tracks");
  const q = state.isOwner
    ? query(colRef, orderBy("createdAt", "desc"))
    : query(colRef, where("status", "==", "published"), orderBy("createdAt", "desc"));

  state.unsub = onSnapshot(
    q,
    (snap) => {
      state.tracks = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      statusLine.textContent = "";
      render();
    },
    (err) => {
      statusLine.textContent = `firestore: ${err.message}`;
    }
  );
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[m]));
}

function render() {
  const t = i18n[state.lang];
  const term = state.search.trim().toLowerCase();

  const items = state.tracks.filter((item) => {
    if (state.mood !== "all" && item.mood !== state.mood) return false;
    if (state.isOwner && state.status !== "all" && (item.status || "published") !== state.status) return false;
    if (term) {
      const hay = `${item.to || ""} ${item.song || ""} ${item.message || ""}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });

  if (!items.length) {
    grid.innerHTML = `<p class="mono">${t.empty}</p>`;
    return;
  }

  grid.innerHTML = items
    .map((item) => {
      const status = item.status || "published";
      const playing = state.playingId === item.id ? "is-playing" : "";
      const shareUrl = item.trackUrl || `${window.location.origin}${window.location.pathname}#tape-${item.id}`;
      const platformLabel = item.platform === "apple" ? "apple music" : "spotify";
      const externalLink = item.trackUrl
        ? `<a class="track-link" href="${escapeHtml(item.trackUrl)}" target="_blank" rel="noopener noreferrer">open ${platformLabel}</a>`
        : "";

      const modControls = state.isOwner
        ? `
          <div class="mod-actions">
            <button data-action="status" data-id="${item.id}" data-val="published" type="button">publish</button>
            <button data-action="status" data-id="${item.id}" data-val="flagged" type="button">flag</button>
            <button data-action="status" data-id="${item.id}" data-val="blocked" type="button">block</button>
            <button class="btn-danger" data-action="delete" data-id="${item.id}" type="button">delete</button>
          </div>
        `
        : `<button data-action="flag" data-id="${item.id}" type="button">${t.report}</button>`;

      return `
        <article class="glass tape ${playing}" id="tape-${item.id}" data-id="${item.id}">
          <div class="tape-head">
            <h3 class="tape-title">${escapeHtml(item.to || "someone")}</h3>
            <span class="status-tag ${status}">${status}</span>
          </div>
          <div class="reels">
            <span class="reel"></span>
            <span class="mono song-label">${escapeHtml(item.song || "")}</span>
            <button data-action="play" data-id="${item.id}" type="button">${state.playingId === item.id ? "stop" : "play"}</button>
          </div>
          <p class="msg">${escapeHtml(item.message || "")}</p>
          <div class="meta-row">
            <span class="mono">#${escapeHtml(item.mood || "night")}</span>
            <div class="track-actions">
              ${externalLink}
              <button class="btn-copy" data-action="copy" data-url="${escapeHtml(shareUrl)}" type="button">${t.copy}</button>
              ${modControls}
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

onAuthStateChanged(auth, (user) => {
  state.user = user;
  state.isOwner = Boolean(user && user.uid === OWNER_UID);
  modBar.classList.toggle("is-visible", state.isOwner);
  ownerInfo.textContent = state.isOwner ? `${user.email} · ${user.uid}` : "";
  subscribeTracks();
});

document.getElementById("langBtn").addEventListener("click", () => {
  state.lang = state.lang === "en" ? "it" : "en";
  applyLang();
  render();
});

document.getElementById("searchInput").addEventListener("input", (e) => {
  state.search = e.target.value;
  render();
});

document.getElementById("moodPills").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-mood]");
  if (!btn) return;
  state.mood = btn.dataset.mood;
  document.querySelectorAll("#moodPills .pill").forEach((b) => b.classList.toggle("is-active", b === btn));
  render();
});

document.getElementById("statusPills").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-status]");
  if (!btn) return;
  state.status = btn.dataset.status;
  document.querySelectorAll("#statusPills .pill").forEach((b) => b.classList.toggle("is-active", b === btn));
  render();
});

grid.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const { action, id, val, url } = btn.dataset;

  if (action === "play") {
    state.playingId = state.playingId === id ? null : id;
    render();
  } else if (action === "copy") {
    const ok = await copyToClipboard(url || "");
    if (ok) {
      const prev = btn.textContent;
      btn.textContent = i18n[state.lang].copied;
      btn.classList.add("is-copied");
      setTimeout(() => {
        btn.textContent = prev;
        btn.classList.remove("is-copied");
      }, 1500);
    }
  } else if (action === "flag") {
    await addDoc(collection(db, "reports"), { trackId: id, createdAt: serverTimestamp() });
    statusLine.textContent = state.lang === "it" ? "segnalata." : "reported.";
  } else if (action === "status" && state.isOwner) {
    await updateDoc(doc(db, "tracks", id), { status: val });
  } else if (action === "delete" && state.isOwner) {
    await deleteDoc(doc(db, "tracks", id));
  }
});

const composeModal = document.getElementById("composeModal");
document.getElementById("openComposeBtn").addEventListener("click", () => composeModal.classList.add("is-open"));
document.getElementById("closeComposeBtn").addEventListener("click", () => composeModal.classList.remove("is-open"));

document.getElementById("composeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fb = document.getElementById("composeFeedback");
  const rawUrl = document.getElementById("urlInput").value.trim();
  const parsed = parseMusicUrl(rawUrl);

  if (rawUrl && !parsed.url) {
    fb.textContent = i18n[state.lang].invalidUrl;
    return;
  }

  fb.textContent = "sending...";
  try {
    await addDoc(collection(db, "tracks"), {
      to: document.getElementById("toInput").value.trim(),
      song: document.getElementById("songInput").value.trim(),
      trackUrl: parsed.url,
      platform: parsed.platform,
      mood: document.getElementById("moodSelect").value,
      message: document.getElementById("msgInput").value.trim(),
      status: "published",
      createdAt: serverTimestamp()
    });
    e.target.reset();
    fb.textContent = "";
    composeModal.classList.remove("is-open");
  } catch (err) {
    fb.textContent = err.message;
  }
});

const authModal = document.getElementById("authModal");
document.getElementById("ownerBtn").addEventListener("click", () => {
  if (state.isOwner) modBar.scrollIntoView({ behavior: "smooth" });
  else authModal.classList.add("is-open");
});
document.getElementById("closeAuthBtn").addEventListener("click", () => authModal.classList.remove("is-open"));

document.getElementById("authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fb = document.getElementById("authFeedback");
  fb.textContent = "signing in...";
  try {
    await signInWithEmailAndPassword(
      auth,
      document.getElementById("emailInput").value.trim(),
      document.getElementById("passInput").value
    );
    fb.textContent = "";
    authModal.classList.remove("is-open");
  } catch (err) {
    fb.textContent = err.message;
  }
});

document.getElementById("signOutBtn").addEventListener("click", () => signOut(auth));

applyLang();