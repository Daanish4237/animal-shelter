// worker.js - Cloudflare Worker entry point
// Serves static assets from public/ and handles POST /api/chat with Workers AI.

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MAX_TURNS = 8;
const MAX_CHARS = 500;
const MAX_REPLY_TOKENS = 220;

const shelter = {
  "name": "Happy Paws Shelter",
  "tagline": "Every animal here is waiting for someone to say hello.",
  "assistant": { "name": "Jarvis", "language": "en-MY" },
  "address": "Jalan Contoh, Seri Kembangan, Selangor",
  "hours": [
    { "days": "Tuesday to Friday", "time": "10:00 AM to 5:00 PM" },
    { "days": "Saturday and Sunday", "time": "9:00 AM to 6:00 PM" },
    { "days": "Monday", "time": "Closed" }
  ],
  "contact": { "phone": "REPLACE-WITH-YOUR-PHONE", "email": "hello@example.org" },
  "adoption_steps": [
    "Meet the animals. Visit during opening hours and spend time with the ones you like.",
    "Fill in a short adoption form so we can learn about your home and daily routine.",
    "Chat with one of our staff. We'll help you choose the right match.",
    "Pay the adoption fee and sign the adoption agreement.",
    "Take your new family member home. We follow up after two weeks to see how things are going."
  ],
  "fees": [
    { "item": "Dog adoption", "amount": "RM 150" },
    { "item": "Cat adoption", "amount": "RM 100" },
    { "item": "Rabbit adoption", "amount": "RM 50" }
  ],
  "policies": [
    "Adopters must be at least 21 years old.",
    "All animals are vaccinated and dewormed before adoption. Dogs and cats are neutered or spayed, or we book it for you.",
    "We ask adopters of dogs and cats to keep them safe at home, with a secure fence or window screens.",
    "If an adoption doesn't work out, the animal can always come back to us."
  ],
  "faqs": [
    { "q": "Can I bring my family and other pets to meet an animal?", "a": "Yes. We encourage it. Please bring everyone who will live with the new pet, and let us know first if you want to introduce a dog you already have." },
    { "q": "Can I reserve an animal online?", "a": "Not yet. Animals are matched in person, so please visit us and talk to our staff." },
    { "q": "Do you take in strays or surrendered pets?", "a": "We accept surrenders by appointment, depending on space. Please contact us to arrange it." },
    { "q": "Can I volunteer?", "a": "Yes. We welcome volunteers for dog walking, cat socialising and weekend events. Ask our staff for the volunteer sign-up." },
    { "q": "How can I donate?", "a": "Donations of food, blankets and money are all welcome. Ask our staff at the front desk how to give." }
  ]
};

const pets = [
  { "id": "milo", "name": "Milo", "species": "dog", "breed": "Mixed breed", "sex": "male", "age_text": "About 2 years", "size": "medium", "good_with_kids": true, "good_with_cats": false, "good_with_dogs": true, "temperament": "Playful and eager to please", "description": "Milo loves fetch and learns tricks fast. He needs a daily walk and a family that enjoys being outdoors.", "status": "available" },
  { "id": "bella", "name": "Bella", "species": "dog", "breed": "Mixed breed", "sex": "female", "age_text": "About 5 years", "size": "large", "good_with_kids": true, "good_with_cats": true, "good_with_dogs": true, "temperament": "Gentle and calm", "description": "Bella is a quiet sweetheart who walks well on a lead and is relaxed around visitors. She would suit a first-time dog owner.", "status": "available" },
  { "id": "coco", "name": "Coco", "species": "dog", "breed": "Mixed breed", "sex": "female", "age_text": "About 4 months", "size": "small", "good_with_kids": true, "good_with_cats": true, "good_with_dogs": true, "temperament": "Curious and full of energy", "description": "Coco is a puppy who is just starting to learn house rules. She needs patient training and lots of company.", "status": "available" },
  { "id": "mochi", "name": "Mochi", "species": "cat", "breed": "Domestic short hair", "sex": "female", "age_text": "About 1 year", "size": "small", "good_with_kids": true, "good_with_cats": true, "good_with_dogs": false, "temperament": "Affectionate lap cat", "description": "Mochi purrs the moment you sit down. She is happiest in a calm home where she can follow you from room to room.", "status": "available" },
  { "id": "oreo", "name": "Oreo", "species": "cat", "breed": "Domestic short hair", "sex": "male", "age_text": "About 4 years", "size": "medium", "good_with_kids": false, "good_with_cats": true, "good_with_dogs": false, "temperament": "Independent and quiet", "description": "Oreo likes his own space and gentle company. He would do best in an adult household without small children.", "status": "available" },
  { "id": "luna", "name": "Luna", "species": "cat", "breed": "Persian mix", "sex": "female", "age_text": "About 9 years", "size": "medium", "good_with_kids": true, "good_with_cats": true, "good_with_dogs": false, "temperament": "Sweet and slow-moving", "description": "Luna is a senior cat looking for a peaceful retirement home. She needs regular brushing and enjoys sunny windowsills.", "status": "available" },
  { "id": "clover", "name": "Clover", "species": "rabbit", "breed": "Dutch", "sex": "female", "age_text": "About 1 year", "size": "small", "good_with_kids": true, "good_with_cats": false, "good_with_dogs": false, "temperament": "Shy at first, then very friendly", "description": "Clover enjoys fresh greens and exploring. She needs a spacious pen and time out of it every day.", "status": "available" },
  { "id": "biscuit", "name": "Biscuit", "species": "dog", "breed": "Mixed breed", "sex": "male", "age_text": "About 9 years", "size": "medium", "good_with_kids": true, "good_with_cats": true, "good_with_dogs": true, "temperament": "Mellow and loyal", "description": "Biscuit is happy with short strolls and a soft bed. He has been waiting a long time for a home of his own.", "status": "available" }
];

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

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function cleanMessages(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_CHARS) }))
    .filter((m) => m.content)
    .slice(-MAX_TURNS);
}

function extractReply(result) {
  const text = result?.response ?? result?.choices?.[0]?.message?.content ?? "";
  return String(text).trim();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
      if (!env.AI) return jsonResponse({ error: "missing_ai_binding" }, 500);

      let body;
      try { body = await request.json(); } catch { return jsonResponse({ error: "bad_request" }, 400); }

      const messages = cleanMessages(body?.messages);
      if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
        return jsonResponse({ error: "bad_request" }, 400);
      }

      try {
        const result = await env.AI.run(MODEL, {
          messages: [{ role: "system", content: buildSystemPrompt() }, ...messages],
          max_tokens: MAX_REPLY_TOKENS,
          temperature: 0.4,
        });
        const reply = extractReply(result);
        if (!reply) return jsonResponse({ error: "empty_reply" }, 502);
        return jsonResponse({ reply });
      } catch (error) {
        console.error("Workers AI error:", error);
        return jsonResponse({ error: "unavailable", detail: String(error) }, 503);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
