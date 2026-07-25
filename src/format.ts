import * as fs from "node:fs";
import * as path from "node:path";
import type { RecordedPacket, RecordingMeta } from "./types";

/**
 * Formato binário AREC (AI Race Engineer Capture) v1.
 *
 * Por que binário e não JSONL:
 * - Pacotes F1 UDP já são binários; base64+JSON desperdiça ~33%+ overhead.
 * - Corrida de ~5–8 min gera dezenas de milhares de pacotes — streaming
 *   binário carrega e reproduz sem estourar memória.
 * - Bit-a-bit idêntico ao que o jogo enviou → o f1-udp adapter não distingue.
 *
 * Layout:
 *   Header (variável):
 *     magic        4  "AREC"
 *     version      2  u16le (=1)
 *     headerLen    2  u16le (tamanho total do header)
 *     createdAtMs  8  u64le
 *     durationMs   4  u32le (preenchido no encerramento)
 *     packetCount  4  u32le (preenchido no encerramento)
 *     listenPort   2  u16le
 *     nameLen      2  u16le + name utf8
 *     noteLen      2  u16le + note utf8
 *   Pacotes (repetidos):
 *     timestampMs  4  u32le (relativo ao início)
 *     payloadLen   2  u16le
 *     payload      N  bytes
 */

export const AREC_MAGIC = Buffer.from("AREC");
export const AREC_VERSION = 1;

const HEADER_FIXED = 4 + 2 + 2 + 8 + 4 + 4 + 2; // sem name/note

export function buildHeader(meta: {
  name: string;
  note: string;
  createdAtMs: number;
  durationMs: number;
  packetCount: number;
  listenPort: number;
}): Buffer {
  const nameBuf = Buffer.from(meta.name, "utf8");
  const noteBuf = Buffer.from(meta.note, "utf8");
  if (nameBuf.length > 0xffff || noteBuf.length > 0xffff) {
    throw new Error("name/note excedem 65535 bytes");
  }

  const headerLen = HEADER_FIXED + 2 + nameBuf.length + 2 + noteBuf.length;
  const buf = Buffer.alloc(headerLen);
  let o = 0;

  AREC_MAGIC.copy(buf, o);
  o += 4;
  buf.writeUInt16LE(AREC_VERSION, o);
  o += 2;
  buf.writeUInt16LE(headerLen, o);
  o += 2;
  buf.writeBigUInt64LE(BigInt(meta.createdAtMs), o);
  o += 8;
  buf.writeUInt32LE(meta.durationMs >>> 0, o);
  o += 4;
  buf.writeUInt32LE(meta.packetCount >>> 0, o);
  o += 4;
  buf.writeUInt16LE(meta.listenPort & 0xffff, o);
  o += 2;
  buf.writeUInt16LE(nameBuf.length, o);
  o += 2;
  nameBuf.copy(buf, o);
  o += nameBuf.length;
  buf.writeUInt16LE(noteBuf.length, o);
  o += 2;
  noteBuf.copy(buf, o);

  return buf;
}

export function encodePacket(packet: RecordedPacket): Buffer {
  if (packet.payload.length > 0xffff) {
    throw new Error(`payload UDP grande demais: ${packet.payload.length}`);
  }
  const buf = Buffer.alloc(6 + packet.payload.length);
  buf.writeUInt32LE(packet.timestamp >>> 0, 0);
  buf.writeUInt16LE(packet.payload.length, 4);
  packet.payload.copy(buf, 6);
  return buf;
}

export function parseHeader(buf: Buffer): { meta: RecordingMeta; headerLen: number } {
  if (buf.length < HEADER_FIXED + 4) {
    throw new Error("arquivo .arec truncado (header)");
  }
  if (!buf.subarray(0, 4).equals(AREC_MAGIC)) {
    throw new Error('magic inválido (esperado "AREC")');
  }

  const version = buf.readUInt16LE(4);
  if (version !== AREC_VERSION) {
    throw new Error(`versão AREC não suportada: ${version}`);
  }

  const headerLen = buf.readUInt16LE(6);
  if (buf.length < headerLen) {
    throw new Error("arquivo .arec truncado (headerLen)");
  }

  let o = 8;
  const createdAtMs = Number(buf.readBigUInt64LE(o));
  o += 8;
  const durationMs = buf.readUInt32LE(o);
  o += 4;
  const packetCount = buf.readUInt32LE(o);
  o += 4;
  const listenPort = buf.readUInt16LE(o);
  o += 2;
  const nameLen = buf.readUInt16LE(o);
  o += 2;
  const name = buf.subarray(o, o + nameLen).toString("utf8");
  o += nameLen;
  const noteLen = buf.readUInt16LE(o);
  o += 2;
  const note = buf.subarray(o, o + noteLen).toString("utf8");

  return {
    headerLen,
    meta: { name, note, createdAtMs, durationMs, packetCount, listenPort },
  };
}

