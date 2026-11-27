---
name: Keyboard shortcut event ownership
description: RN Web target handling and the difference between focused controls and modal keyboard owners.
---

RN Web Pressable can consume Enter at the focused target before window bubbling handlers run. A keyboard editor command that replaces the focused row's Enter action needs narrowly scoped capture handling.

**Why:** After selecting or moving a Bar row, Enter otherwise toggles the row's selection instead of inserting after it, even though a body-targeted unit test passes.

**How to apply:** Capture only the relevant row command, keep text/modal guards, and stop the event after handling. Do not move all app shortcuts into capture: popup, rebind and editor ownership must remain intact. Include a browser test that clicks a row before pressing Enter.

A keyboard-capture marker may belong to an always-mounted slider, not an open dialog.

**Why:** Scanning the entire document for any capture marker disabled common navigation even when focus was outside the BPM slider.

**How to apply:** Check the event target's ancestors for ordinary control ownership. Use a separate explicit active-overlay marker when a popup must suppress navigation regardless of focus.
