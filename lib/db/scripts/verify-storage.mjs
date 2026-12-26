// One-time production storage verification: exercises the S3-compatible
// backend (Neon Object Storage) with the deployment's AWS_* credentials.
// Creates the private bucket if needed, uploads via a presigned PUT URL
// (the same path browsers use), reads the object back, then deletes it.
// Prints only status codes — never credentials or signed URLs.
import { createHash, createHmac } from "node:crypto";

const endpoint = (process.env.AWS_ENDPOINT_URL_S3 || "").replace(/\/+$/, "");
const region = process.env.AWS_REGION || "us-east-1";
const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
const secret = process.env.AWS_SECRET_ACCESS_KEY;
const bucket = "pickmytree";
const key = "private/verify/storage-check.txt";

if (!endpoint || !accessKeyId || !secret) {
  console.log("STORAGE-VERIFY skipped: AWS_* storage env not set");
  process.exit(0);
}

const sha = (d) => createHash("sha256").update(d).digest("hex");
const hmac = (k, d) => createHmac("sha256", k).update(d).digest();
const enc = (v, slash = true) =>
  v.split("").map((c) => (/[A-Za-z0-9\-._~]/.test(c) || (c === "/" && !slash) ? c : `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)).join("");

function dates() {
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}
function signingKey(dateStamp) {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, dateStamp), region), "s3"), "aws4_request");
}
async function signed(method, path, body = "", headers = {}, query = "") {
  const url = new URL(`${endpoint}${path}${query ? `?${query}` : ""}`);
  const { amzDate, dateStamp } = dates();
  const payloadHash = sha(body);
  const all = { ...headers, host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  const names = Object.keys(all).sort();
  const canonical = [method, enc(path, false), query, names.map((n) => `${n}:${all[n]}\n`).join(""), names.join(";"), payloadHash].join("\n");
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const sts = ["AWS4-HMAC-SHA256", amzDate, scope, sha(canonical)].join("\n");
  const signature = createHmac("sha256", signingKey(dateStamp)).update(sts).digest("hex");
  return fetch(url, {
    method,
    headers: { ...headers, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate, Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` },
    body: body || undefined,
  });
}
function presignPut(path) {
  const url = new URL(`${endpoint}${path}`);
  const { amzDate, dateStamp } = dates();
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const params = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": "300",
    "X-Amz-SignedHeaders": "host",
  });
  const query = [...params.entries()].sort().map(([k, v]) => `${enc(k)}=${enc(v)}`).join("&");
  const canonical = ["PUT", enc(path, false), query, `host:${url.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const sts = ["AWS4-HMAC-SHA256", amzDate, scope, sha(canonical)].join("\n");
  const signature = createHmac("sha256", signingKey(dateStamp)).update(sts).digest("hex");
  return `${endpoint}${enc(path, false)}?${query}&X-Amz-Signature=${signature}`;
}

const head = await signed("HEAD", `/${bucket}`);
console.log(`STORAGE-VERIFY head-bucket ${head.status}`);
if (head.status === 404) {
  const body = region === "us-east-1" ? "" : `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${region}</LocationConstraint></CreateBucketConfiguration>`;
  const created = await signed("PUT", `/${bucket}`, body, body ? { "content-type": "application/xml" } : {});
  console.log(`STORAGE-VERIFY create-bucket ${created.status}`);
}
const cors = '<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><CORSRule><AllowedOrigin>*</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule></CORSConfiguration>';
const corsRes = await signed("PUT", `/${bucket}`, cors, { "content-type": "application/xml" }, "cors=");
console.log(`STORAGE-VERIFY put-cors ${corsRes.status}`);

const put = await fetch(presignPut(`/${bucket}/${key}`), {
  method: "PUT",
  headers: { "Content-Type": "text/plain" },
  body: "pickmytree storage check",
});
console.log(`STORAGE-VERIFY presigned-put ${put.status}`);
const get = await signed("GET", `/${bucket}/${key}`);
const text = await get.text();
console.log(`STORAGE-VERIFY get ${get.status} match=${text === "pickmytree storage check"}`);
const del = await signed("DELETE", `/${bucket}/${key}`);
console.log(`STORAGE-VERIFY delete ${del.status}`);
if (!(put.ok && get.ok && text === "pickmytree storage check")) process.exit(1);
console.log("STORAGE-VERIFY ok");
