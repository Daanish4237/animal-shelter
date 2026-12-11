// app.js: renders the shelter site from data/*.json and runs the voice assistant.
// Listening and speaking use the browser's built-in speech features (free).
// The answers come from /api/chat, which knows the same shelter and pet data the page shows.

const $ = (selector, root = document) => root.querySelector(selector);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

const SPECIES_EMOJI = { dog: "🐶", cat: "🐱", rabbit: "🐰" };
const AGE_LABEL = { baby: "Baby", young: "Young", adult: "Adult", senior: "Senior" };

const app = { pets: [], shelter: null, filter: "all" };

// ---------------------------------------------------------------------------
// Page content
// ---------------------------------------------------------------------------

async function loadData() {
  const [pets, shelter] = await Promise.all([
    fetch("/data/pets.json").then((r) => r.json()),
    fetch("/data/shelter.json").then((r) => r.json()),
  ]);
  app.pets = pets.filter((p) => p.status !== "adopted");
  app.shelter = shelter;
}

function renderShelter() {
  const s = app.shelter;
  document.title = `${s.name}: adopt a dog, cat or rabbit`;
  for (const node of document.querySelectorAll("[data-shelter]")) {
    node.textContent = s[node.dataset.shelter];
  }

  const assistantName = s.assistant?.name ?? "Assistant";
  for (const node of document.querySelectorAll("[data-assistant]")) {
    node.textContent = assistantName;
  }
  $("#orb").setAttribute("aria-label", `Talk to ${assistantName}`);

  $("#steps").replaceChildren(...s.adoption_steps.map((t) => el("li", { text: t })));
  $("#fees").replaceChildren(
    ...s.fees.map((f) => el("div", {}, el("dt", { text: f.item }), el("dd", { text: f.amount }))),
  );
  $("#policies").replaceChildren(...s.policies.map((t) => el("li", { text: t })));
  $("#faq-list").replaceChildren(
    ...s.faqs.map((f) => el("details", {}, el("summary", { text: f.q }), el("p", { text: f.a }))),
  );
  $("#hours").replaceChildren(
    ...s.hours.map((h) => el("div", {}, el("dt", { text: h.days }), el("dd", { text: h.time }))),
  );
  $("#address").textContent = s.address;
  const lines = $("#contact-lines");
  lines.replaceChildren(
    s.contact.phone ? el("span", { text: `Phone: ${s.contact.phone}` }) : "",
    s.contact.phone && s.contact.email ? el("br") : "",
    s.contact.email ? el("a", { href: `mailto:${s.contact.email}`, text: s.contact.email }) : "",
  );
}

function petCard(pet) {
  const tags = [];
  if (pet.good_with_kids) tags.push("Good with kids");
  if (pet.good_with_cats) tags.push("Good with cats");
  if (pet.good_with_dogs) tags.push("Good with dogs");
  return el(
    "article",
    { class: "pet", id: `pet-${pet.id}`, "data-species": pet.species },
    el("div", { class: "pet-photo", "aria-hidden": "true", text: SPECIES_EMOJI[pet.species] ?? "🐾" }),
    el(
      "div",
      { class: "pet-body" },
      el("h3", { text: pet.name }),
      el("p", {
        class: "pet-meta",
        text: `${pet.breed}, ${pet.sex}, ${pet.age_text}, ${pet.size}`,
      }),
      el("p", { text: pet.description }),
      el("ul", { class: "tags" }, ...tags.map((t) => el("li", { text: t }))),
    ),
  );
}

function renderPets() {
  const visible = app.pets.filter((p) => app.filter === "all" || p.species === app.filter);
  const grid = $("#pet-grid");
  if (visible.length === 0) {
    grid.replaceChildren(el("p", { class: "empty", text: "No animals to show here right now. Please check back soon." }));
    return;
  }
  grid.replaceChildren(...visible.map(petCard));
}

