---
name: Android background JS timers and notification actions
description: Why notification buttons silently fail while the app is backgrounded
---
- React Native pauses JS timers when the Android activity is paused, even with a foreground service. Anything a notification action triggers must not wait on a timer, or must run while a headless JS task is active.
- expo-notifications reads the Android channel from the schedule trigger, not from content; a null trigger falls back to a pop-up channel.
- Android never lowers an existing channel's importance; use a new channel id.
**Why:** users saw dead Play/BPM buttons and a new pop-up on every stop; Jest and web cannot reproduce it.
**How to apply:** verify notification controls on a real Android build.
