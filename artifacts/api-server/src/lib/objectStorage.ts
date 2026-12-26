import { createHash, createHmac, randomUUID } from 'crypto';
import { PassThrough, Readable } from 'stream';

import {
  canAccessObject,
  getObjectAclPolicy,
  ObjectAclPolicy,
  ObjectPermission,
  setObjectAclPolicy,
} from './objectAcl';

// Object storage backend: S3-compatible storage (Neon Object Storage on
// Vercel, configured through the standard AWS_* environment variables).
// This replaces the previous Replit sidecar / Google Cloud Storage client,
// which only worked inside Replit (http://127.0.0.1:1106) and made every
// photo/evidence upload fail in production with "storage not reachable".
//
// Object paths seen by the rest of the app are unchanged: records store
// `/objects/<suffix>` and the bytes live under PRIVATE_OBJECT_DIR
// (default `/pickmytree/private`) in the configured bucket. Buckets are
// private; browsers upload through short-lived presigned PUT URLs and all
// downloads are streamed through authenticated API routes, exactly as
// before.

interface S3Config {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function s3Config(): S3Config | null {
  const endpoint = process.env.AWS_ENDPOINT_URL_S3?.replace(/\/+$/, '');
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint,
    region: process.env.AWS_REGION || 'us-east-1',
    accessKeyId,
    secretAccessKey,
  };
}

export function storageBackendAvailable(): boolean {
  return s3Config() !== null;
}

function requireConfig(): S3Config {
  const config = s3Config();
  if (!config) {
    throw new Error(
      'Object storage is not configured. Set AWS_ENDPOINT_URL_S3, ' +
        'AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and AWS_REGION.',
    );
  }
  return config;
}

// --- AWS Signature Version 4 (path-style addressing, as Neon requires) ---

function uriEncode(value: string, encodeSlash = true): string {
  return value
    .split('')
    .map((ch) => {
      if (/[A-Za-z0-9\-._~]/.test(ch)) return ch;
      if (ch === '/' && !encodeSlash) return ch;
      return `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;
    })
    .join('');
}

function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function signingKey(config: S3Config, dateStamp: string): Buffer {
  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, config.region);
  const kService = hmac(kRegion, 's3');
  return hmac(kService, 'aws4_request');
}

function amzDates(now = new Date()): { amzDate: string; dateStamp: string } {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

interface SignedRequest {
  url: string;
  headers: Record<string, string>;
}

function signRequest(
  config: S3Config,
  method: string,
  path: string,
  headers: Record<string, string>,
  payload: Buffer | string,
  query = '',
): SignedRequest {
  const url = new URL(`${config.endpoint}${path}${query ? `?${query}` : ''}`);
  const { amzDate, dateStamp } = amzDates();
  const payloadHash = sha256Hex(payload);
  const allHeaders: Record<string, string> = {
    ...headers,
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  const signedHeaderNames = Object.keys(allHeaders)
    .map((name) => name.toLowerCase())
    .sort();
  const canonicalHeaders = signedHeaderNames
    .map((name) => `${name}:${String(allHeaders[name] ?? allHeaders[Object.keys(allHeaders).find((k) => k.toLowerCase() === name)!]).trim()}\n`)
    .join('');
  const canonicalRequest = [
    method,
    uriEncode(path, false),
    query,
    canonicalHeaders,
    signedHeaderNames.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');
  const signature = createHmac('sha256', signingKey(config, dateStamp))
    .update(stringToSign)
    .digest('hex');
  return {
    url: url.toString(),
    headers: {
      ...headers,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization:
        `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
        `SignedHeaders=${signedHeaderNames.join(';')}, Signature=${signature}`,
    },
  };
}

