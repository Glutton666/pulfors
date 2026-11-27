---
name: Web language and translation boundary
description: Avoid misdiagnosing Korean UI corruption and use the correct Expo SPA HTML template.
---

When Korean screen text differs from the source, compare the rendered text, selected app locale, document language, and browser translation state before attributing the cause to the browser. The user asks to clarify context-dependent wording rather than guess.

**Why:** The user reported that wording remained wrong after selecting Korean. Earlier responses blamed browser translation without rendered verification; source-only audits missed an English default title.

**How to apply:** Verify language switching and reload in a real browser. Keep the app-supplied Korean/English UI protected from double translation starting with the initial HTML, and synchronize the document locale with the app. Preserve saved user titles/content.

For S·A·N sound types, use “스트롱·악센트·노멀” consistently in Korean.

**Why:** The user explicitly selected these names rather than “강세·악센트·일반” or “강박·악센트·약박”.

**How to apply:** Apply this to sound-type labels and instructions. Do not rename music-theory strong/weak beats or unrelated visual emphasis to sound types.

Expo's default single-page web output uses the public HTML template, not the Router `+html` component used for static/server output.

**Why:** Adding `+html` passed type checking but the development HTTP response remained the default HTML.

**How to apply:** Inspect the actual HTML response when changing early language/translation metadata. Do not change the project's web output mode merely to activate a template.
