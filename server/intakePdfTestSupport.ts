import { deflateSync } from "node:zlib";

/** A small transparent PNG with a diagonal stroke, standing in for a drawn signature. */
export function testSignaturePng(width = 120, height = 40) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) { const i = y * (width * 4 + 1) + 1 + x * 4; raw[i + 3] = Math.abs((x * height) / width - y) < 2 ? 255 : 0; }
  const crc = (buffer: Buffer) => { let c = ~0; for (let index = 0; index < buffer.length; index += 1) { c ^= buffer[index]; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (~c) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([length, body, sum]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