function presignPutUrl(
  config: S3Config,
  bucketName: string,
  objectName: string,
  ttlSec: number,
): string {
  const path = `/${bucketName}/${objectName}`;
  const url = new URL(`${config.endpoint}${path}`);
  const { amzDate, dateStamp } = amzDates();
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const params = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(ttlSec),
    'X-Amz-SignedHeaders': 'host',
  });
  const canonicalQuery = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${uriEncode(k)}=${uriEncode(v)}`)
    .join('&');
  const canonicalRequest = [
    'PUT',
    uriEncode(path, false),
    canonicalQuery,
    `host:${url.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');
  const signature = createHmac('sha256', signingKey(config, dateStamp))
    .update(stringToSign)
    .digest('hex');
  return `${config.endpoint}${uriEncode(path, false)}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

async function s3Fetch(
  method: string,
  bucketName: string,
  objectName: string,
  options: {
    headers?: Record<string, string>;
    body?: Buffer | string;
    query?: string;
  } = {},
): Promise<Response> {
  const config = requireConfig();
  const path = objectName
    ? `/${bucketName}/${objectName}`
    : `/${bucketName}`;
  const signed = signRequest(
    config,
    method,
    path,
    options.headers ?? {},
    options.body ?? '',
    options.query ?? '',
  );
  return fetch(signed.url, {
    method,
    headers: signed.headers,
    body: options.body,
    signal: AbortSignal.timeout(60_000),
  });
}

// Buckets are provisioned lazily: the first storage operation creates the
// (private) bucket and its CORS rules if they do not exist yet, so no
// manual dashboard step is needed beyond the connected storage credentials.
const ensuredBuckets = new Map<string, Promise<void>>();

function ensureBucket(bucketName: string): Promise<void> {
  let pending = ensuredBuckets.get(bucketName);
  if (!pending) {
    pending = (async () => {
      const head = await s3Fetch('HEAD', bucketName, '');
      if (head.status === 404) {
        const config = requireConfig();
        const body =
          config.region === 'us-east-1'
            ? ''
            : `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${config.region}</LocationConstraint></CreateBucketConfiguration>`;
        const created = await s3Fetch('PUT', bucketName, '', {
          headers: body ? { 'content-type': 'application/xml' } : {},
          body,
        });
        if (!created.ok && created.status !== 409) {
          throw new Error(`Object storage bucket could not be created (${created.status}).`);
        }
      } else if (!head.ok) {
        throw new Error(`Object storage bucket is not reachable (${head.status}).`);
      }
      // Browser uploads PUT directly to presigned URLs, so the bucket needs
      // CORS. Best effort: Neon buckets already allow PUT from any origin.
      const cors =
        '<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
        '<CORSRule><AllowedOrigin>*</AllowedOrigin>' +
        '<AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod>' +
        '<AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader>' +
        '<MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule></CORSConfiguration>';
      await s3Fetch('PUT', bucketName, '', {
        headers: { 'content-type': 'application/xml' },
        body: cors,
        query: 'cors=',
      }).catch(() => undefined);
    })();
    pending.catch(() => ensuredBuckets.delete(bucketName));
    ensuredBuckets.set(bucketName, pending);
  }
  return pending;
}

export interface StoredObjectMetadata {
  size?: string;
  contentType?: string;
  cacheControl?: string;
  metadata?: Record<string, string>;
}

export interface SaveOptions {
  resumable?: boolean;
  metadata?: {
    contentType?: string;
    cacheControl?: string;
    metadata?: Record<string, string>;
  };
  preconditionOpts?: { ifGenerationMatch?: number };
}

// Minimal file handle with the same surface the routes used on the old
// Google Cloud Storage File objects.
export class StoredObjectFile {
  constructor(
    readonly bucketName: string,
    readonly name: string,
  ) {}

  async exists(): Promise<[boolean]> {
    await ensureBucket(this.bucketName);
    const response = await s3Fetch('HEAD', this.bucketName, this.name);
    if (response.status === 404) return [false];
    if (!response.ok) throw new Error(`Object storage check failed (${response.status}).`);
    return [true];
  }

  async getMetadata(): Promise<[StoredObjectMetadata]> {
    await ensureBucket(this.bucketName);
    const response = await s3Fetch('HEAD', this.bucketName, this.name);
    if (response.status === 404) throw new ObjectNotFoundError();
    if (!response.ok) throw new Error(`Object storage metadata failed (${response.status}).`);
    const metadata: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      if (key.startsWith('x-amz-meta-')) {
        const name = key.slice('x-amz-meta-'.length);
        metadata[name === 'acl-policy' ? 'custom:aclPolicy' : name] = value;
      }
    });
    return [
      {
        size: response.headers.get('content-length') ?? undefined,
        contentType: response.headers.get('content-type') ?? undefined,
        cacheControl: response.headers.get('cache-control') ?? undefined,
        metadata,
      },
    ];
  }

  async setMetadata(options: {
    metadata?: Record<string, string>;
  }): Promise<void> {
    const [current] = await this.getMetadata();
    const merged: Record<string, string> = {
      ...(current.metadata ?? {}),
      ...(options.metadata ?? {}),
    };
    const headers: Record<string, string> = {
      'x-amz-copy-source': uriEncode(`/${this.bucketName}/${this.name}`, false),
      'x-amz-metadata-directive': 'REPLACE',
    };
    if (current.contentType) headers['content-type'] = current.contentType;
    if (current.cacheControl) headers['cache-control'] = current.cacheControl;
    for (const [key, value] of Object.entries(merged)) {
      headers[`x-amz-meta-${key === 'custom:aclPolicy' ? 'acl-policy' : key}`] = value;
    }
    const response = await s3Fetch('PUT', this.bucketName, this.name, { headers });
    if (!response.ok) throw new Error(`Object storage metadata update failed (${response.status}).`);
  }

  async download(): Promise<[Buffer]> {
    await ensureBucket(this.bucketName);
    const response = await s3Fetch('GET', this.bucketName, this.name);
    if (response.status === 404) throw new ObjectNotFoundError();
    if (!response.ok) throw new Error(`Object storage download failed (${response.status}).`);
    return [Buffer.from(await response.arrayBuffer())];
  }

  async save(data: Buffer | string, options: SaveOptions = {}): Promise<void> {
    await ensureBucket(this.bucketName);
    const headers: Record<string, string> = {};
    if (options.metadata?.contentType) headers['content-type'] = options.metadata.contentType;
    if (options.metadata?.cacheControl) headers['cache-control'] = options.metadata.cacheControl;
    for (const [key, value] of Object.entries(options.metadata?.metadata ?? {})) {
      headers[`x-amz-meta-${key === 'custom:aclPolicy' ? 'acl-policy' : key}`] = value;
    }
    if (options.preconditionOpts?.ifGenerationMatch === 0) {
      headers['if-none-match'] = '*';
    }
    const response = await s3Fetch('PUT', this.bucketName, this.name, {
      headers,
      body: data,
    });
    if (!response.ok) throw new Error(`Object storage upload failed (${response.status}).`);
  }

  async delete(options: { ignoreNotFound?: boolean } = {}): Promise<void> {
    await ensureBucket(this.bucketName);
    const response = await s3Fetch('DELETE', this.bucketName, this.name);
    if (response.status === 404 && options.ignoreNotFound) return;
    if (!response.ok && response.status !== 404) {
      throw new Error(`Object storage delete failed (${response.status}).`);
    }
    if (response.status === 404 && !options.ignoreNotFound) {
      throw new ObjectNotFoundError();
    }
  }

  createReadStream(): Readable {
    const stream = new PassThrough();
    (async () => {
      try {
        await ensureBucket(this.bucketName);
        const response = await s3Fetch('GET', this.bucketName, this.name);
        if (!response.ok || !response.body) {
          throw new Error(`Object storage download failed (${response.status}).`);
        }
        Readable.fromWeb(response.body as never).pipe(stream);
      } catch (error) {
        stream.destroy(error as Error);
      }
    })();
    return stream;
  }
}

export const objectStorageClient = {
  bucket(bucketName: string) {
    return {
      file(objectName: string): StoredObjectFile {
        return new StoredObjectFile(bucketName, objectName);
      },
    };
  },
};

export class ObjectNotFoundError extends Error {
  constructor() {
    super('Object not found');
    this.name = 'ObjectNotFoundError';
    Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
  }
}

const DEFAULT_PRIVATE_OBJECT_DIR = '/pickmytree/private';
const DEFAULT_PUBLIC_OBJECT_SEARCH_PATHS = '/pickmytree/public';

export class ObjectStorageService {
  constructor() {}

  getPublicObjectSearchPaths(): Array<string> {
    const pathsStr =
      process.env.PUBLIC_OBJECT_SEARCH_PATHS ||
      (storageBackendAvailable() ? DEFAULT_PUBLIC_OBJECT_SEARCH_PATHS : '');
    const paths = Array.from(
      new Set(
        pathsStr
          .split(',')
          .map((path) => path.trim())
          .filter((path) => path.length > 0),
      ),
    );
    if (paths.length === 0) {
      throw new Error(
        'Object storage is not configured. Connect S3-compatible storage ' +
          '(AWS_ENDPOINT_URL_S3 / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY).',
      );
    }
    return paths;
  }

  getPrivateObjectDir(): string {
    const dir =
      process.env.PRIVATE_OBJECT_DIR ||
      (storageBackendAvailable() ? DEFAULT_PRIVATE_OBJECT_DIR : '');
    if (!dir) {
      throw new Error(
        'Object storage is not configured. Connect S3-compatible storage ' +
          '(AWS_ENDPOINT_URL_S3 / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY).',
      );
    }
    return dir;
  }

  async searchPublicObject(filePath: string): Promise<StoredObjectFile | null> {
    for (const searchPath of this.getPublicObjectSearchPaths()) {
      const fullPath = `${searchPath}/${filePath}`;
      const { bucketName, objectName } = parseObjectPath(fullPath);
      const file = objectStorageClient.bucket(bucketName).file(objectName);
      const [exists] = await file.exists();
      if (exists) {
        return file;
      }
    }
    return null;
  }

  async downloadObject(
    file: StoredObjectFile,
    cacheTtlSec: number = 3600,
  ): Promise<Response> {
    const [metadata] = await file.getMetadata();
    const aclPolicy = await getObjectAclPolicy(file);
    const isPublic = aclPolicy?.visibility === 'public';

    const nodeStream = file.createReadStream();
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    const headers: Record<string, string> = {
      'Content-Type': metadata.contentType || 'application/octet-stream',
      'Cache-Control': `${isPublic ? 'public' : 'private'}, max-age=${cacheTtlSec}`,
    };
    if (metadata.size) {
      headers['Content-Length'] = String(metadata.size);
    }

    return new Response(webStream, { headers });
  }

  async getObjectEntityUploadURL(): Promise<string> {
    const privateObjectDir = this.getPrivateObjectDir();
    const objectId = randomUUID();
    const fullPath = `${privateObjectDir}/uploads/${objectId}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    await ensureBucket(bucketName);
    return presignPutUrl(requireConfig(), bucketName, objectName, 900);
  }

  async getObjectEntityFile(objectPath: string): Promise<StoredObjectFile> {
    if (!objectPath.startsWith('/objects/')) {
      throw new ObjectNotFoundError();
    }

    const parts = objectPath.slice(1).split('/');
    if (parts.length < 2) {
      throw new ObjectNotFoundError();
    }

    const entityId = parts.slice(1).join('/');
    let entityDir = this.getPrivateObjectDir();
    if (!entityDir.endsWith('/')) {
      entityDir = `${entityDir}/`;
    }
    const objectEntityPath = `${entityDir}${entityId}`;
    const { bucketName, objectName } = parseObjectPath(objectEntityPath);
    const objectFile = objectStorageClient.bucket(bucketName).file(objectName);
    const [exists] = await objectFile.exists();
    if (!exists) {
      throw new ObjectNotFoundError();
    }
    return objectFile;
  }

  normalizeObjectEntityPath(rawPath: string): string {
    // Presigned upload URLs (S3-compatible or legacy Google) both contain
    // the entity suffix; records only ever store `/objects/<suffix>`.
    try {
      const url = new URL(rawPath);
      const match = url.pathname.match(/\/(uploads\/[a-f0-9-]+)$/);
      if (match) return `/objects/${match[1]}`;
      let objectEntityDir = this.getPrivateObjectDir();
      if (!objectEntityDir.endsWith('/')) objectEntityDir = `${objectEntityDir}/`;
      if (url.pathname.startsWith(objectEntityDir)) {
        return `/objects/${url.pathname.slice(objectEntityDir.length)}`;
      }
      return url.pathname;
    } catch {
      return rawPath;
    }
  }

  async trySetObjectEntityAclPolicy(
    rawPath: string,
    aclPolicy: ObjectAclPolicy,
  ): Promise<string> {
    const normalizedPath = this.normalizeObjectEntityPath(rawPath);
    if (!normalizedPath.startsWith('/')) {
      return normalizedPath;
    }

    const objectFile = await this.getObjectEntityFile(normalizedPath);
    await setObjectAclPolicy(objectFile, aclPolicy);
    return normalizedPath;
  }

  async canAccessObjectEntity({
    userId,
    objectFile,
    requestedPermission,
  }: {
    userId?: string;
    objectFile: StoredObjectFile;
    requestedPermission?: ObjectPermission;
  }): Promise<boolean> {
    return canAccessObject({
      userId,
      objectFile,
      requestedPermission: requestedPermission ?? ObjectPermission.READ,
    });
  }
}

function parseObjectPath(path: string): {
  bucketName: string;
  objectName: string;
} {
  if (!path.startsWith('/')) {
    path = `/${path}`;
  }
  const pathParts = path.split('/');
  if (pathParts.length < 3) {
    throw new Error('Invalid path: must contain at least a bucket name');
  }

  const bucketName = pathParts[1];
  const objectName = pathParts.slice(2).join('/');

  return {
    bucketName,
    objectName,
  };
}
