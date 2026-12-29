# Target firm LLC web integration index

Backend 5eb9163. 397 HTTP method declarations found by static inspection. Confirm registration, role constants, DTOs, response bodies, query names and service policy in code before use. This index includes internal and unfinished operations. It is not a list of permissions or a production release approval.

## AppController

src/app.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET / | Check guard | Check policy | — | 8 |

## HealthController

src/common/health/health.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /health | Public | Check policy | — | 22 |
| GET /health/live | Public | Check policy | — | 47 |
| GET /health/ready | Public | Check policy | — | 53 |

## MetricsController

src/common/metrics/metrics.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /metrics/health | Public | Check policy | — | 8 |

## RolesController

src/interface/auth/roles.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /roles | 'system admin', 'admin' | 'roles:read' | — | 23 |
| POST /roles/assign | 'system admin' | 'roles:assign' | body AssignRoleDto | 30 |

## AdminRolesController

src/interface/http/admin-roles.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /admin/roles | 'admin', 'system_admin', 'platform_admin' | 'read:users' | — | 125 |
| GET /admin/roles/permissions | 'admin', 'system_admin', 'platform_admin' | 'read:users' | query ListPermissionsQueryDto | 138 |
| GET /admin/roles/:roleName/permissions | 'admin', 'system_admin', 'platform_admin' | 'read:users' | roleName string | 158 |
| GET /admin/roles/:roleName/users | 'admin', 'system_admin', 'platform_admin' | 'read:users' | roleName string, query ListUsersByRoleQueryDto | 170 |
| GET /admin/roles/users/:userId | 'admin', 'system_admin', 'platform_admin' | 'read:users' | userId string | 194 |
| POST /admin/roles/users/:userId/assign | 'admin', 'system_admin', 'platform_admin' | 'update:users' | userId string, dto AssignRoleDto | 210 |
| DELETE /admin/roles/users/:userId/roles/:roleName | 'admin', 'system_admin', 'platform_admin' | 'update:users' | userId string, roleName string | 241 |
| POST /admin/roles/users/:userId/sync | 'admin', 'system_admin', 'platform_admin' | 'update:users' | userId string | 273 |

## BillingController

src/interface/http/billing.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /billing/invoices | 'system admin', 'platform' | 'create:invoices' | dto CreateMembershipInvoiceDto | 225 |
| GET /billing/invoices | 'system admin', 'platform' | 'read:invoices' | query ListMembershipInvoicesQueryDto | 237 |
| GET /billing/invoices/overdue | 'system admin', 'platform' | 'read:invoices' | — | 253 |
| GET /billing/invoices/due-soon | 'system admin', 'platform' | 'read:invoices' | days number | 265 |
| GET /billing/invoices/number/:invoiceNumber | 'user', 'partner', 'platform', 'system admin' | Check policy | invoiceNumber string | 279 |
| GET /billing/invoices/membership/:membershipId | 'user', 'partner', 'platform', 'system admin' | Check policy | membershipId string | 292 |
| GET /billing/invoices/membership/:membershipId/unpaid | 'user', 'partner', 'platform', 'system admin' | Check policy | membershipId string | 305 |
| GET /billing/invoices/:id | 'user', 'partner', 'platform', 'system admin' | Check policy | id string | 324 |
| PATCH /billing/invoices/:id/paid | 'system admin', 'platform' | 'settle:invoices' | id string | 334 |
| PATCH /billing/invoices/:id/overdue | 'system admin', 'platform' | 'update:invoices' | id string | 345 |
| DELETE /billing/invoices/:id | 'system admin' | 'delete:invoices' | id string | 356 |
| POST /billing/transactions/subscription | 'system admin', 'platform' | 'create:transactions' | dto CreateSubscriptionPaymentDto | 371 |
| POST /billing/transactions/wallet-topup | 'user', 'partner', 'platform', 'system admin' | Check policy | dto CreateWalletTopupDto | 386 |
| POST /billing/transactions/service-payment | 'user', 'partner', 'platform', 'system admin' | Check policy | dto CreateServicePaymentDto | 397 |
| GET /billing/transactions | 'system admin', 'platform' | 'read:transactions' | query ListTransactionLogsQueryDto | 411 |
| GET /billing/transactions/pending | 'system admin', 'platform' | 'read:transactions' | — | 429 |
| GET /billing/transactions/failed | 'system admin', 'platform' | 'read:transactions' | — | 446 |
| GET /billing/transactions/reference/:reference | 'system admin', 'platform' | 'read:transactions' | reference string | 462 |
| GET /billing/transactions/user/:userId | 'user', 'partner', 'platform', 'system admin' | Check policy | userId string | 476 |
| GET /billing/transactions/user/:userId/summary | 'user', 'partner', 'platform', 'system admin' | Check policy | userId string | 493 |
| GET /billing/transactions/user/:userId/total-spent | 'user', 'partner', 'platform', 'system admin' | Check policy | userId string | 506 |
| GET /billing/transactions/:id | 'user', 'partner', 'platform', 'system admin' | Check policy | id string | 516 |
| PATCH /billing/transactions/:id/paid | 'system admin', 'platform' | 'settle:transactions' | id string | 526 |
| PATCH /billing/transactions/:id/failed | 'system admin', 'platform' | 'update:transactions' | id string | 540 |
| PATCH /billing/transactions/:id/refunded | 'system admin', 'platform' | 'refund:transactions' | id string | 554 |
| POST /billing/refunds | 'user', 'partner', 'platform', 'system admin' | Check policy | dto RequestRefundDto | 572 |
| GET /billing/refunds | 'system admin', 'platform' | 'read:refunds' | query ListRefundsQueryDto | 583 |
| GET /billing/refunds/pending | 'system admin', 'platform' | 'read:refunds' | — | 599 |
| GET /billing/refunds/approved | 'system admin', 'platform' | 'read:refunds' | — | 609 |
| GET /billing/refunds/statistics | 'system admin', 'platform' | 'read:refunds' | fromDate string, toDate string | 619 |
| GET /billing/refunds/total-refunded | 'system admin', 'platform' | 'read:refunds' | — | 635 |
| GET /billing/refunds/pending-amount | 'system admin', 'platform' | 'read:refunds' | — | 646 |
| GET /billing/refunds/user/:userId | 'user', 'partner', 'platform', 'system admin' | Check policy | userId string | 657 |
| GET /billing/refunds/:id | 'user', 'partner', 'platform', 'system admin' | Check policy | id string | 667 |
| PATCH /billing/refunds/:id/approve | 'system admin', 'platform' | 'approve:refunds' | id string, dto ReviewRefundDto | 677 |
| PATCH /billing/refunds/:id/reject | 'system admin', 'platform' | 'approve:refunds' | id string, dto ReviewRefundDto | 689 |
| PATCH /billing/refunds/:id/process | 'system admin', 'platform' | 'process:refunds' | id string, dto ProcessRefundDto | 701 |
| POST /billing/disputes | 'user', 'partner', 'platform', 'system admin' | Check policy | dto CreateDisputeDto | 717 |
| GET /billing/disputes | 'system admin', 'platform' | 'read:disputes' | query ListDisputesQueryDto | 728 |
| GET /billing/disputes/open | 'system admin', 'platform' | 'read:disputes' | — | 744 |
| GET /billing/disputes/active | 'system admin', 'platform' | 'read:disputes' | — | 754 |
| GET /billing/disputes/escalated | 'system admin', 'platform' | 'read:disputes' | — | 764 |
| GET /billing/disputes/high-priority | 'system admin', 'platform' | 'read:disputes' | — | 776 |
| GET /billing/disputes/requiring-attention | 'system admin', 'platform' | 'read:disputes' | — | 788 |
| GET /billing/disputes/statistics | 'system admin', 'platform' | 'read:disputes' | fromDate string, toDate string | 801 |
| GET /billing/disputes/user/:userId | 'user', 'partner', 'platform', 'system admin' | Check policy | userId string | 817 |
| GET /billing/disputes/:id | 'user', 'partner', 'platform', 'system admin' | Check policy | id string | 827 |
| PATCH /billing/disputes/:id/review | 'system admin', 'platform' | 'update:disputes' | id string | 837 |
| PATCH /billing/disputes/:id/escalate | 'system admin', 'platform' | 'update:disputes' | id string, dto EscalateDisputeDto | 848 |
| PATCH /billing/disputes/:id/resolve | 'system admin', 'platform' | 'update:disputes' | id string, dto ResolveDisputeDto | 860 |
| PATCH /billing/disputes/:id/close | 'system admin', 'platform' | 'update:disputes' | id string | 872 |
| PATCH /billing/disputes/:id/priority | 'system admin', 'platform' | 'update:disputes' | id string, dto UpdateDisputePriorityDto | 883 |
| PATCH /billing/disputes/:id/evidence | 'user', 'partner', 'platform', 'system admin' | Check policy | id string, dto AddDisputeEvidenceDto | 899 |

