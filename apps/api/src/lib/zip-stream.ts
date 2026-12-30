import { createReadStream } from "node:fs";
import { mkdtemp, open, rm, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Response } from "express";

export type ZipEntry = { name: string; source: AsyncIterable<Uint8Array> };

function u16(value: number): Buffer {
  const result = Buffer.alloc(2);
  result.writeUInt16LE(value, 0);
  return result;
}

function u32(value: number): Buffer {
  const result = Buffer.alloc(4);
  result.writeUInt32LE(value >>> 0, 0);
  return result;
}

function u64(value: bigint): Buffer {
  const result = Buffer.alloc(8);
  result.writeBigUInt64LE(value, 0);
  return result;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function updateCrc(crc: number, chunk: Uint8Array): number {
  let current = crc;
  for (const byte of chunk) current = CRC_TABLE[(current ^ byte) & 0xff]! ^ (current >>> 8);
  return current >>> 0;
}

async function write(response: Response, state: { offset: bigint }, chunk: Buffer): Promise<void> {
  if (!response.write(chunk)) {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        response.off("drain", onDrain);
        response.off("close", onClose);
        response.off("error", onError);
      };
      const onDrain = () => { cleanup(); resolve(); };
      const onClose = () => { cleanup(); reject(new Error("ZIP_CLIENT_DISCONNECTED")); };
      const onError = (error: Error) => { cleanup(); reject(error); };
      response.once("drain", onDrain);
      response.once("close", onClose);
      response.once("error", onError);
      if (response.destroyed) onClose();
    });
  }
  state.offset += BigInt(chunk.length);
}

async function writeFileFully(file: FileHandle, chunk: Buffer): Promise<void> {
  let offset = 0;
  while (offset < chunk.length) {
    const { bytesWritten } = await file.write(chunk, offset, chunk.length - offset);
    if (bytesWritten === 0) throw new Error("ZIP_DIRECTORY_WRITE_FAILED");
    offset += bytesWritten;
  }
}

export async function streamZip64(response: Response, entries: AsyncIterable<ZipEntry>): Promise<void> {
  const state = { offset: 0n };
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "momentia-zip-"));
  const directoryPath = join(temporaryDirectory, "central-directory");
  let directoryFile: FileHandle | null = await open(directoryPath, "wx", 0o600);
  let directorySize = 0n;
  let entryCount = 0n;

  try {
    for await (const entry of entries) {
      const name = Buffer.from(entry.name, "utf8");
      if (name.length > 65_535) throw new Error("ZIP_ENTRY_NAME_TOO_LONG");
      const localOffset = state.offset;
      const localHeader = Buffer.concat([
        u32(0x04034b50), u16(45), u16(0x0808), u16(0), u16(0), u16(0x21),
        u32(0), u32(0xffffffff), u32(0xffffffff), u16(name.length), u16(20),
        u16(1), u16(16), u64(0n), u64(0n), name,
      ]);
      await write(response, state, localHeader);

      let crc = 0xffffffff;
      let size = 0n;
      for await (const part of entry.source) {
        const chunk = Buffer.from(part);
        crc = updateCrc(crc, chunk);
        size += BigInt(chunk.length);
        await write(response, state, chunk);
      }
      const finalCrc = (crc ^ 0xffffffff) >>> 0;
      await write(response, state, Buffer.concat([u32(0x08074b50), u32(finalCrc), u64(size), u64(size)]));

      const record = Buffer.concat([
        u32(0x02014b50), u16(45), u16(45), u16(0x0808), u16(0), u16(0), u16(0x21),
        u32(finalCrc), u32(0xffffffff), u32(0xffffffff), u16(name.length), u16(28), u16(0),
        u16(0), u16(0), u32(0), u32(0xffffffff), name, u16(1), u16(24),
        u64(size), u64(size), u64(localOffset),
      ]);
      await writeFileFully(directoryFile, record);
      directorySize += BigInt(record.length);
      entryCount += 1n;
    }

    await directoryFile.close();
    directoryFile = null;
    const directoryOffset = state.offset;
    for await (const part of createReadStream(directoryPath)) {
      await write(response, state, Buffer.from(part));
    }

    const zip64EndOffset = state.offset;
    await write(response, state, Buffer.concat([
      u32(0x06064b50), u64(44n), u16(45), u16(45), u32(0), u32(0),
      u64(entryCount), u64(entryCount), u64(directorySize), u64(directoryOffset),
    ]));
    await write(response, state, Buffer.concat([
      u32(0x07064b50), u32(0), u64(zip64EndOffset), u32(1),
    ]));
    await write(response, state, Buffer.concat([
      u32(0x06054b50), u16(0), u16(0), u16(0xffff), u16(0xffff),
      u32(0xffffffff), u32(0xffffffff), u16(0),
    ]));
    response.end();
  } finally {
    if (directoryFile) await directoryFile.close().catch(() => undefined);
    await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}
