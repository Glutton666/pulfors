---
name: Draft continuation boundaries
description: Why discarding a draft and continuing in the same mounted form need separate persistence lifetimes.
---

Discarding terminates the current draft's persistence lifetime. If a form stays open for another edit, explicitly start a new persistence lifetime before accepting the replacement work. Final save and close should not automatically resume it.

**Why:** Late autosaves must not resurrect discarded work, but a mounted editor must not silently stop saving subsequent input after the user discards or cancels one attempt.

**How to apply:** For forms that remain mounted after discard, cancellation, or application, verify new input → close → reopen, not just the immediate reset appearance. Include owned audio and the restored wizard position in that regression.
