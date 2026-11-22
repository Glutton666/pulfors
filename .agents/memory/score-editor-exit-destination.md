---
name: Score editor exit destination
description: The expected destination for the score editor's explicit X close action.
---

This is a historical rule for the archived Score editor, not Staff Notebook. Score data is retained but the public entry is retired. If maintaining the legacy editor in isolation, its X button returns to the Lab menu that opened it.

**Why:** The user confirmed that score mode is entered from the Lab menu and expects its explicit exit action to return there, rather than jumping to the main metronome screen.

**How to apply:** Keep the editor/list close path on the shared menu-item return handler. The chevron remains the separate action for returning from the editor to the score list.