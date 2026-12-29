import { requireOptionalNativeModule } from "expo-modules-core";
import type { RoomLinkNative } from "@/lib/room/link";

export default requireOptionalNativeModule<RoomLinkNative>("RoomLink");
