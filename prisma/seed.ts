import 'dotenv/config';
import {
  roles,
  permissions,
  rolePermissions,
} from '../src/authorization/catalog';
import { applyCatalog } from './authorization-catalog';
export { roles, permissions, rolePermissions };

// SERVICES DATA (will use Currency enum from dynamic import)
// ============================================
const servicesData = [
  {
    code: 'CONSULTATION',
    name: 'Consultation',
    nameAr: 'استشارة',
    category: 'consultation',
    basePrice: 500,
    currency: 'SAR',
    isActive: true,
    sortOrder: 1,
  },
  {
    code: 'LEGAL_OPINION',
    name: 'Legal Opinion',
    nameAr: 'رأي قانوني',
    category: 'opinion',
    basePrice: 2000,
    currency: 'SAR',
    isActive: true,
    sortOrder: 2,
  },
  {
    code: 'SERVICE_REQUEST',
    name: 'Service Request',
    nameAr: 'طلب خدمة',
    category: 'service',
    basePrice: 1500,
    currency: 'SAR',
    isActive: true,
    sortOrder: 3,
  },
  {
    code: 'LITIGATION',
    name: 'Litigation Case',
    nameAr: 'قضية تقاضي',
    category: 'litigation',
    basePrice: 5000,
    currency: 'SAR',
    isActive: true,
    sortOrder: 4,
  },
  {
    code: 'CALL_REQUEST',
    name: 'Call Consultation',
    nameAr: 'استشارة هاتفية',
    category: 'call',
    basePrice: 300,
    currency: 'SAR',
    isActive: true,
    sortOrder: 5,
  },
];

// ============================================
// MAIN SEED FUNCTION
// ============================================
async function main() {
  console.log('🌱 Starting database seed...\n');

  // Dynamic imports to ensure dotenv is loaded first
  const { PrismaClient, Currency } = await import('@prisma/client');
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { Pool } = await import('pg');

  // Initialize database connection
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    // Only add reviewed definitions. Never clear grants or restore disabled rows.
    await prisma.$transaction(
      async (tx) => {
        if (await tx.userRole.count())
          throw new Error(
            'Review assigned accounts before seeding an existing database',
          );
        return applyCatalog(tx);
      },
      {
        isolationLevel: 'Serializable',
        timeout: 30000,
      },
    );
    // Seed Services
    console.log('🔄 Seeding services...');
    for (const serviceData of servicesData) {
      const service = {
        ...serviceData,
        currency: Currency[serviceData.currency as keyof typeof Currency],
      };
      await prisma.service.upsert({
        where: { code: service.code },
        update: service,
        create: service,
      });
    }
    console.log(`✅ ${servicesData.length} services seeded successfully`);

    // Print summary
    console.log('\n🎉 Database seeding completed successfully!');

    const roleCount = await prisma.role.count();
    const permissionCount = await prisma.permission.count();
    const mappingCount = await prisma.rolePermission.count();
    const serviceCount = await prisma.service.count();

    console.log('\n📊 Summary:');
    console.log(`   - Roles: ${roleCount}`);
    console.log(`   - Permissions: ${permissionCount}`);
    console.log(`   - Role-Permission Mappings: ${mappingCount}`);
    console.log(`   - Services: ${serviceCount}`);
  } catch (error) {
    console.error('❌ Seeding failed:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
