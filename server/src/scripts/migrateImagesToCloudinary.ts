import 'dotenv/config';
import { prisma } from '../lib/prisma.js';
import { isCloudinaryConfigured, isDataImageUrl, uploadImageToCloudinary } from '../services/cloudinaryService.js';

async function main() {
  if (!isCloudinaryConfigured()) {
    console.error(
      'ERROR: Cloudinary credentials missing in server/.env.\n' +
        'Required: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET\n' +
        '(or CLOUDINARY_CLOUD_NAME + CLOUDINARY_UPLOAD_PRESET)'
    );
    process.exit(1);
  }

  const users = await prisma.user.findMany({
    where: { avatarUrl: { startsWith: 'data:image/' } },
    select: { id: true, fullName: true, avatarUrl: true },
  });

  const proofs = await prisma.bookingProof.findMany({
    where: { imageUrl: { startsWith: 'data:image/' } },
    select: { id: true, bookingId: true, stage: true, imageUrl: true },
  });

  console.log(`Found ${users.length} base64 user avatars and ${proofs.length} base64 booking proofs to migrate.`);

  let migratedUsers = 0;
  let failedUsers = 0;
  for (const user of users) {
    if (!user.avatarUrl || !isDataImageUrl(user.avatarUrl)) continue;
    try {
      const result = await uploadImageToCloudinary(user.avatarUrl, 'avatars', `user_${user.id}`);
      if (result.uploadedToCloudinary) {
        await prisma.user.update({
          where: { id: user.id },
          data: { avatarUrl: result.url },
        });
        migratedUsers += 1;
        console.log(`[Avatar OK] ${user.id} -> ${result.url}`);
      }
    } catch (err) {
      failedUsers += 1;
      console.error(`[Avatar FAIL] ${user.id}:`, err instanceof Error ? err.message : err);
    }
  }

  let migratedProofs = 0;
  let failedProofs = 0;
  for (const proof of proofs) {
    if (!isDataImageUrl(proof.imageUrl)) continue;
    try {
      const result = await uploadImageToCloudinary(
        proof.imageUrl,
        `booking-proofs/${proof.stage.toLowerCase()}`,
        `proof_${proof.id}`
      );
      if (result.uploadedToCloudinary) {
        await prisma.bookingProof.update({
          where: { id: proof.id },
          data: { imageUrl: result.url },
        });
        migratedProofs += 1;
        console.log(`[Proof OK] ${proof.id} -> ${result.url}`);
      }
    } catch (err) {
      failedProofs += 1;
      console.error(`[Proof FAIL] ${proof.id}:`, err instanceof Error ? err.message : err);
    }
  }

  console.log('\nMigration summary:');
  console.log(`- Avatars migrated: ${migratedUsers} (failed: ${failedUsers})`);
  console.log(`- Booking proofs migrated: ${migratedProofs} (failed: ${failedProofs})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