## CallRequestController

src/interface/http/call-request.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /call-requests | 'subscriber' | 'call:create' | input dto.CreateCallRequestDto | 44 |
| GET /call-requests | 'platform', 'admin', 'system admin' | 'call:read' | input dto.GetCallRequestsQueryDto | 54 |
| DELETE /call-requests/:id | 'subscriber', 'platform', 'admin', 'system admin' | Check policy | id string, input dto.CancelCallDto | 64 |
| POST /call-requests/:id/assign | 'platform', 'admin', 'system admin' | 'call:assign' | id string, input dto.AssignProviderDto | 75 |
| POST /call-requests/:id/schedule | 'provider', 'lawyer', 'platform', 'admin', 'system admin' | 'call:schedule' | id string, input dto.ScheduleCallDto | 93 |
| POST /call-requests/:id/reschedule | 'subscriber', 'provider', 'lawyer', 'platform', 'admin', 'system admin' | Check policy | id string, input dto.RescheduleCallDto | 107 |
| PATCH /call-requests/:id/call-link | 'provider', 'lawyer', 'platform', 'admin', 'system admin' | 'call:schedule' | id string, input dto.UpdateCallLinkDto | 128 |
| POST /call-requests/:id/start | 'provider', 'lawyer' | 'call:conduct' | id string, _input dto.EmptyCallDto | 141 |
| POST /call-requests/:id/end | 'provider', 'lawyer' | 'call:conduct' | id string, input dto.EndCallDto | 153 |
| POST /call-requests/:id/no-show | 'provider', 'lawyer' | 'call:conduct' | id string, _input dto.EmptyCallDto | 165 |
| GET /call-requests/subscriber/:subscriberId | 'subscriber', 'platform', 'admin', 'system admin' | 'call:read' | id string, input dto.PageDto | 177 |
| GET /call-requests/subscriber/:subscriberId/minutes | 'subscriber', 'platform', 'admin', 'system admin' | 'call:read' | id string, input dto.DateRangeDto | 194 |
| GET /call-requests/provider/:providerId | 'provider', 'lawyer', 'platform', 'admin', 'system admin' | 'call:read' | id string, input dto.PageDto | 207 |
| GET /call-requests/provider/:providerId/upcoming | 'provider', 'lawyer', 'platform', 'admin', 'system admin' | 'call:read' | id string, input dto.PageDto | 220 |
| GET /call-requests/provider/:providerId/availability | 'provider', 'lawyer', 'platform', 'admin', 'system admin' | 'call:read' | id string, input dto.AvailabilityDto | 233 |
| GET /call-requests/admin/overdue | 'platform', 'admin', 'system admin' | 'call:read' | input dto.PageDto | 244 |
| GET /call-requests/admin/scheduled | 'platform', 'admin', 'system admin' | 'call:read' | input dto.ScheduledQueryDto | 256 |
| GET /call-requests/:id | 'subscriber', 'provider', 'lawyer', 'platform', 'admin', 'system admin' | 'call:read' | id string | 268 |

## ConsultationRequestController

