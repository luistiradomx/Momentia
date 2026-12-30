import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export type PhotoInspection = {
  sizeBytes: number;
  contentType: string;
  signatureContentType: string | null;
};

export interface PhotoStorage {
  createUploadUrl(objectKey: string, contentType: string, sizeBytes: number, expiresInSeconds: number): Promise<string>;
  putObject(objectKey: string, contentType: string, body: Uint8Array): Promise<void>;
  createReadUrl(objectKey: string, expiresInSeconds: number): Promise<string>;
  createDownloadUrl(objectKey: string, filename: string, expiresInSeconds: number): Promise<string>;
  getObjectStream(objectKey: string): Promise<AsyncIterable<Uint8Array>>;
  inspectObject(objectKey: string): Promise<PhotoInspection>;
  deleteObject(objectKey: string): Promise<void>;
}

function detectImageType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  ) return "image/webp";
  return null;
}

function attachmentDisposition(filename: string): string {
  const clean = filename.normalize("NFKC").replace(/[\u0000-\u001f\u007f/\\"]/g, "_").trim() || "foto";
  const ascii = clean.replace(/[^\x20-\x7e]/g, "_");
  const encoded = encodeURIComponent(clean).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export class R2PhotoStorage implements PhotoStorage {
  private readonly client: S3Client;

  constructor(
    private readonly bucket: string,
    endpoint: string,
    region: string,
    accessKeyId: string,
    secretAccessKey: string,
  ) {
    this.client = new S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  createUploadUrl(objectKey: string, contentType: string, sizeBytes: number, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        ContentType: contentType,
        ContentLength: sizeBytes,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async putObject(objectKey: string, contentType: string, body: Uint8Array): Promise<void> {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
      Body: body,
      ContentType: contentType,
      ContentLength: body.byteLength,
    }));
  }

  createReadUrl(objectKey: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }),
      { expiresIn: expiresInSeconds },
    );
  }

  createDownloadUrl(objectKey: string, filename: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        ResponseContentDisposition: attachmentDisposition(filename),
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async getObjectStream(objectKey: string): Promise<AsyncIterable<Uint8Array>> {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }));
    if (!result.Body || typeof (result.Body as unknown as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] !== "function") {
      throw new Error("R2_OBJECT_STREAM_UNAVAILABLE");
    }
    return result.Body as unknown as AsyncIterable<Uint8Array>;
  }

  async inspectObject(objectKey: string): Promise<PhotoInspection> {
    const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: objectKey }));
    const contentType = head.ContentType ?? "";
    const sizeBytes = head.ContentLength ?? -1;
    const body = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: objectKey, Range: "bytes=0-11" }));
    const signatureContentType = body.Body
      ? detectImageType(await body.Body.transformToByteArray())
      : null;
    return { sizeBytes, contentType, signatureContentType };
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey }));
  }
}