function renderFilters() {
  const species = ["all", ...new Set(app.pets.map((p) => p.species))];
  const box = $("#filters");
  box.replaceChildren(
    ...species.map((name) => {
      const label = name === "all" ? "All" : `${name[0].toUpperCase()}${name.slice(1)}s`;
      const chip = el("button", { type: "button", class: "chip", "aria-pressed": String(name === app.filter), text: label });
      chip.addEventListener("click", () => setFilter(name));
      return chip;
    }),
  );
}

function setFilter(name) {
  app.filter = name;
  renderFilters();
  renderPets();
}

// ---------------------------------------------------------------------------
// Showing an animal on the page
// ---------------------------------------------------------------------------

function showPet(id) {
  const pet = app.pets.find((p) => p.id === id);
  if (!pet) return;
  if (app.filter !== "all" && app.filter !== pet.species) setFilter("all");
  const card = document.getElementById(`pet-${pet.id}`);
  if (!card) return;

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  card.classList.add("is-highlighted");
  setTimeout(() => card.classList.remove("is-highlighted"), 6000);
}

// If the reply names an animal, show the first one it mentions.
function highlightMentionedPet(reply) {
  const text = reply.toLowerCase();
  let first = null;
  for (const pet of app.pets) {
    const escaped = pet.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`\\b${escaped}\\b`).exec(text);
    if (match && (!first || match.index < first.index)) first = { id: pet.id, index: match.index };
  }
  if (first) showPet(first.id);
}

// ---------------------------------------------------------------------------
// The voice assistant
// ---------------------------------------------------------------------------

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const synth = window.speechSynthesis;

const ui = {
  guide: $("#guide"),
  orb: $("#orb"),
  status: $("#guide-status"),
  you: $("#you"),
  reply: $("#reply"),
  form: $("#ask-form"),
  input: $("#ask-input"),
  speak: $("#speak-toggle"),
  handsFree: $("#hands-free"),
  handsFreeLabel: $("#hands-free-label"),
};

const MAX_HISTORY = 8;
const assistant = { state: "idle", history: [], recognition: null };

function idleMessage() {
  return Recognition
    ? "Tap the circle and ask a question."
    : "Voice input isn't supported in this browser. Type your question below.";
}

function setState(state, message, isError = false) {
  assistant.state = state;
  ui.guide.dataset.state = state;
  ui.status.textContent = message ?? idleMessage();
  ui.status.classList.toggle("error", isError);
}

// --- speaking ---------------------------------------------------------------

function pickVoice() {
  const voices = synth?.getVoices() ?? [];
  const wanted = (app.shelter?.assistant?.language ?? "en-MY").toLowerCase();
  // Try exact match first, then language prefix match, then English fallback
  return (
    voices.find((v) => v.lang.toLowerCase() === wanted) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(wanted.split("-")[0])) ??
    voices.find((v) => v.lang.toLowerCase().startsWith("en")) ??
    voices[0] ??
    null
  );
}

function stopSpeaking() {
  synth?.cancel();
}

function afterReply() {
  if (ui.handsFree.checked && Recognition) listen();
  else setState("idle");
}