src/interface/http/consultation.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /consultation-requests | 'subscriber' | 'consultation:create' | dto CreateConsultationRequestDTO | 98 |
| GET /consultation-requests | 'subscriber', 'provider', 'admin' | 'consultation:read' | query ListConsultationRequestsQueryDTO | 131 |
| GET /consultation-requests/my/consultations | 'subscriber' | 'consultation:read' | query ListConsultationRequestsQueryDTO | 161 |
| GET /consultation-requests/assigned/me | 'provider' | 'consultation:read' | query ListConsultationRequestsQueryDTO | 193 |
| GET /consultation-requests/statistics/overview | 'admin', 'analytics' | 'consultation:view-statistics' | query StatisticsQueryDTO | 225 |
| POST /consultation-requests/sla/update | 'admin', 'system' | 'consultation:update-sla' | — | 247 |
| GET /consultation-requests/:id | 'subscriber', 'provider', 'admin' | 'consultation:read' | id string | 271 |
| PUT /consultation-requests/:id/assign | 'admin' | 'consultation:assign' | id string, dto AssignConsultationDTO | 300 |
| PUT /consultation-requests/:id/in-progress | 'provider', 'admin' | 'consultation:update' | id string | 329 |
| PUT /consultation-requests/:id/complete | 'provider', 'admin' | 'consultation:complete' | id string | 349 |
| PUT /consultation-requests/:id/cancel | 'subscriber', 'admin' | 'consultation:cancel' | id string, dto CancelConsultationDTO | 373 |
| POST /consultation-requests/:id/dispute | 'subscriber', 'admin' | 'consultation:dispute' | id string, dto DisputeConsultationDTO | 398 |
| POST /consultation-requests/:id/documents | 'subscriber', 'provider', 'admin' | 'consultation:upload-document' | consultationId string, dto UploadDocumentDTO | 424 |
| POST /consultation-requests/:id/messages | 'subscriber', 'provider', 'admin' | 'consultation:send-message' | consultationId string, dto SendMessageDTO | 446 |
| POST /consultation-requests/:id/rating | 'subscriber' | 'consultation:rate' | consultationId string, dto AddRatingDTO | 467 |

## DocumentController

src/interface/http/document.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /documents/storage/status | 'admin' | Check policy | — | 73 |
| POST /documents/upload | Check guard | Check policy | file Express.Multer.File, requestType string, requestId string, category string, description string | 83 |
| POST /documents/upload/:requestType/:requestId | Check guard | Check policy | requestType string, requestId string, file Express.Multer.File, category string, description string | 135 |
| GET /documents | Check guard | Check policy | uploadedBy string, category string, verificationStatus string, isVerified string, consultationId string, legalOpinionId string, serviceRequestId string, litigationCaseId string, supportTicketId string, searchTerm string, limit string, offset string | 193 |
| GET /documents/pending-verification | 'admin', 'verifier' | Check policy | limit string | 244 |
| GET /documents/request/:requestType/:requestId | Check guard | Check policy | requestType string, requestId string | 266 |
| GET /documents/:id | Check guard | Check policy | id string | 297 |
| GET /documents/:id/signed-url | Check guard | Check policy | id string, expiresIn string | 323 |
| GET /documents/:id/statistics | Check guard | Check policy | id string | 338 |
| PUT /documents/:id/verify | 'admin', 'verifier' | 'documents:verify' | opinionId string, litigationId string, ticketId string, id string, notes string | 347 |
| PUT /documents/:id/reject | 'admin', 'verifier' | 'documents:verify' | id string, reason string | 388 |
| PUT /documents/verify/bulk | 'admin', 'verifier' | 'documents:verify' | documentIds string[], notes string | 416 |
| DELETE /documents/:id | Check guard | 'documents:delete' | opinionId string, litigationId string, ticketId string, id string, hardDelete string | 444 |
| DELETE /documents/request/:requestType/:requestId | Check guard | 'documents:delete' | requestType string, requestId string, hardDelete string | 477 |
| PUT /documents/:id/restore | 'admin' | 'documents:restore' | id string | 495 |

## IdentityChallengeController

src/interface/http/identity-challenge.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /users/me/identities/revoked | 'user' | Check policy | — | 69 |
| POST /users/me/identities/:identityId/relink | 'user' | Check policy | id string | 76 |
| POST /users/me/identity-challenges/:id/confirm-relink | 'user' | Check policy | id string, _body ConfirmRelinkDto | 94 |
| POST /users/me/identities/link | 'user' | Check policy | body LinkIdentityDto | 105 |
| POST /users/me/identity-challenges/:id/verify-provider | 'user' | Check policy | id string | 125 |
| POST /users/me/identity-challenges/:id/confirm | 'user' | Check policy | id string, _body ConfirmIdentityLinkDto | 144 |
| POST /users/me/identities/:identityId/unlink-challenge | 'user' | Check policy | id string, body UnlinkChallengeDto | 155 |
| POST /users/me/identities/:identityId/primary-challenge | 'user' | Check policy | id string | 175 |
| GET /users/me/identity-challenges/:id | 'user' | Check policy | id string | 193 |
| DELETE /users/me/identity-challenges/:id | 'user' | Check policy | id string | 203 |
| GET /auth/identity/return | Public | Check policy | — | 213 |
| GET /auth/identity/callback | Public | Check policy | — | 224 |

## LegalOpinionRequestController

src/interface/http/legal-opinion-request.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /legal-opinion-requests | 'client' | 'opinion:create' | dto CreateOpinionRequestDto | 122 |
| PUT /legal-opinion-requests/:id | 'client' | 'opinion:update' | id string, dto UpdateOpinionRequestDto | 148 |
| POST /legal-opinion-requests/:id/submit | 'client' | 'opinion:update' | id string | 174 |
| GET /legal-opinion-requests/my-requests | 'client' | 'opinion:read' | query ListOpinionRequestsDto | 199 |
| POST /legal-opinion-requests/:id/cancel | 'client', 'admin' | 'opinion:update' | id string, dto CancelOpinionRequestDto | 218 |
| GET /legal-opinion-requests/my-assignments | 'lawyer', 'provider' | 'opinion:read' | query ListOpinionRequestsDto | 245 |
| POST /legal-opinion-requests/:id/start-research | 'lawyer', 'provider' | 'opinion:update' | id string | 264 |
| POST /legal-opinion-requests/:id/start-drafting | 'lawyer', 'provider' | 'opinion:update' | id string | 285 |
| POST /legal-opinion-requests/:id/submit-for-review | 'lawyer', 'provider' | 'opinion:update' | id string | 306 |
| GET /legal-opinion-requests | 'admin' | 'opinion:read' | query ListOpinionRequestsDto | 331 |
| POST /legal-opinion-requests/:id/assign | 'admin' | 'opinion:assign' | id string, dto AssignToLawyerDto | 350 |
| POST /legal-opinion-requests/:id/set-estimated-cost | 'admin' | 'opinion:manage' | id string, dto SetEstimatedCostDto | 372 |
| POST /legal-opinion-requests/:id/mark-as-paid | 'admin' | 'opinion:manage' | id string, dto MarkAsPaidDto | 394 |
| POST /legal-opinion-requests/:id/request-revision | 'admin' | 'opinion:manage' | id string, dto RequestRevisionDto | 416 |
| POST /legal-opinion-requests/:id/complete | 'admin' | 'opinion:manage' | id string | 438 |
| POST /legal-opinion-requests/:id/reject | 'admin' | 'opinion:manage' | id string, dto RejectOpinionRequestDto | 463 |
| DELETE /legal-opinion-requests/:id | 'admin', 'system admin' | 'opinion:delete' | id string | 485 |
| GET /legal-opinion-requests/statistics | 'admin' | 'opinion:read' | filters ListOpinionRequestsDto | 502 |
| GET /legal-opinion-requests/:id | 'client', 'lawyer', 'provider', 'admin' | 'opinion:read' | id string | 525 |

