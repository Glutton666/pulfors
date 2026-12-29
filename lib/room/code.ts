/** Ports a room may open on. The code says which one was free. */
export const ROOM_PORTS = [47653, 47654, 47655, 47656];
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 8;
const NAME_BYTES = 63;

export interface RoomAddress { address: string; portIndex: number }

const check = (bytes: number[]) => bytes.reduce((sum, byte) => (sum * 31 + byte + 7) % 61, 5);

function isLocal([a, b]: number[]) {
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** The code is the host's local address itself, so no server has to look it up. */
export function encodeRoomCode({ address, portIndex }: RoomAddress): string {
  const parts = address.split(".").map(Number);
  const bytes = [...parts, (portIndex << 6) | check([...parts, portIndex])];
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >> bits) & 31];
    }
    value &= (1 << bits) - 1;
  }
  return out;
}

export const showRoomCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

export function decodeRoomCode(input: string): RoomAddress | null {
  const text = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (text.length !== CODE_LENGTH) return null;
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const letter of text) {
    const digit = ALPHABET.indexOf(letter);
    if (digit < 0) return null;
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 255);
      value &= (1 << bits) - 1;
    }
  }
  const parts = bytes.slice(0, 4);
  const portIndex = bytes[4] >> 6;
  if ((bytes[4] & 63) !== check([...parts, portIndex]) || !isLocal(parts)) return null;
  return { address: parts.join("."), portIndex };
}

/** What nearby phones see: the code itself plus the room's name. */
export function roomServiceName(code: string, roomName: string): string {
  let name = `${code} ${roomName}`.trim();
  while (new TextEncoder().encode(name).length > NAME_BYTES) name = [...name].slice(0, -1).join("");
  return name;
}

export function readRoomServiceName(name: string): { code: string; roomName: string } | null {
  const code = name.slice(0, CODE_LENGTH);
  return decodeRoomCode(code) ? { code, roomName: name.slice(CODE_LENGTH).trim() } : null;
}
