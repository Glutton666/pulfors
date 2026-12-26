// A static import on purpose. The package's require() build only defines a
// browser global and exports nothing, so require("@breezystack/lamejs") made
// every MP3 export fail. Load this file lazily: the encoder is large.
export { Mp3Encoder } from "@breezystack/lamejs";