/**
 * Writer streaming: grava header provisional e pacotes; no close()
 * reescreve durationMs/packetCount no header.
 */
export class ArecWriter {
  private readonly fd: number;
  private readonly headerLen: number;
  private readonly createdAtMs: number;
  private packetCount = 0;
  private lastTimestamp = 0;
  private closed = false;

  constructor(
    filePath: string,
    private readonly listenPort: number,
    private readonly name: string,
    private readonly note: string,
  ) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });

    this.createdAtMs = Date.now();
    const header = buildHeader({
      name,
      note,
      createdAtMs: this.createdAtMs,
      durationMs: 0,
      packetCount: 0,
      listenPort,
    });
    this.headerLen = header.length;

    this.fd = fs.openSync(filePath, "w");
    fs.writeSync(this.fd, header);
  }

  write(packet: RecordedPacket): void {
    if (this.closed) throw new Error("ArecWriter já fechado");
    const encoded = encodePacket(packet);
    fs.writeSync(this.fd, encoded);
    this.packetCount++;
    this.lastTimestamp = packet.timestamp;
  }

  get count(): number {
    return this.packetCount;
  }

  close(): RecordingMeta {
    if (this.closed) {
      return {
        name: this.name,
        note: this.note,
        createdAtMs: this.createdAtMs,
        durationMs: this.lastTimestamp,
        packetCount: this.packetCount,
        listenPort: this.listenPort,
      };
    }

    const meta: RecordingMeta = {
      name: this.name,
      note: this.note,
      createdAtMs: this.createdAtMs,
      durationMs: this.lastTimestamp,
      packetCount: this.packetCount,
      listenPort: this.listenPort,
    };

    const header = buildHeader(meta);
    fs.writeSync(this.fd, header, 0, header.length, 0);
    fs.closeSync(this.fd);
    this.closed = true;
    return meta;
  }
}

/** Itera pacotes de um .arec sem carregar tudo na memória. */
export async function* iterateArec(
  filePath: string,
): AsyncGenerator<{ meta: RecordingMeta; packet: RecordedPacket }> {
  const fh = await fs.promises.open(filePath, "r");
  try {
    const headPeek = Buffer.alloc(HEADER_FIXED + 4);
    const { bytesRead: peekRead } = await fh.read(headPeek, 0, headPeek.length, 0);
    if (peekRead < HEADER_FIXED) {
      throw new Error("arquivo .arec vazio ou inválido");
    }

    const headerLen = headPeek.readUInt16LE(6);
    const headerBuf = Buffer.alloc(headerLen);
    await fh.read(headerBuf, 0, headerLen, 0);
    const { meta } = parseHeader(headerBuf);

    let offset = headerLen;
    const prefix = Buffer.alloc(6);

    while (true) {
      const { bytesRead } = await fh.read(prefix, 0, 6, offset);
      if (bytesRead === 0) break;
      if (bytesRead < 6) {
        throw new Error("arquivo .arec truncado (prefixo de pacote)");
      }

      const timestamp = prefix.readUInt32LE(0);
      const payloadLen = prefix.readUInt16LE(4);
      offset += 6;

      const payload = Buffer.alloc(payloadLen);
      if (payloadLen > 0) {
        const { bytesRead: bodyRead } = await fh.read(
          payload,
          0,
          payloadLen,
          offset,
        );
        if (bodyRead < payloadLen) {
          throw new Error("arquivo .arec truncado (payload)");
        }
        offset += payloadLen;
      }

      yield { meta, packet: { timestamp, payload } };
    }
  } finally {
    await fh.close();
  }
}

export function readArecMeta(filePath: string): RecordingMeta {
  const fd = fs.openSync(filePath, "r");
  try {
    const peek = Buffer.alloc(8);
    if (fs.readSync(fd, peek, 0, 8, 0) < 8) {
      throw new Error("arquivo .arec inválido");
    }
    const headerLen = peek.readUInt16LE(6);
    const header = Buffer.alloc(headerLen);
    fs.readSync(fd, header, 0, headerLen, 0);
    return parseHeader(header).meta;
  } finally {
    fs.closeSync(fd);
  }
}

/** Compat: carrega .jsonl legado (base64 por linha). */
export async function loadJsonl(
  filePath: string,
): Promise<RecordedPacket[]> {
  const readline = await import("node:readline");
  const packets: RecordedPacket[] = [];
  const stream = fs.createReadStream(filePath);
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const row = JSON.parse(trimmed) as { timestamp: number; data: string };
    packets.push({
      timestamp: row.timestamp,
      payload: Buffer.from(row.data, "base64"),
    });
  }

  return packets;
}

export function isArecFile(filePath: string): boolean {
  return filePath.toLowerCase().endsWith(".arec");
}
