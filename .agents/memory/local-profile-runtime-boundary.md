---
name: Local profile runtime boundary
description: Why profile changes close and reload a runtime instead of rebinding live storage.
---

Keep a running JS session bound to one local profile. Profile switches reload
the runtime after stopping producers and flushing saves; do not replace this
with a global mutable current-profile key.

**Why:** The app has many suspended native/file operations, retry queues and
module-level audio/document caches. Rebinding a shared adapter would make late
callbacks silently write into the destination profile. Other browser tabs must
also retain their own ownership until they explicitly switch.

**How to apply:** Preserve the immutable owner and closed-session write rejection.
Registry mutations and a write's membership check must serialize so a surviving
browser tab cannot recreate a deleted namespace. Keep imports unpublished until
their writes are verified. An all-profile reset must also remove retained originals
or they can be remigrated on startup.

Identity-only edits do not change ownership and must not stop playback or reload.
Serialize them with normal settings writes, protect newer identity revisions from
stale snapshots, and notify the live UI, including queued identity deltas.

**Why:** Reloading merely to rename a profile interrupted practice unnecessarily.
Keeping the immutable owner does not require treating a name/photo edit as a handoff.

For a rename regression reported in the installed app, compare the device's build
and the Expo build history with the identity-only fix first. A passing web
preview confirms the current source, not what was packaged for either platform.

Recovery must never silently bind an incomplete migration or start empty. A user
may explicitly choose the original, unnamespaced data as that profile's fixed
backing when quota prevents copying. This is not a read-through fallback for
missing keys in an ordinary namespaced profile.

**Why:** Retaining originals protects recovery but copying them can exhaust browser
storage before migration commits. Explicit in-place access preserves those originals
without the second copy. Only byte-identical retained originals may be cleaned up
after confirmation; changed originals remain recovery material.

In browser persistence tests, read the active profile's backing key after a
successful save. Seeding legacy keys before startup can trigger migration; the
original key may then be missing or still contain the unchanged fixture. Wait
for the save confirmation before trying to dismiss it or reopen the document.

First-run preferences must survive subsequent full-settings writes, not just
their initial save. Exercise the choice through the onboarding transition,
wait for all overlapping saves, then reload the same profile.

**Why:** A direct save can succeed while an independent onboarding save writes
a full snapshot that omits the new preference and restores the default.

Skip empty `multiSet` calls during profile migration and through the scoped
storage adapter. Native AsyncStorage implementations can reject an empty pair
list even though permissive test mocks accept it.

**Why:** A clean first launch can have no legacy values to copy; passing that
empty result to native storage prevents profile initialization and opens recovery.

**How to apply:** Guard batched writes at both raw migration boundaries and the
shared profile-storage adapter, and test empty native storage explicitly.
