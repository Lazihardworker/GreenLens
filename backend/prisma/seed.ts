import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  const badges = [
    { id: 'first-report', name: 'First Report', description: 'Submit your first report', icon: '🌱' },
    { id: 'bronze-reporter', name: 'Bronze Reporter', description: 'Earn 50 points', icon: '🥉' },
    { id: 'silver-reporter', name: 'Silver Reporter', description: 'Earn 100 points', icon: '🥈' },
    { id: 'gold-reporter', name: 'Gold Reporter', description: 'Earn 500 points', icon: '🥇' },
    { id: 'eco-hero', name: 'Eco Hero', description: 'Submit 100 reports', icon: '🦸' },
    { id: 'community-leader', name: 'Community Leader', description: 'Top contributor', icon: '👑' }
  ];

  for (const badge of badges) {
    await prisma.badge.upsert({
      where: { id: badge.id },
      update: badge,
      create: badge
    });
  }

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@greenlens.app';
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  
  if (!existingAdmin) {
    const hashedPassword = await bcrypt.hash(adminPassword, 10);
    await prisma.user.create({
      data: {
        email: adminEmail,
        password: hashedPassword,
        name: 'Admin',
        role: 'admin',
        points: 0
      }
    });
    console.log(`Admin created: ${adminEmail} / ${adminPassword}`);
  } else {
    console.log('Admin user already exists');
  }

  console.log('Seeding completed!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
