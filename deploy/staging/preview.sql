-- Explicit, synthetic public catalog. Never run as part of normal migrations.
BEGIN ISOLATION LEVEL SERIALIZABLE;
DO $preview$
BEGIN
  IF current_database() <> 'target_staging' OR current_user <> 'postgres'
     OR EXISTS (SELECT FROM "User") THEN
    RAISE EXCEPTION 'Requires the empty staging account database';
  END IF;
  IF EXISTS (SELECT FROM "MembershipTier" WHERE id = 7001 AND name = 'Essentials (demo)')
     AND EXISTS (SELECT FROM "MembershipTier" WHERE id = 7002 AND name = 'Business (demo)')
     AND (SELECT count(*) FROM "TierService" WHERE id IN ('stage-essentials', 'stage-business')) = 2
     AND (SELECT count(*) FROM "Specialization" WHERE id IN ('stage-labor', 'stage-commercial')) = 2
  THEN RETURN;
  END IF;
  IF EXISTS (SELECT FROM "MembershipTier") OR EXISTS (SELECT FROM "Service")
     OR EXISTS (SELECT FROM "Specialization") THEN
    RAISE EXCEPTION 'Refusing to mix demo and existing catalog data';
  END IF;
  INSERT INTO "MembershipTier"
    (id, name, "nameAr", description, "descriptionAr", price, "priceMinor", currency, "billingCycle", benefits, "updatedAt")
  VALUES
    (7001, 'Essentials (demo)', 'الأساسية (تجريبية)', 'Two consultations per month.', 'استشارتان شهريًا.', 499.75, 49975, 'EGP', 'monthly', '[]', now()),
    (7002, 'Business (demo)', 'الأعمال (تجريبية)', 'Five consultations per month.', 'خمس استشارات شهريًا.', 1250, 125000, 'EGP', 'monthly', '[]', now());
  INSERT INTO "Service" (id, code, name, "nameAr", category, "updatedAt")
    VALUES ('consultation', 'CONSULTATION', 'Consultation', 'استشارة', 'legal', now());
  INSERT INTO "TierService"
    (id, "tierId", "serviceId", "quotaPerMonth", "quotaPerYear", "rolloverUnused", "discountBps", "updatedAt")
  VALUES
    ('stage-essentials', 7001, 'consultation', 2, 24, false, 0, now()),
    ('stage-business', 7002, 'consultation', 5, 60, true, 0, now());
  INSERT INTO "Specialization" (id, name, "nameAr", description, "descriptionAr", category, "updatedAt")
  VALUES
    ('stage-labor', 'Employment law', 'قانون العمل', 'Employment agreements and workplace disputes.', 'عقود العمل والنزاعات العمالية.', 'labor', now()),
    ('stage-commercial', 'Commercial law', 'القانون التجاري', 'Business contracts and trade disputes.', 'العقود التجارية والمنازعات التجارية.', 'commercial', now());
END
$preview$;
COMMIT;
