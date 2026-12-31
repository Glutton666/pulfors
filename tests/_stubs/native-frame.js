// Fake clocks stand still during a busy wait. tests/precise-timers.test.ts covers the native wait.
module.exports = { NATIVE_FRAME_MS: 0 };
