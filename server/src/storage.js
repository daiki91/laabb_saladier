import { S3Client, PutObjectCommand, GetObjectCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

// Neon Object Storage (compatible S3). Les variables AWS_* sont écrites par `neon deploy` / `neon env pull`
// et lues automatiquement par le SDK AWS : il suffit d'imposer l'adressage « path-style ».
export const enabled = Boolean(process.env.AWS_ENDPOINT_URL_S3 && process.env.AWS_ACCESS_KEY_ID);
export const bucket = process.env.NEON_BUCKET || 'uploads';

const s3 = enabled ? new S3Client({ forcePathStyle: true }) : null;

export async function check() {
  if (!s3) {
    console.warn('[stockage] Neon Object Storage non configuré : pas de récapitulatif de partie téléchargeable.');
    return false;
  }
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log(`[stockage] Bucket « ${bucket} » prêt.`);
    return true;
  } catch (err) {
    console.error(`[stockage] Bucket « ${bucket} » inaccessible :`, err.name, err.message);
    return false;
  }
}

export async function putJson(key, data) {
  if (!s3) return null;
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: JSON.stringify(data, null, 2),
      ContentType: 'application/json; charset=utf-8',
      ContentDisposition: `attachment; filename="${key.split('/').pop()}"`,
    }),
  );
  return key;
}

export async function getJson(key) {
  if (!s3) return null;
  const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return JSON.parse(await res.Body.transformToString());
}

/** Lien de téléchargement temporaire (le bucket reste privé). */
export function signedUrl(key, expiresIn = 3600) {
  if (!s3) return null;
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn });
}
