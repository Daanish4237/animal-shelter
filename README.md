# Animal shelter site with a voice assistant

A static site plus one serverless function, built for free hosting on Cloudflare Pages.
Visitors browse the animals, or tap the circle and talk to the assistant ("Jarvis" by default).
It listens, answers out loud, and scrolls to the animal it mentions.

```
index.html, style.css, app.js     the site and the voice logic (no build step)
data/shelter.json                 name, assistant name, hours, fees, adoption steps, policies, FAQs
data/pets.json                    the animals
functions/api/chat.js             the assistant's brain (Cloudflare Workers AI)
```

How it works:
- **Listening** and **speaking** use the browser's built-in speech features. They cost nothing.
- **Answers** come from `functions/api/chat.js`, which gives an AI model your `shelter.json` and
  `pets.json` and asks for a short spoken-style reply. No API key is needed: the function uses a
  Cloudflare "Workers AI" binding.
- The page and the assistant both read the same two data files, so they always agree.

## 1. Make it yours

1. Edit `data/shelter.json`: shelter name, address, hours, fees, policies, FAQs, your real phone
   and email (these appear on the page only, never in the assistant's prompt).
2. `assistant.name` is what the assistant calls itself. "Jarvis" is a Marvel character name, so
   consider a shelter-themed name for a public site.
3. `assistant.language` is the speech recognition language (`en-MY` for Malaysian English,
   `en-US`, `en-GB`, `ms-MY` and so on). Replies are written in English.
4. Edit `data/pets.json`: one entry per animal. Set `"status": "adopted"` to hide one.
5. If you change the data files, redeploy so the function picks them up.

## 2. Run it locally

You need Node.js 20 or later and a free Cloudflare account (no credit card needed to start).

```
npx wrangler login
npx wrangler pages dev . --ai AI
```

Open the address it prints (usually http://localhost:8788) in Chrome or Edge, tap the circle,
allow the microphone, and ask something like "Which cat is good with kids?"

Local runs call the real Workers AI service, so they use your free daily allowance.
If wrangler rejects the `--ai` flag, send me the exact message and I'll adjust the setup.

## 3. Deploy for free on Cloudflare Pages

1. Put this folder in a GitHub repository.
2. In Cloudflare, create a Pages project from that repository.
3. Build settings: no framework, **no build command**, output directory `/` (or leave it blank).
4. In the project's settings, find the Functions bindings section and add a **Workers AI**
   binding named exactly `AI`. (Pages needs this set in the dashboard.)
5. Deploy. Your site is public at `https://<project>.pages.dev`. If the assistant says it isn't
   available, the binding is the first thing to check.

## Free limits and protection

- Workers AI is free up to 10,000 "neurons" per day, resetting at 00:00 UTC. Going over needs a paid
  plan, so on the free plan the assistant simply stops answering until the reset. I haven't measured
  how many chats that covers, so watch the Workers AI usage page after some real testing.
- The function only answers requests from your own site, trims the conversation to the last 8
  messages, and caps answers at about 220 tokens.
- Anyone can use the public page, so one busy visitor can use up the day's allowance. For more
  protection, add a Cloudflare rate-limiting rule for `/api/chat` in the dashboard.

## Good to know

- **Voice input** works in Chrome, Edge and Safari. Firefox has no speech recognition, so
  visitors there can type (the text box is always available). The page must be on https or localhost.
- In Chrome, voice input is processed by Google's speech service. The page says so in its fine print.
- **Keep listening** makes the assistant start listening again after each answer. It turns itself
  off if it hears nothing or hits an error.
- Voices differ by device. The page prefers an English voice matching `assistant.language`.
- **Model:** `chat.js` uses `@cf/meta/llama-3.1-8b-instruct`. If Cloudflare retires it, pick another
  text model from the Workers AI catalog and change the `MODEL` line.
- The assistant is an AI and can be wrong. It is told to stick to your data and send people to staff
  for anything else, but check its answers while testing.
- Replace the emoji "photos" in `app.js` (`petCard`) with real image URLs when you have photos.