## LitigationCaseController

src/interface/http/litigation-case.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /litigation-cases | 'subscriber' | 'case:create' | input dto.CreateCaseDto | 60 |
| PUT /litigation-cases/:id | 'subscriber' | 'case:update' | id string, input dto.UpdateCaseDto | 71 |
| GET /litigation-cases/my-cases | 'subscriber' | 'case:read' | input dto.CaseQuery | 83 |
| POST /litigation-cases/:id/accept-quote | 'subscriber' | 'case:update' | id string, input dto.AcceptQuoteDto | 94 |
| POST /litigation-cases/:id/cancel | 'subscriber', 'platform', 'admin' | Check policy | id string, input dto.ReasonDto | 107 |
| GET /litigation-cases/my-assignments | 'provider', 'lawyer' | 'case:read' | input dto.CaseQuery | 120 |
| POST /litigation-cases/:id/send-quote | 'provider', 'lawyer' | 'case:update' | id string, input dto.SendQuoteDto | 131 |
| GET /litigation-cases | 'platform', 'admin' | 'case:read' | input dto.CaseQuery | 144 |
| POST /litigation-cases/:id/assign | 'platform', 'admin' | 'case:assign' | id string, input dto.AssignCaseDto | 155 |
| POST /litigation-cases/:id/mark-as-paid | 'platform', 'admin' | 'case:manage' | id string, input dto.PaidDto | 168 |
| POST /litigation-cases/:id/activate | 'platform', 'admin' | 'case:manage' | id string, _input dto.EmptyCaseDto | 181 |
| POST /litigation-cases/:id/close | 'platform', 'admin' | 'case:manage' | id string, input dto.ReasonDto | 194 |
| POST /litigation-cases/:id/refund | 'platform', 'admin' | 'case:manage' | id string, input dto.RefundDto | 207 |
| DELETE /litigation-cases/:id | 'admin', 'system admin' | 'case:delete' | id string | 220 |
| GET /litigation-cases/statistics | 'platform', 'admin' | 'case:read' | input dto.CaseQuery | 232 |
| GET /litigation-cases/:id | 'subscriber', 'provider', 'lawyer', 'platform', 'admin' | 'case:read' | id string | 243 |

## LoginMethodsController

src/interface/http/login-methods.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /account/login-methods | Public | Check policy | — | 79 |
| GET /account/login-methods/config | Public | Check policy | — | 101 |
| GET /account/login-methods/client.js | Public | Check policy | — | 115 |
| GET /account/login-methods/styles.css | Public | Check policy | — | 120 |
| GET /account/login-methods/auth0.js | Public | Check policy | — | 125 |

## MembershipController

src/interface/http/membership.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /memberships | 'user', 'partner', 'platform', 'system admin' | Check policy | dto CreateMembershipDto | 206 |
| GET /memberships/me | 'user', 'partner', 'platform', 'system admin' | Check policy | — | 223 |
| GET /memberships/user/:userId | 'system admin', 'platform' | 'read:memberships' | userId string | 238 |
| DELETE /memberships/:id | 'user', 'system admin' | Check policy | id string | 258 |
| POST /memberships/:id/renew | 'user', 'system admin' | Check policy | id string, dto RenewMembershipDto | 276 |
| PATCH /memberships/:id/auto-renew | 'user', 'system admin' | Check policy | id string, dto ToggleAutoRenewDto | 297 |
| GET /memberships/tiers | Public | Check policy | — | 322 |
| GET /memberships/tiers/:id | Public | Check policy | id number | 335 |
| GET /memberships/:id | 'system admin', 'platform' | 'read:memberships' | id string | 350 |
| POST /memberships/tiers | 'system admin' | 'create:tiers' | dto CreateMembershipTierDto | 367 |
| PUT /memberships/tiers/:id | 'system admin' | 'update:tiers' | id number, dto UpdateMembershipTierDto | 385 |
| DELETE /memberships/tiers/:id | 'system admin' | 'delete:tiers' | id number | 404 |
| POST /memberships/:id/coupons/apply | 'user', 'system admin' | Check policy | id string, dto ApplyCouponDto | 426 |
| GET /memberships/:id/quota/:resource | 'user', 'partner', 'platform', 'system admin' | Check policy | id string, resource QuotaResource | 449 |
| PUT /memberships/:id/quota/:resource/consume | 'platform', 'system admin' | 'update:quotas' | id string, resource QuotaResource, dto ConsumeQuotaDto | 464 |
| POST /memberships/:id/payments | 'user', 'system admin' | Check policy | membershipId string, dto CreatePaymentDto | 488 |
| POST /memberships/payments/:paymentId/complete | 'platform', 'system admin' | 'complete:membership-payments' | paymentId string, dto CompletePaymentDto | 512 |
| POST /memberships/tiers/:tierId/services | 'system admin' | 'create:tier-services' | tierId number, dto AddTierServiceDto | 539 |
| GET /memberships/tiers/:tierId/services | Public | Check policy | tierId number | 559 |
| PUT /memberships/tier-services/:id | 'system admin' | 'update:tier-services' | id string, dto EditTierServiceDto | 589 |
| DELETE /memberships/tier-services/:id | 'system admin' | 'delete:tier-services' | id string | 605 |
| GET /memberships/tiers/:tierId/services/:serviceId/quota | Public | Check policy | tierId number, serviceId string | 621 |
| POST /memberships/:id/service-usage | 'platform', 'system admin' | 'create:service-usage' | membershipId string, dto RecordMembershipUsageDto | 647 |
| GET /memberships/:id/service-usage | 'user', 'system admin' | Check policy | membershipId string, serviceId string, limit string, offset string | 667 |
| GET /memberships/:id/service-usage/summary | 'user', 'system admin' | Check policy | membershipId string | 692 |
| GET /memberships/:id/service-usage/:serviceId/remaining | 'user', 'platform', 'system admin' | Check policy | membershipId string, serviceId string | 709 |
| GET /memberships/:id/service-usage/unbilled | 'platform', 'system admin' | 'read:memberships' | membershipId string | 728 |
| PATCH /memberships/service-usage/:usageId/bill | 'platform', 'system admin' | 'update:service-usage' | usageId string, dto BillMembershipUsageDto | 743 |
| POST /memberships/:id/change-tier | 'user', 'system admin' | Check policy | membershipId string, dto TierChangeRequestDto | 768 |
| POST /memberships/:id/upgrade | 'user', 'system admin' | Check policy | membershipId string, dto TierSelectionDto | 788 |
| POST /memberships/:id/downgrade | 'user', 'system admin' | Check policy | membershipId string, dto TierSelectionDto | 808 |
| GET /memberships/:id/change-history | 'user', 'system admin' | Check policy | membershipId string, limit string, offset string | 828 |
| POST /memberships/:id/pause | 'user', 'system admin' | Check policy | membershipId string, dto PauseMembershipRequestDto | 855 |
| POST /memberships/:id/resume | 'user', 'system admin' | Check policy | membershipId string, dto ResumeMembershipRequestDto | 875 |
| POST /memberships/:id/reactivate | 'user', 'system admin' | Check policy | membershipId string, dto ReactivateMembershipRequestDto | 894 |
| GET /memberships/:id/status | 'user', 'system admin' | Check policy | membershipId string | 914 |
| GET /memberships/admin/list | 'system admin', 'platform' | 'read:memberships' | isActive string, tierId string, limit string, offset string | 935 |
| GET /memberships/admin/statistics | 'system admin', 'platform' | 'read:statistics' | — | 963 |
| GET /memberships/admin/tier-distribution | 'system admin', 'platform' | 'read:statistics' | — | 977 |
| GET /memberships/admin/tier-change-stats | 'system admin', 'platform' | 'read:statistics' | startDate string, endDate string | 991 |
| GET /memberships/admin/expiring | 'system admin', 'platform' | 'read:memberships' | days string, includeAutoRenew string | 1011 |

