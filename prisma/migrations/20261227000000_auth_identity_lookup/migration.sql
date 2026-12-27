BEGIN;

-- The original User migration used text. Prisma sends enum casts when saving
-- an onboarding profile. Do not silently grant access for an unknown status.
DO $$
BEGIN
    IF to_regtype('"ProfileStatus"') IS NULL THEN
        CREATE TYPE "ProfileStatus" AS ENUM ('pending', 'active', 'suspended', 'deactivated');
    END IF;
    IF to_regtype('"Gender"') IS NULL THEN
        CREATE TYPE "Gender" AS ENUM ('male', 'female', 'other', 'prefer_not_to_say');
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'User'
            AND column_name = 'profileStatus' AND data_type = 'text'
    ) THEN
        IF EXISTS (SELECT 1 FROM "User" WHERE "profileStatus" IS NULL) THEN
            RAISE EXCEPTION 'Review accounts with missing profileStatus before migrating';
        END IF;
        ALTER TABLE "User" ALTER COLUMN "profileStatus" DROP DEFAULT;
        ALTER TABLE "User" ALTER COLUMN "profileStatus" TYPE "ProfileStatus"
            USING (CASE WHEN "profileStatus" = 'inactive' THEN 'deactivated'
                        ELSE "profileStatus" END)::"ProfileStatus";
        ALTER TABLE "User" ALTER COLUMN "profileStatus" SET DEFAULT 'pending',
            ALTER COLUMN "profileStatus" SET NOT NULL;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'User'
            AND column_name = 'gender' AND data_type = 'text'
    ) THEN
        ALTER TABLE "User" ALTER COLUMN "gender" TYPE "Gender" USING "gender"::"Gender";
    END IF;
END $$;

-- Some installations already have the Prisma identity model via db push.
-- Only add the schema. Existing accounts use the verified first-login flow.
DO $$
BEGIN
    IF to_regtype('"AuthProvider"') IS NULL THEN
        CREATE TYPE "AuthProvider" AS ENUM (
            'auth0', 'google_oauth2', 'facebook', 'apple', 'microsoft',
            'twitter', 'github', 'linkedin', 'phone', 'email'
        );
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "UserIdentity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "providerUserId" TEXT NOT NULL,
    "email" TEXT,
    "displayName" TEXT,
    "profileData" JSONB,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "UserIdentity_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UserIdentity_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserIdentity_provider_providerUserId_key"
    ON "UserIdentity"("provider", "providerUserId");
CREATE INDEX IF NOT EXISTS "UserIdentity_providerUserId_idx" ON "UserIdentity"("providerUserId");
CREATE INDEX IF NOT EXISTS "UserIdentity_userId_idx" ON "UserIdentity"("userId");
CREATE INDEX IF NOT EXISTS "UserIdentity_email_idx" ON "UserIdentity"("email");

COMMIT;