function speak(text) {
  const clean = text.replace(/[*_`#>~]/g, "").replace(/\s+/g, " ").trim();
  if (!synth || !ui.speak.checked || !clean) {
    afterReply();
    return;
  }
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  const voice = pickVoice();
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = "en-US";
  }
  utterance.pitch = 0.95;
  utterance.onstart = () => setState("speaking", "Speaking. Tap the circle to interrupt.");
  utterance.onend = afterReply;
  utterance.onerror = afterReply;
  synth.speak(utterance);
}

// --- asking -----------------------------------------------------------------

async function ask(question) {
  const text = question.trim();
  if (!text || assistant.state === "thinking") return;

  stopSpeaking();
  assistant.history.push({ role: "user", content: text });
  assistant.history = assistant.history.slice(-MAX_HISTORY);
  ui.you.textContent = `You: ${text}`;
  ui.reply.textContent = "";
  setState("thinking", "Thinking…");

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: assistant.history }),
    });
    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`chat failed: ${response.status} ${errBody}`);
    }
    const { reply } = await response.json();

    assistant.history.push({ role: "assistant", content: reply });
    assistant.history = assistant.history.slice(-MAX_HISTORY);
    ui.reply.textContent = reply;
    highlightMentionedPet(reply);
    speak(reply);
  } catch (error) {
    console.error(error);
    assistant.history.pop(); // forget the question that failed
    setState(
      "idle",
      "The assistant isn't available right now. You can still browse the animals and questions on this page.",
      true,
    );
  }
}

// --- listening --------------------------------------------------------------

function listenError(code) {
  if (code === "not-allowed" || code === "service-not-allowed") {
    return "Microphone access is blocked. Allow it in your browser's address bar, or type your question.";
  }
  if (code === "no-speech") return "I didn't hear anything. Tap the circle and try again.";
  if (code === "audio-capture") return "No microphone was found. You can type your question instead.";
  if (code === "network") return "The browser's speech service couldn't be reached. You can type your question instead.";
  return "Listening didn't work. Tap the circle to try again, or type your question.";
}

function listen() {
  if (!Recognition) return;
  stopSpeaking();

  const recognition = new Recognition();
  recognition.lang = app.shelter?.assistant?.language ?? "en-US";
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  let heard = "";
  let failed = false;

  recognition.onstart = () => {
    ui.you.textContent = "";
    ui.reply.textContent = "";
    setState("listening", "Listening… tap the circle when you're done.");
  };
  recognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) heard += result[0].transcript;
      else interim += result[0].transcript;
    }
    ui.you.textContent = `You: ${(heard + interim).trim()}`;
  };
  recognition.onerror = (event) => {
    if (event.error === "aborted") return; // we stopped it ourselves
    failed = true;
    ui.handsFree.checked = false; // don't loop on errors
    setState("idle", listenError(event.error), true);
  };
  recognition.onend = () => {
    // If it was detached (a typed question took over), ignore whatever it heard.
    const detached = assistant.recognition !== recognition;
    if (!detached) assistant.recognition = null;
    if (failed || detached) return;
    if (heard.trim()) void ask(heard);
    else if (assistant.state === "listening") {
      ui.handsFree.checked = false; // heard nothing: stop auto-listening
      setState("idle");
    }
  };

  assistant.recognition = recognition;
  try {
    recognition.start();
  } catch {
    assistant.recognition = null;
    setState("idle", listenError("unknown"), true);
  }
}

function detachRecognition() {
  const current = assistant.recognition;
  assistant.recognition = null;
  current?.abort();
}

function stopListening() {
  assistant.recognition?.stop(); // lets the final result arrive, then onend runs
}

// --- controls ---------------------------------------------------------------

ui.orb.addEventListener("click", () => {
  if (assistant.state === "thinking") return;
  if (!Recognition) {
    ui.input.focus();
    return;
  }
  if (assistant.state === "listening") stopListening();
  else listen(); // from idle, or to interrupt speaking
});

ui.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const question = ui.input.value;
  ui.input.value = "";
  detachRecognition();
  void ask(question);
});

ui.handsFree.addEventListener("change", () => {
  if (ui.handsFree.checked && assistant.state === "idle") listen();
});

ui.speak.addEventListener("change", () => {
  if (!ui.speak.checked) stopSpeaking();
});

window.addEventListener("pagehide", () => {
  stopSpeaking();
  detachRecognition();
});

if (!Recognition) ui.handsFreeLabel.hidden = true;
setState("idle");

// ---------------------------------------------------------------------------
// Go
// ---------------------------------------------------------------------------

loadData()
  .then(() => {
    renderShelter();
    renderFilters();
    renderPets();
    synth?.getVoices(); // starts loading the voice list early
  })
  .catch((error) => {
    console.error(error);
    $("#pet-grid").replaceChildren(el("p", { class: "empty", text: "We couldn't load the animals. Please refresh the page." }));
  });