## NotificationDispatchController

src/interface/http/notification.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /notifications | ...staff | 'notification:send' | dto SendDto | 108 |
| POST /notifications/templated | ...staff | 'notification:send-templated' | dto SendTemplateDto | 114 |

## NotificationTemplateController

src/interface/http/notification.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /notifications/templates | ...staff | 'template:read' | q TemplateQuery | 129 |
| GET /notifications/templates/code/:code | ...staff | 'template:read' | key TemplateCode | 139 |
| GET /notifications/templates/:id | ...staff | 'template:read' | id string | 145 |
| POST /notifications/templates | ...staff | 'template:create' | dto TemplateDto | 154 |
| PUT /notifications/templates/:id | ...staff | 'template:update' | id string, dto TemplateUpdate | 160 |
| PATCH /notifications/templates/:id/activate | ...publisher | 'template:activate' | id string, dto VersionBody | 170 |
| PATCH /notifications/templates/:id/deactivate | ...publisher | 'template:activate' | id string, dto VersionBody | 180 |
| DELETE /notifications/templates/:id | ...publisher | 'template:delete' | id string, q VersionQuery | 190 |
| POST /notifications/templates/:id/render | ...staff | 'template:render' | id string, dto RenderDto | 201 |

## NotificationPreferenceController

src/interface/http/notification.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /notifications/preferences/user/:userId | Check guard | Check policy | id string | 217 |
| GET /notifications/preferences/user/:userId/channel/:channel | Check guard | Check policy | id string, channel Channel | 224 |
| GET /notifications/preferences/user/:userId/check | Check guard | Check policy | id string, q PreferenceQuery | 232 |
| GET /notifications/preferences/user/:userId/channels-for-event | Check guard | Check policy | id string, q EventQuery | 244 |
| POST /notifications/preferences/user/:userId | Check guard | Check policy | id string, dto PreferenceDto | 252 |
| PUT /notifications/preferences/user/:userId | Check guard | Check policy | id string, dto PreferenceBatch | 260 |
| POST /notifications/preferences/user/:userId/channel/:channel/enable-all | Check guard | Check policy | id string, channel Channel | 268 |
| POST /notifications/preferences/user/:userId/channel/:channel/disable-all | Check guard | Check policy | id string, channel Channel | 278 |
| POST /notifications/preferences/user/:userId/initialize | Check guard | Check policy | id string | 288 |
| POST /notifications/preferences/user/:userId/reset | Check guard | Check policy | id string | 295 |
| DELETE /notifications/preferences/user/:userId | Check guard | Check policy | id string | 302 |

## NotificationController

src/interface/http/notification.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /notifications | Check guard | Check policy | q InboxQuery | 315 |
| GET /notifications/user/:userId | Check guard | Check policy | id string, q Page | 323 |
| GET /notifications/user/:userId/unread | Check guard | Check policy | id string, q Page | 331 |
| GET /notifications/user/:userId/unread/count | Check guard | Check policy | id string | 343 |
| GET /notifications/user/:userId/stats | Check guard | Check policy | id string | 350 |
| POST /notifications/user/:userId/read-all | Check guard | Check policy | id string | 357 |
| DELETE /notifications/user/:userId | Check guard | Check policy | id string | 365 |
| GET /notifications/:id | Check guard | Check policy | id string | 372 |
| PATCH /notifications/:id/read | Check guard | Check policy | id string | 379 |
| PATCH /notifications/:id/unread | Check guard | Check policy | id string | 386 |
| DELETE /notifications/:id | Check guard | Check policy | id string | 393 |

## PaymentMethodController

