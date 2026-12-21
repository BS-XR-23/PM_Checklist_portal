import { PrismaClient } from "@prisma/client";
import { poolSettings } from "@/lib/db-pool";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Always with a connection limit (lib/db-pool.ts), so a copy of the app can't
// take more of Supabase's pooler than its share.
const pool = poolSettings(process.env.DATABASE_URL);

export const prisma = globalForPrisma.prisma ?? new PrismaClient(pool ? { datasourceUrl: pool.url } : undefined);

// In production too: Next.js 16 loads this file once for pages and again for API
// routes, and without this each copy would open its own pool.
globalForPrisma.prisma = prisma;
