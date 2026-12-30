-- Synthetic cluster only. Never bundled in the runtime image.
INSERT INTO "User"(id,email,username,"profileStatus","updatedAt") VALUES('local','local@example.invalid','fixture','active',now());
INSERT INTO "UserIdentity"(id,"userId",provider,issuer,"providerUserId","updatedAt")
 VALUES('test-id','local','auth0','https://issuer.invalid/','local',now());
INSERT INTO "LoginTransaction"("stateHash","browserHash",issuer,"clientId","expiresAt")
 VALUES('old','old','fixture','fixture',now()+interval '1 hour');
INSERT INTO "ApplicationSession"(id,"userId","identityId",issuer,subject,"clientId",roles,permissions,
 "identityVersion","securityVersion","authenticatedAt","idleExpiresAt","absoluteExpiresAt")
 VALUES('test','local','test-id','fixture','local','fixture',ARRAY['user'],ARRAY[]::text[],0,0,now(),
 now()+interval '30 minutes',now()+interval '1 hour');
INSERT INTO "SessionCredential"(digest,"sessionId") VALUES('stale','test');
INSERT INTO "Session"(id,"userId","refreshToken","expiresAt") VALUES('stale','local','old',now()+interval '1 hour');
INSERT INTO "UserPhoneNumber"(id,"userId",phone,"otpCode","otpExpiry")
 VALUES('phone','local','+201000000000','unused',now()+interval '10 minutes');
INSERT INTO "IdentityChallenge"(id,"userId",operation,"requestedProvider","proofIdentityId","proofSubject",connection,issuer,
 "initiatingSubject","sessionHash","stateHash","browserHash","expiresAt")
 VALUES('challenge','local','link','google_oauth2','test-id','local','fixture','https://issuer.invalid/',
 'local','old','old','old',now()+interval '10 minutes');