src/interface/http/payment-method.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /payment-methods | 'subscriber', 'partner', 'platform', 'admin' | 'write:payment-methods' | dto AddPaymentMethodDto | 97 |
| PUT /payment-methods/:id | 'subscriber', 'partner', 'platform', 'admin' | 'write:payment-methods' | id string, dto UpdatePaymentMethodDto | 121 |
| POST /payment-methods/:id/set-default | 'subscriber', 'partner', 'platform', 'admin' | 'write:payment-methods' | id string | 141 |
| POST /payment-methods/:id/verify | 'system' | 'verify:payment-methods' | id string, dto VerifyPaymentMethodDto | 162 |
| POST /payment-methods/:id/activate | 'subscriber', 'partner', 'platform', 'admin' | 'write:payment-methods' | id string | 186 |
| POST /payment-methods/:id/deactivate | 'subscriber', 'partner', 'platform', 'admin' | 'write:payment-methods' | id string | 202 |
| POST /payment-methods/:id/reset-failed-attempts | 'system admin' | 'recover:payment-methods' | id string | 218 |
| DELETE /payment-methods/:id | 'subscriber', 'partner', 'platform', 'admin' | 'delete:payment-methods' | id string | 234 |
| POST /payment-methods/:id/restore | 'subscriber', 'partner', 'platform', 'admin' | 'write:payment-methods' | id string | 255 |
| GET /payment-methods/my-methods | 'subscriber', 'partner', 'platform', 'admin' | 'read:payment-methods' | query GetMyPaymentMethodsDto | 271 |
| GET /payment-methods/my-default | 'subscriber', 'partner', 'platform', 'admin' | 'read:payment-methods' | — | 292 |
| GET /payment-methods/:id | 'subscriber', 'partner', 'platform', 'admin' | 'read:payment-methods' | id string | 306 |
| GET /payment-methods | 'platform', 'admin' | 'read:payment-methods' | query ListPaymentMethodsDto | 328 |
| GET /payment-methods/expiring/soon | 'platform', 'admin' | 'read:payment-methods' | query GetExpiringPaymentMethodsDto | 356 |
| GET /payment-methods/statistics/overview | 'platform', 'admin' | 'read:payment-methods' | userId string | 378 |
| DELETE /payment-methods/:id/permanent | 'admin' | 'delete:payment-methods' | id string | 389 |
| POST /payment-methods/:id/mark-as-used | 'system' | 'record:payment-methods' | id string | 413 |
| POST /payment-methods/:id/record-failed-attempt | 'system' | 'record:payment-methods' | id string, reason string | 429 |

## ProviderProfileController

src/interface/http/provider.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /provider-profiles/:id | Public | Check policy | id string | 52 |
| GET /provider-profiles | Public | Check policy | verificationStatus string, isActive string, limit string, offset string | 79 |
| POST /provider-profiles | 'user', 'provider' | 'create:provider-profile' | dto CreateProviderProfileDtos | 128 |
| PUT /provider-profiles/:id | 'provider' | 'update:provider-profile' | id string, updates { description?: string; descriptionAr?: string; businessEmail?: string; businessPhone?: string; website?: string; } | 150 |
| DELETE /provider-profiles/:id | 'provider' | 'delete:provider-profile' | id string, soft string | 177 |
| POST /provider-profiles/:id/approve | 'system_admin', 'platform_admin' | 'approve:provider-profile' | id string | 193 |
| POST /provider-profiles/:id/reject | 'system_admin', 'platform_admin' | 'reject:provider-profile' | id string | 211 |

## ProviderUserController

src/interface/http/provider.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /provider-users/:id | Public | Check policy | id string | 258 |
| GET /provider-users/provider/:providerId | Public | Check policy | providerId string, isActive string, limit string, offset string | 282 |
| POST /provider-users | 'provider_admin' | 'create:provider-user' | dto { providerId: string; userId: string; role: ProviderUserRole; specializations?: string[]; } | 317 |
| PUT /provider-users/:id | 'provider_admin' | 'update:provider-user' | id string, updates { specializations?: string[]; canAcceptRequests?: boolean; } | 347 |
| DELETE /provider-users/:id | 'provider_admin' | 'delete:provider-user' | id string, soft string | 371 |

## ProviderServiceController

src/interface/http/provider.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /provider-services/:id | Public | Check policy | id string | 412 |
| GET /provider-services/provider/:providerId | Public | Check policy | providerId string, serviceType string, isActive string, limit string, offset string | 435 |
| POST /provider-services | 'provider', 'provider_admin' | 'create:provider-service' | dto { providerId: string; serviceType: ServiceType; category?: string; pricing?: any; } | 480 |
| PUT /provider-services/:id | 'provider', 'provider_admin' | 'update:provider-service' | id string, updates { pricing?: any; isActive?: boolean; } | 509 |
| DELETE /provider-services/:id | 'provider', 'provider_admin' | 'delete:provider-service' | id string | 533 |

## ProviderScheduleController

src/interface/http/provider.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /provider-schedules/:id | Public | Check policy | id string | 573 |
| GET /provider-schedules/provider/:providerId | Public | Check policy | providerId string, dayOfWeek string, isAvailable string | 596 |
| POST /provider-schedules | 'provider', 'provider_admin' | 'create:provider-schedule' | dto { providerId: string; dayOfWeek: number; startTime: string; endTime: string; } | 625 |
| PUT /provider-schedules/:id | 'provider', 'provider_admin' | 'update:provider-schedule' | id string, updates { startTime?: string; endTime?: string; isAvailable?: boolean; } | 654 |
| DELETE /provider-schedules/:id | 'provider', 'provider_admin' | 'delete:provider-schedule' | id string | 680 |

## ReportsController

