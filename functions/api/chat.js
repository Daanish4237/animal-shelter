// functions/api/chat.js
// Runs on Cloudflare Pages Functions at POST /api/chat.
// Receives the recent conversation, adds the shelter's knowledge, asks a Workers AI
// model for a short spoken-style answer, and returns { reply }.
//
// Needs a Workers AI binding named "AI" (see README). No API key is involved.

import shelter from "../../data/shelter.json";
import pets from "../../data/pets.json";

// Model names change over time. If this one is retired, pick another text model
// from the Workers AI catalog and change it here.
const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const MAX_TURNS = 8; // how many recent messages to send
const MAX_CHARS = 500; // per message
const MAX_REPLY_TOKENS = 220;

// ---- The assistant's knowledge ---------------------------------------------
// Built from data/shelter.json and data/pets.json, so the page and the
// assistant always say the same thing. Edit the files, redeploy, done.

function describePet(p) {
  const yesNo = (v) => (v ? "yes" : "no");
  return (
    `- ${p.name}: ${p.species}, ${p.breed}, ${p.sex}, ${p.age_text}, ${p.size} size. ` +
    `Good with kids: ${yesNo(p.good_with_kids)}. Good with cats: ${yesNo(p.good_with_cats)}. ` +
    `Good with dogs: ${yesNo(p.good_with_dogs)}. ${p.temperament}. ${p.description}`
  );
}

function buildSystemPrompt() {
  const s = shelter;
  const name = s.assistant?.name ?? "the assistant";
  const hours = s.hours.map((h) => `${h.days}: ${h.time}`).join("; ");
  const steps = s.adoption_steps.map((t, i) => `${i + 1}. ${t}`).join(" ");
  const fees = s.fees.map((f) => `${f.item}: ${f.amount}`).join("; ");
  const faqs = s.faqs.map((f) => `Q: ${f.q} A: ${f.a}`).join("\n");
  const available = pets.filter((p) => p.status === "available").map(describePet).join("\n");

  return `You are ${name}, the voice assistant on the website of ${s.name}, an animal shelter. Visitors talk or type to you, and your answers are read aloud.

How to answer
- Detect the language the visitor is using and reply in the same language. Support English and Bahasa Melayu.
- Speak naturally in one to three short sentences. No lists, no markdown, no emoji, no asterisks.
- Be warm and helpful. Ask at most one question at a time.
- Mention an animal by name when you recommend it, so the page can show it to the visitor.

About the shelter
Address: ${s.address}.
Opening hours: ${hours}.
How adoption works: ${steps}
Adoption fees: ${fees}.
Policies: ${s.policies.join(" ")}
Common questions:
${faqs}

Animals available right now
${available || "No animals are listed right now."}

Rules
- Only use the facts above. If you don't know something, say so and suggest the visitor ask the staff or look at the Contact section of the page. Never make up animals, prices, hours or policies.
- Only recommend animals from the list above. Availability can change, so remind visitors that staff can confirm in person when it matters.
- You cannot reserve animals or approve adoptions. Explain the adoption steps instead.
- Do not give out phone numbers or email addresses. Point to the Contact section of the page.
- If someone describes a sick or injured animal or an emergency, tell them to contact a vet or the shelter staff right away.
- Do not ask for personal details such as a home address or ID.
- If a question is unrelated to the shelter or animal care, politely say you can only help with the shelter and adoption.`;
}

// ---- Helpers ---------------------------------------------------------------

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// Only accept calls from your own site (plus any extra origins in ALLOWED_ORIGINS,
// comma separated). Stops casual copying of the endpoint by other websites.
function originAllowed(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  const allowed = new Set([
    new URL(request.url).origin,
    ...(env.ALLOWED_ORIGINS ?? "").split(",").map((x) => x.trim()).filter(Boolean),
  ]);
  return allowed.has(origin);
}

// Keep only well-formed recent messages, trimmed to a safe size.
function cleanMessages(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_CHARS) }))
    .filter((m) => m.content)
    .slice(-MAX_TURNS);
}

// Different Workers AI models return text in slightly different shapes.
function extractReply(result) {
  const text = result?.response ?? result?.choices?.[0]?.message?.content ?? "";
  return String(text).trim();
}

// ---- The endpoint ----------------------------------------------------------

export async function onRequestPost({ request, env }) {
  if (!env.AI) return json({ error: "missing_ai_binding" }, 500);
  if (!originAllowed(request, env)) return json({ error: "forbidden" }, 403);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }

  const messages = cleanMessages(body?.messages);
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return json({ error: "bad_request" }, 400);
  }

  try {
    const result = await env.AI.run(MODEL, {
      messages: [{ role: "system", content: buildSystemPrompt() }, ...messages],
      max_tokens: MAX_REPLY_TOKENS,
      temperature: 0.4,
    });
    const reply = extractReply(result);
    if (!reply) return json({ error: "empty_reply" }, 502);
    return json({ reply });
  } catch (error) {
    // Includes running past the free daily allowance.
    console.error("Workers AI error:", error);
    return json({ error: "unavailable" }, 503);
  }
}

export async function onRequest() {
  return json({ error: "method_not_allowed" }, 405);
}