src/interface/http/reports.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /reports | ...reportReaders | 'read:reports' | reportType string, status string, generatedBy string, generatedAfter string, generatedBefore string, limit string, offset string, orderBy string, orderDirection string | 88 |
| GET /reports/:id | ...reportReaders | 'read:reports' | id string | 126 |
| DELETE /reports/:id | 'system admin', 'platform admin' | 'delete:reports' | id string | 139 |
| GET /reports/statistics/summary | ...reportReaders | 'read:reports' | — | 153 |
| POST /reports/generate/financial | 'system admin', 'platform admin', 'finance admin' | 'create:financial-reports', 'read:financial-reports', 'read:reports' | body { name?: string; startDate?: string; endDate?: string; providerId?: string; format?: 'json' &#124; 'csv' &#124; 'pdf' &#124; 'excel'; } | 167 |
| POST /reports/generate/operational | 'system admin', 'platform admin', 'manager' | 'create:reports' | body { name?: string; startDate?: string; endDate?: string; requestType?: string; format?: 'json' &#124; 'csv' &#124; 'pdf' &#124; 'excel'; } | 204 |
| POST /reports/generate/performance | 'system admin', 'platform admin', 'manager' | 'create:reports' | body { name?: string; startDate?: string; endDate?: string; providerId?: string; format?: 'json' &#124; 'csv' &#124; 'pdf' &#124; 'excel'; } | 237 |
| POST /reports/generate/compliance | 'system admin', 'platform admin', 'compliance officer' | 'create:reports' | body { name?: string; startDate?: string; endDate?: string; includeDetails?: boolean; format?: 'json' &#124; 'csv' &#124; 'pdf' &#124; 'excel'; } | 274 |

## AnalyticsController

src/interface/http/reports.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /analytics/metrics | 'system admin', 'platform admin', 'system' | 'create:analytics' | dto RecordMetricDto | 330 |
| POST /analytics/metrics/batch | 'system admin', 'platform admin', 'system' | 'create:analytics' | dto RecordMetricBatchDto | 341 |
| GET /analytics/metrics | 'system admin', 'platform admin', 'manager' | 'read:analytics' | metricName string, metricType string, startDate string, endDate string, limit string, offset string | 356 |
| GET /analytics/metrics/names | 'system admin', 'platform admin', 'manager' | 'read:analytics' | — | 382 |
| GET /analytics/metrics/:metricName/summary | 'system admin', 'platform admin', 'manager' | 'read:analytics' | metricName string | 393 |
| POST /analytics/metrics/aggregate | 'system admin', 'platform admin', 'manager' | 'read:analytics' | dto AggregateMetricDto | 407 |
| POST /analytics/metrics/timeseries | 'system admin', 'platform admin', 'manager' | 'read:analytics' | dto TimeSeriesQueryDto | 417 |
| DELETE /analytics/metrics/cleanup | 'system admin' | 'delete:analytics' | olderThanDays string | 431 |

## DashboardController

src/interface/http/reports.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /dashboard/admin/summary | 'system admin', 'platform admin', 'manager' | 'read:dashboard', 'read:reports', 'read:analytics' | — | 456 |
| GET /dashboard/provider/summary | 'provider', 'provider admin' | 'read:dashboard' | providerId string | 495 |

## RoutingController

src/interface/http/routing.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /admin/routing/rules | ...routingRoles | 'routing:create' | dto CreateRoutingRuleDto | 79 |
| GET /admin/routing/rules | ...routingRoles | 'routing:read' | filters FilterRoutingRulesDto | 96 |
| GET /admin/routing/rules/:id | ...routingRoles | 'routing:read' | id string | 115 |
| PUT /admin/routing/rules/:id | ...routingRoles | 'routing:update' | id string, dto UpdateRoutingRuleDto | 131 |
| DELETE /admin/routing/rules/:id | 'system admin' | 'routing:delete' | id string, dto DeleteRuleQuery | 149 |
| PATCH /admin/routing/rules/:id/activate | 'system admin' | 'routing:activate' | id string, dto RuleVersionDto | 167 |
| PATCH /admin/routing/rules/:id/deactivate | 'system admin' | 'routing:activate' | id string, dto RuleVersionDto | 190 |
| POST /admin/routing/rules/test | ...routingRoles | 'routing:test' | dto TestRoutingRuleDto | 213 |
| POST /admin/routing/auto-assign | ...routingRoles | 'routing:assign' | dto AutoAssignRequestDto | 243 |
| POST /admin/routing/reassign | ...routingRoles | 'routing:reassign' | dto ReassignRequestDto | 257 |
| GET /admin/routing/providers/workload | ...routingRoles | 'routing:workload', ...workloadReads | — | 271 |
| GET /admin/routing/stats | ...routingRoles | 'routing:statistics' | — | 285 |
| GET /admin/routing/reference/request-types | ...routingRoles | 'routing:read' | — | 298 |
| GET /admin/routing/reference/strategies | ...routingRoles | 'routing:read' | — | 314 |

## SLAController

src/interface/http/sla.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /sla/policies | 'system admin' | 'manage:sla' | dto CreatePolicyRequestDto | 126 |
| GET /sla/policies | 'system admin', 'platform' | Check policy | query ListPoliciesQueryDto | 139 |
| GET /sla/policies/:id | 'system admin', 'platform' | Check policy | id string | 160 |
| GET /sla/policies/by-type/:requestType | 'system admin', 'platform', 'provider' | Check policy | requestType string, priority string | 172 |
| PATCH /sla/policies/:id | 'system admin' | 'manage:sla' | id string, dto UpdatePolicyRequestDto | 185 |
| DELETE /sla/policies/:id | 'system admin' | 'manage:sla' | id string | 199 |
| POST /sla/policies/:id/activate | 'system admin' | 'manage:sla' | id string | 210 |
| POST /sla/policies/:id/deactivate | 'system admin' | 'manage:sla' | id string | 223 |
| POST /sla/policies/seed-defaults | 'system admin' | 'manage:sla' | — | 236 |
| GET /sla/calculate | 'system admin', 'platform', 'provider' | Check policy | query CalculateDeadlinesQueryDto | 250 |
| POST /sla/check-status | 'system admin', 'platform', 'provider' | Check policy | dto CheckStatusRequestDto | 273 |
| POST /sla/check-breaches | 'system admin', 'platform', 'provider' | Check policy | dto CheckStatusRequestDto | 296 |
| POST /sla/batch-check | 'system admin', 'platform' | Check policy | items CheckStatusRequestDto[] | 327 |
| POST /sla/run-status-check | 'system admin' | 'manage:sla' | — | 364 |
| GET /sla/daily-report | 'system admin', 'platform' | Check policy | — | 387 |

## SpecializationController

src/interface/http/specialization.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /specializations | Public | Check policy | category string, isActive string, searchTerm string, limit string, offset string | 67 |
| GET /specializations/categories | Public | Check policy | — | 102 |
| GET /specializations/active | Public | Check policy | — | 109 |
| GET /specializations/category/:category | Public | Check policy | category string | 123 |
| GET /specializations/:id | Public | Check policy | id string | 141 |
| POST /specializations | 'admin' | 'specializations:create' | dto CreateSpecializationDTO | 162 |
| PUT /specializations/:id | 'admin' | 'specializations:update' | id string, dto Omit<UpdateSpecializationDTO, 'id'> | 180 |
| DELETE /specializations/:id | 'admin' | 'specializations:delete' | id string | 200 |
| PUT /specializations/:id/activate | 'admin' | 'specializations:update' | id string | 208 |
| PUT /specializations/:id/deactivate | 'admin' | 'specializations:update' | id string | 219 |

## ProviderSpecializationController

src/interface/http/specialization.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| GET /provider-specializations | Public | Check policy | providerId string, specializationId string, isCertified string, minExperienceYears string, limit string, offset string | 250 |
| GET /provider-specializations/provider/:providerId | Public | Check policy | providerId string | 291 |
| GET /provider-specializations/provider/:providerId/expertise | Public | Check policy | providerId string | 309 |
| GET /provider-specializations/provider/:providerId/certified | Public | Check policy | providerId string | 328 |
| GET /provider-specializations/specialization/:specializationId/top-providers | Public | Check policy | specializationId string, limit string | 346 |
| GET /provider-specializations/specialization/:specializationId/count | Public | Check policy | specializationId string | 369 |
| GET /provider-specializations/:id | Public | Check policy | id string | 379 |
| POST /provider-specializations | 'provider', 'admin' | 'provider-specializations:create' | dto CreateProviderSpecializationDTO | 401 |
| PUT /provider-specializations/:id | 'provider', 'admin' | 'provider-specializations:update' | id string, dto Omit<UpdateProviderSpecializationDTO, 'id'> | 417 |
| DELETE /provider-specializations/:id | 'provider', 'admin' | 'provider-specializations:delete' | id string | 436 |
| POST /provider-specializations/:id/certification | 'provider', 'admin' | 'provider-specializations:update' | id string, certification { name: string; issuingAuthority: string; issueDate?: Date; expiryDate?: Date; certificateNumber?: string; } | 444 |
| DELETE /provider-specializations/:id/certification/:certificationName | 'provider', 'admin' | 'provider-specializations:update' | id string, certificationName string | 470 |
| POST /provider-specializations/record-case-result | 'system', 'admin' | 'provider-specializations:record-case' | dto { providerId: string; specializationId: string; wasSuccessful: boolean; } | 493 |

## SupportTicketController

src/interface/http/support-ticket.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /support-tickets | 'user' | 'create:support-tickets' | input dto.CreateSupportTicketDto | 50 |
| GET /support-tickets | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | input dto.ListSupportTicketsQueryDto | 62 |
| GET /support-tickets/open | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | input dto.PageDto | 72 |
| GET /support-tickets/active | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | input dto.PageDto | 82 |
| GET /support-tickets/unassigned | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | input dto.PageDto | 94 |
| GET /support-tickets/high-priority | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | input dto.PageDto | 106 |
| GET /support-tickets/overdue | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | input dto.OverdueDto | 118 |
| GET /support-tickets/requiring-attention | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | input dto.PageDto | 130 |
| GET /support-tickets/statistics | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | input dto.PeriodDto | 145 |
| GET /support-tickets/category/:category | 'platform', 'admin', 'system admin' | 'report:support-tickets', 'read:support-tickets' | category string, input dto.PageDto | 160 |
| GET /support-tickets/number/:ticketNumber | 'user', 'support agent', 'platform', 'admin', 'system admin' | 'read:support-tickets' | ticketNumber string | 177 |
| GET /support-tickets/user/:userId | 'user', 'platform', 'admin', 'system admin' | 'read:support-tickets' | userId string, input dto.PageDto | 192 |
| GET /support-tickets/assigned/:agentId | 'support agent', 'platform', 'admin', 'system admin' | 'read:support-tickets' | agentId string, input dto.PageDto | 209 |
| GET /support-tickets/agent/:agentId/workload | 'support agent', 'platform', 'admin', 'system admin' | 'read:support-tickets' | agentId string | 226 |
| GET /support-tickets/:id | 'user', 'support agent', 'platform', 'admin', 'system admin' | 'read:support-tickets' | id string | 238 |
| PATCH /support-tickets/:id/assign | 'platform', 'admin', 'system admin' | 'assign:support-tickets' | id string, input dto.AssignTicketDto | 250 |
| PATCH /support-tickets/:id/start-progress | 'support agent' | 'update:support-tickets' | id string | 261 |
| PATCH /support-tickets/:id/resolve | 'support agent' | 'update:support-tickets' | id string | 271 |
| PATCH /support-tickets/:id/close | 'platform', 'admin', 'system admin' | 'manage:support-tickets' | id string | 281 |
| PATCH /support-tickets/:id/reopen | 'user', 'platform', 'admin', 'system admin' | Check policy | id string | 291 |
| PATCH /support-tickets/:id/priority | 'platform', 'admin', 'system admin' | 'manage:support-tickets' | id string, input dto.UpdateTicketPriorityDto | 300 |
| PATCH /support-tickets/:id | 'user' | 'update:support-tickets' | id string, input dto.UpdateSupportTicketDto | 313 |
| DELETE /support-tickets/:id | 'system admin' | 'delete:support-tickets' | id string | 326 |

## UserController

src/interface/http/users.controller.ts

| Method and path | Declared roles | Declared permissions | Input types | Source line |
|---|---|---|---|---|
| POST /users/check-email | Public | Check policy | dto CheckEmailDto | 121 |
| POST /users/check-username | Public | Check policy | dto CheckUsernameDto | 135 |
| GET /users/me | 'user', 'partner', 'platform', 'system admin' | Check policy | — | 155 |
| PATCH /users/me | 'user' | Check policy | dto UpdateUserProfileDto | 183 |
| GET /users/me/identities | 'user' | Check policy | — | 205 |
| PATCH /users/me/identities/:identityId/set-primary | 'user' | Check policy | identityId string | 247 |
| DELETE /users/me/identities/:identityId | 'user' | Check policy | identityId string | 266 |
| GET /users | 'system admin' | 'read:users' | query ListUsersQueryDto | 289 |
| GET /users/search | 'system admin', 'platform' | 'read:users' | query SearchUsersQueryDto | 306 |
| GET /users/:id | 'system admin', 'platform' | 'read:users' | id string | 322 |
| GET /users/email/:email | 'system admin' | 'read:users' | email string | 336 |
| GET /users/username/:username | 'system admin' | 'read:users' | username string | 352 |
| PATCH /users/:id | 'system admin' | 'update:users' | id string, dto UpdateUserProfileDto | 368 |
| POST /users/:id/verify-email | 'system admin' | 'update:users' | id string | 388 |
| POST /users/:id/verify-mobile | 'system admin' | 'update:users' | id string | 405 |
| PATCH /users/:id/status | 'system admin' | 'update:users' | id string, dto UpdateProfileStatusDto | 422 |
| DELETE /users/:id | 'system admin' | 'delete:users' | id string | 442 |
| POST /users/:id/restore | 'system admin' | 'update:users' | id string | 455 |
| POST /users/me/send-mobile-otp | 'user' | Check policy | dto SendMobileOtpDto | 474 |
| POST /users/me/verify-mobile-otp | 'user' | Check policy | dto VerifyMobileOtpDto | 498 |
| POST /users/:id/send-mobile-otp | 'system admin' | 'update:users' | id string, dto SendMobileOtpDto | 523 |
| POST /users/:id/verify-mobile-otp | 'system admin' | 'update:users' | id string, dto VerifyMobileOtpDto | 547 |
