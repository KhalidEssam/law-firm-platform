# HTTP handler inventory

Snapshot of local controllers in the compiled AppModule at `d0645f8`. See [the audit](NESTJS_FEATURE_AUDIT.md) for behavior and release priorities.

The table shows declared guard metadata. Public bypasses JWT, roles and permissions even when a role is listed. JWT only means neither role nor permission metadata was found. Policies accept any listed role and require all listed permissions. This inventory does not prove ownership enforcement, route reachability or successful execution. Third-party controllers are excluded.

Input names are runtime parameter types for body and query inputs. A whole body typed as `Object` has no DTO class for the global pipe. Individual fields can still have pipes. See each source link for the handler and its decorators.

| Feature | Handlers | Public | JWT only | JWT + policy | Whole body as Object |
|---|---:|---:|---:|---:|---:|
| [App](#app) | 1 | 0 | 1 | 0 | 0 |
| [Health](#health) | 3 | 3 | 0 | 0 | 0 |
| [Metrics](#metrics) | 1 | 1 | 0 | 0 | 0 |
| [Roles](#roles) | 2 | 0 | 0 | 2 | 0 |
| [User](#user) | 23 | 3 | 0 | 20 | 1 |
| [Membership](#membership) | 41 | 11 | 0 | 30 | 10 |
| [Notification](#notification) | 33 | 1 | 32 | 0 | 0 |
| [Provider](#provider) | 22 | 8 | 0 | 14 | 7 |
| [ConsultationRequest](#consultationrequest) | 15 | 0 | 0 | 15 | 0 |
| [SLA](#sla) | 15 | 0 | 0 | 15 | 0 |
| [LegalOpinionRequest](#legalopinionrequest) | 19 | 0 | 0 | 19 | 0 |
| [LitigationCase](#litigationcase) | 16 | 0 | 0 | 16 | 7 |
| [PaymentMethod](#paymentmethod) | 18 | 0 | 0 | 18 | 0 |
| [Billing](#billing) | 53 | 1 | 0 | 52 | 0 |
| [AdminRoles](#adminroles) | 8 | 0 | 0 | 8 | 0 |
| [SupportTicket](#supportticket) | 23 | 0 | 0 | 23 | 0 |
| [CallRequest](#callrequest) | 18 | 0 | 0 | 18 | 0 |
| [Routing](#routing) | 14 | 0 | 14 | 0 | 5 |
| [Reports](#reports) | 18 | 0 | 0 | 18 | 8 |
| [Specialization](#specialization) | 23 | 12 | 0 | 11 | 6 |
| [Document](#document) | 15 | 0 | 7 | 8 | 0 |
| **Total** | 381 | 40 | 54 | 287 | 44 |

## App

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /` | JWT only |  |  |  | [getHello](../src/app.controller.ts#L8) |

## Health

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /health` | Public |  |  |  | [check](../src/common/health/health.controller.ts#L22) |
| `GET /health/live` | Public |  |  |  | [liveness](../src/common/health/health.controller.ts#L47) |
| `GET /health/ready` | Public |  |  |  | [readiness](../src/common/health/health.controller.ts#L53) |

## Metrics

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /metrics/health` | Public |  |  |  | [metricsHealth](../src/common/metrics/metrics.controller.ts#L8) |

## Roles

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /roles` | JWT + policy | system admin, admin | roles:read |  | [listRoles](../src/interface/auth/roles.controller.ts#L23) |
| `POST /roles/assign` | JWT + policy | system admin | roles:assign | Body AssignRoleDto | [assignRole](../src/interface/auth/roles.controller.ts#L30) |

## User

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /users` | Public |  |  | Body CreateUserDto | [create](../src/interface/http/users.controller.ts#L106) |
| `POST /users/check-email` | Public |  |  | Body CheckEmailDto | [checkEmail](../src/interface/http/users.controller.ts#L120) |
| `POST /users/check-username` | Public |  |  | Body CheckUsernameDto | [checkUsername](../src/interface/http/users.controller.ts#L134) |
| `GET /users/me` | JWT + policy | user, partner, platform, system admin |  |  | [getMyProfile](../src/interface/http/users.controller.ts#L154) |
| `PATCH /users/me` | JWT + policy | user |  | Body Object | [updateMyProfile](../src/interface/http/users.controller.ts#L178) |
| `GET /users/me/identities` | JWT + policy | user |  |  | [getMyIdentities](../src/interface/http/users.controller.ts#L254) |
| `PATCH /users/me/identities/:identityId/set-primary` | JWT + policy | user |  |  | [setMyPrimaryIdentity](../src/interface/http/users.controller.ts#L299) |
| `DELETE /users/me/identities/:identityId` | JWT + policy | user |  |  | [unlinkMyIdentity](../src/interface/http/users.controller.ts#L333) |
| `GET /users` | JWT + policy | system admin | read:users | Query ListUsersQueryDto | [list](../src/interface/http/users.controller.ts#L371) |
| `GET /users/search` | JWT + policy | system admin, platform | read:users | Query SearchUsersQueryDto | [search](../src/interface/http/users.controller.ts#L388) |
| `GET /users/:id` | JWT + policy | system admin, platform | read:users |  | [getById](../src/interface/http/users.controller.ts#L404) |
| `GET /users/email/:email` | JWT + policy | system admin | read:users |  | [getByEmail](../src/interface/http/users.controller.ts#L418) |
| `GET /users/username/:username` | JWT + policy | system admin | read:users |  | [getByUsername](../src/interface/http/users.controller.ts#L434) |
| `PATCH /users/:id` | JWT + policy | system admin | update:users | Body UpdateUserProfileDto | [updateById](../src/interface/http/users.controller.ts#L450) |
| `POST /users/:id/verify-email` | JWT + policy | system admin | update:users |  | [verifyUserEmail](../src/interface/http/users.controller.ts#L470) |
| `POST /users/:id/verify-mobile` | JWT + policy | system admin | update:users |  | [verifyUserMobile](../src/interface/http/users.controller.ts#L487) |
| `PATCH /users/:id/status` | JWT + policy | system admin | update:users | Body UpdateProfileStatusDto | [updateStatus](../src/interface/http/users.controller.ts#L504) |
| `DELETE /users/:id` | JWT + policy | system admin | delete:users |  | [softDelete](../src/interface/http/users.controller.ts#L524) |
| `POST /users/:id/restore` | JWT + policy | system admin | update:users |  | [restore](../src/interface/http/users.controller.ts#L537) |
| `POST /users/me/send-mobile-otp` | JWT + policy | user |  | Body SendMobileOtpDto | [sendMyMobileOtp](../src/interface/http/users.controller.ts#L556) |
| `POST /users/me/verify-mobile-otp` | JWT + policy | user |  | Body VerifyMobileOtpDto | [verifyMyMobileOtp](../src/interface/http/users.controller.ts#L591) |
| `POST /users/:id/send-mobile-otp` | JWT + policy | system admin | update:users | Body SendMobileOtpDto | [sendUserMobileOtp](../src/interface/http/users.controller.ts#L627) |
| `POST /users/:id/verify-mobile-otp` | JWT + policy | system admin | update:users | Body VerifyMobileOtpDto | [verifyUserMobileOtp](../src/interface/http/users.controller.ts#L651) |

## Membership

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /memberships` | Public |  |  | Body CreateMembershipDto | [create](../src/interface/http/membership.controller.ts#L182) |
| `GET /memberships/me` | JWT + policy | user, partner, platform, system admin |  |  | [getMyMembership](../src/interface/http/membership.controller.ts#L199) |
| `GET /memberships/user/:userId` | Public | system admin, platform |  |  | [getByUserId](../src/interface/http/membership.controller.ts#L215) |
| `DELETE /memberships/:id` | JWT + policy | user, system admin |  |  | [cancel](../src/interface/http/membership.controller.ts#L232) |
| `POST /memberships/:id/renew` | JWT + policy | user, system admin |  | Body RenewMembershipDto | [renew](../src/interface/http/membership.controller.ts#L249) |
| `PATCH /memberships/:id/auto-renew` | JWT + policy | user, system admin |  | Body ToggleAutoRenewDto | [toggleAutoRenewStatus](../src/interface/http/membership.controller.ts#L269) |
| `GET /memberships/:id` | JWT + policy | system admin, platform | read:memberships |  | [getById](../src/interface/http/membership.controller.ts#L285) |
| `GET /memberships/tiers` | Public |  |  | Query ListTiersQueryDto | [listAllTiers](../src/interface/http/membership.controller.ts#L305) |
| `GET /memberships/tiers/:id` | Public |  |  |  | [getTier](../src/interface/http/membership.controller.ts#L320) |
| `POST /memberships/tiers` | Public |  |  | Body CreateMembershipTierDto | [createNewTier](../src/interface/http/membership.controller.ts#L335) |
| `PUT /memberships/tiers/:id` | JWT + policy | system admin | update:tiers | Body UpdateMembershipTierDto | [updateExistingTier](../src/interface/http/membership.controller.ts#L353) |
| `DELETE /memberships/tiers/:id` | JWT + policy | system admin | delete:tiers |  | [deleteTierById](../src/interface/http/membership.controller.ts#L371) |
| `POST /memberships/:id/coupons/apply` | JWT + policy | user, system admin |  | Body ApplyCouponDto | [applyCouponCode](../src/interface/http/membership.controller.ts#L390) |
| `GET /memberships/:id/quota/:resource` | Public |  |  |  | [checkResourceQuota](../src/interface/http/membership.controller.ts#L412) |
| `PUT /memberships/:id/quota/:resource/consume` | Public |  |  | Body ConsumeQuotaDto | [consumeResourceQuota](../src/interface/http/membership.controller.ts#L427) |
| `POST /memberships/:id/payments` | Public |  |  | Body CreatePaymentDto | [createMembershipPayment](../src/interface/http/membership.controller.ts#L451) |
| `POST /memberships/payments/:paymentId/complete` | Public |  |  | Body CompletePaymentDto | [completePaymentTransaction](../src/interface/http/membership.controller.ts#L475) |
| `POST /memberships/tiers/:tierId/services` | JWT + policy | system admin | create:tier-services | Body Object | [createNewTierService](../src/interface/http/membership.controller.ts#L500) |
| `GET /memberships/tiers/:tierId/services` | Public |  |  |  | [getTierServices](../src/interface/http/membership.controller.ts#L526) |
| `PUT /memberships/tier-services/:id` | JWT + policy | system admin | update:tier-services | Body Object | [updateTierServiceById](../src/interface/http/membership.controller.ts#L541) |
| `DELETE /memberships/tier-services/:id` | JWT + policy | system admin | delete:tier-services |  | [deleteTierServiceById](../src/interface/http/membership.controller.ts#L563) |
| `GET /memberships/tiers/:tierId/services/:serviceId/quota` | Public |  |  |  | [checkTierServiceQuota](../src/interface/http/membership.controller.ts#L578) |
| `POST /memberships/:id/service-usage` | JWT + policy | platform, system admin | create:service-usage | Body Object | [recordUsage](../src/interface/http/membership.controller.ts#L599) |
| `GET /memberships/:id/service-usage` | JWT + policy | user, system admin |  | Query.offset String, Query.limit String, Query.serviceId String | [getUsageHistory](../src/interface/http/membership.controller.ts#L626) |
| `GET /memberships/:id/service-usage/summary` | JWT + policy | user, system admin |  |  | [getUsageSummary](../src/interface/http/membership.controller.ts#L646) |
| `GET /memberships/:id/service-usage/:serviceId/remaining` | JWT + policy | user, platform, system admin |  |  | [checkRemainingQuota](../src/interface/http/membership.controller.ts#L659) |
| `GET /memberships/:id/service-usage/unbilled` | JWT + policy | platform, system admin |  |  | [getUnbilledServiceUsage](../src/interface/http/membership.controller.ts#L676) |
| `PATCH /memberships/service-usage/:usageId/bill` | JWT + policy | platform, system admin | update:service-usage | Body Object | [markAsBilled](../src/interface/http/membership.controller.ts#L689) |
| `POST /memberships/:id/change-tier` | JWT + policy | user, system admin |  | Body Object | [changeTier](../src/interface/http/membership.controller.ts#L712) |
| `POST /memberships/:id/upgrade` | JWT + policy | user, system admin |  | Body Object | [upgrade](../src/interface/http/membership.controller.ts#L733) |
| `POST /memberships/:id/downgrade` | JWT + policy | user, system admin |  | Body Object | [downgrade](../src/interface/http/membership.controller.ts#L753) |
| `GET /memberships/:id/change-history` | JWT + policy | user, system admin |  | Query.offset String, Query.limit String | [getChangeHistory](../src/interface/http/membership.controller.ts#L773) |
| `POST /memberships/:id/pause` | JWT + policy | user, system admin |  | Body Object | [pause](../src/interface/http/membership.controller.ts#L798) |
| `POST /memberships/:id/resume` | JWT + policy | user, system admin |  | Body Object | [resume](../src/interface/http/membership.controller.ts#L819) |
| `POST /memberships/:id/reactivate` | JWT + policy | user, system admin |  | Body Object | [reactivate](../src/interface/http/membership.controller.ts#L839) |
| `GET /memberships/:id/status` | JWT + policy | user, system admin |  |  | [getMembershipStatus](../src/interface/http/membership.controller.ts#L859) |
| `GET /memberships/admin/list` | JWT + policy | system admin, platform | read:memberships | Query.offset String, Query.limit String, Query.tierId String, Query.isActive String | [listAllMemberships](../src/interface/http/membership.controller.ts#L876) |
| `GET /memberships/admin/statistics` | JWT + policy | system admin, platform | read:statistics |  | [getStatistics](../src/interface/http/membership.controller.ts#L903) |
| `GET /memberships/admin/tier-distribution` | JWT + policy | system admin, platform | read:statistics |  | [tierDistribution](../src/interface/http/membership.controller.ts#L915) |
| `GET /memberships/admin/tier-change-stats` | JWT + policy | system admin, platform | read:statistics | Query.endDate String, Query.startDate String | [tierChangeStats](../src/interface/http/membership.controller.ts#L927) |
| `GET /memberships/admin/expiring` | JWT + policy | system admin, platform | read:memberships | Query.includeAutoRenew String, Query.days String | [getExpiring](../src/interface/http/membership.controller.ts#L945) |

## Notification

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /notifications` | JWT only |  |  | Body SendNotificationDto | [sendNotification](../src/interface/http/notification.controller.ts#L187) |
| `POST /notifications/templated` | JWT only |  |  | Body SendTemplatedNotificationDto | [sendTemplatedNotification](../src/interface/http/notification.controller.ts#L200) |
| `GET /notifications/:id` | JWT only |  |  |  | [getNotification](../src/interface/http/notification.controller.ts#L214) |
| `GET /notifications` | JWT only |  |  | Query ListNotificationsQueryDto | [listNotifications](../src/interface/http/notification.controller.ts#L227) |
| `GET /notifications/user/:userId` | Public |  |  | Query.offset String, Query.limit String | [getUserNotifications](../src/interface/http/notification.controller.ts#L262) |
| `GET /notifications/user/:userId/unread` | JWT only |  |  | Query.limit String | [getUnreadNotifications](../src/interface/http/notification.controller.ts#L284) |
| `GET /notifications/user/:userId/unread/count` | JWT only |  |  |  | [getUnreadCount](../src/interface/http/notification.controller.ts#L306) |
| `GET /notifications/user/:userId/stats` | JWT only |  |  |  | [getUserStats](../src/interface/http/notification.controller.ts#L319) |
| `PATCH /notifications/:id/read` | JWT only |  |  |  | [markAsRead](../src/interface/http/notification.controller.ts#L332) |
| `PATCH /notifications/:id/unread` | JWT only |  |  |  | [markAsUnread](../src/interface/http/notification.controller.ts#L345) |
| `POST /notifications/user/:userId/read-all` | JWT only |  |  |  | [markAllAsRead](../src/interface/http/notification.controller.ts#L358) |
| `DELETE /notifications/:id` | JWT only |  |  |  | [deleteNotification](../src/interface/http/notification.controller.ts#L372) |
| `DELETE /notifications/user/:userId` | JWT only |  |  |  | [deleteUserNotifications](../src/interface/http/notification.controller.ts#L382) |
| `POST /notifications/templates` | JWT only |  |  | Body CreateTemplateDto | [createTemplate](../src/interface/http/notification.controller.ts#L399) |
| `GET /notifications/templates/:id` | JWT only |  |  |  | [getTemplate](../src/interface/http/notification.controller.ts#L412) |
| `GET /notifications/templates/code/:code` | JWT only |  |  |  | [getTemplateByCode](../src/interface/http/notification.controller.ts#L425) |
| `GET /notifications/templates` | JWT only |  |  | Query ListTemplatesQueryDto | [listTemplates](../src/interface/http/notification.controller.ts#L438) |
| `PUT /notifications/templates/:id` | JWT only |  |  | Body UpdateTemplateDto | [updateTemplate](../src/interface/http/notification.controller.ts#L470) |
| `PATCH /notifications/templates/:id/activate` | JWT only |  |  |  | [activateTemplate](../src/interface/http/notification.controller.ts#L486) |
| `PATCH /notifications/templates/:id/deactivate` | JWT only |  |  |  | [deactivateTemplate](../src/interface/http/notification.controller.ts#L499) |
| `DELETE /notifications/templates/:id` | JWT only |  |  |  | [deleteTemplate](../src/interface/http/notification.controller.ts#L512) |
| `POST /notifications/templates/:id/render` | JWT only |  |  | Body RenderTemplateDto | [renderTemplate](../src/interface/http/notification.controller.ts#L522) |
| `GET /notifications/preferences/user/:userId` | JWT only |  |  |  | [getUserPreferences](../src/interface/http/notification.controller.ts#L545) |
| `GET /notifications/preferences/user/:userId/channel/:channel` | JWT only |  |  |  | [getUserChannelPreferences](../src/interface/http/notification.controller.ts#L558) |
| `GET /notifications/preferences/user/:userId/check` | JWT only |  |  | Query.eventType String, Query.channel Object | [checkPreference](../src/interface/http/notification.controller.ts#L582) |
| `GET /notifications/preferences/user/:userId/channels-for-event` | JWT only |  |  | Query.eventType String | [getEnabledChannels](../src/interface/http/notification.controller.ts#L603) |
| `POST /notifications/preferences/user/:userId` | JWT only |  |  | Body SetPreferenceDto | [setPreference](../src/interface/http/notification.controller.ts#L623) |
| `PUT /notifications/preferences/user/:userId` | JWT only |  |  | Body BulkSetPreferencesDto | [bulkSetPreferences](../src/interface/http/notification.controller.ts#L649) |
| `POST /notifications/preferences/user/:userId/channel/:channel/enable-all` | JWT only |  |  |  | [enableAllForChannel](../src/interface/http/notification.controller.ts#L673) |
| `POST /notifications/preferences/user/:userId/channel/:channel/disable-all` | JWT only |  |  |  | [disableAllForChannel](../src/interface/http/notification.controller.ts#L687) |
| `POST /notifications/preferences/user/:userId/initialize` | JWT only |  |  |  | [initializePreferences](../src/interface/http/notification.controller.ts#L701) |
| `POST /notifications/preferences/user/:userId/reset` | JWT only |  |  |  | [resetPreferences](../src/interface/http/notification.controller.ts#L719) |
| `DELETE /notifications/preferences/user/:userId` | JWT only |  |  |  | [deleteUserPreferences](../src/interface/http/notification.controller.ts#L737) |

## Provider

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /provider-profiles/:id` | Public |  |  |  | [findOne](../src/interface/http/provider.controller.ts#L52) |
| `GET /provider-profiles` | Public |  |  | Query.offset String, Query.limit String, Query.isActive String, Query.verificationStatus String | [findAll](../src/interface/http/provider.controller.ts#L79) |
| `POST /provider-profiles` | JWT + policy | user, provider | create:provider-profile | Body CreateProviderProfileDtos | [create](../src/interface/http/provider.controller.ts#L128) |
| `PUT /provider-profiles/:id` | JWT + policy | provider | update:provider-profile | Body Object | [update](../src/interface/http/provider.controller.ts#L150) |
| `DELETE /provider-profiles/:id` | JWT + policy | provider | delete:provider-profile | Query.soft String | [remove](../src/interface/http/provider.controller.ts#L177) |
| `POST /provider-profiles/:id/approve` | JWT + policy | system_admin, platform_admin | approve:provider-profile |  | [approve](../src/interface/http/provider.controller.ts#L193) |
| `POST /provider-profiles/:id/reject` | JWT + policy | system_admin, platform_admin | reject:provider-profile |  | [reject](../src/interface/http/provider.controller.ts#L211) |
| `GET /provider-users/:id` | Public |  |  |  | [findOne](../src/interface/http/provider.controller.ts#L258) |
| `GET /provider-users/provider/:providerId` | Public |  |  | Query.offset String, Query.limit String, Query.isActive String | [findByProvider](../src/interface/http/provider.controller.ts#L282) |
| `POST /provider-users` | JWT + policy | provider_admin | create:provider-user | Body Object | [create](../src/interface/http/provider.controller.ts#L317) |
| `PUT /provider-users/:id` | JWT + policy | provider_admin | update:provider-user | Body Object | [update](../src/interface/http/provider.controller.ts#L347) |
| `DELETE /provider-users/:id` | JWT + policy | provider_admin | delete:provider-user | Query.soft String | [remove](../src/interface/http/provider.controller.ts#L371) |
| `GET /provider-services/:id` | Public |  |  |  | [findOne](../src/interface/http/provider.controller.ts#L412) |
| `GET /provider-services/provider/:providerId` | Public |  |  | Query.offset String, Query.limit String, Query.isActive String, Query.serviceType String | [findByProvider](../src/interface/http/provider.controller.ts#L435) |
| `POST /provider-services` | JWT + policy | provider, provider_admin | create:provider-service | Body Object | [create](../src/interface/http/provider.controller.ts#L480) |
| `PUT /provider-services/:id` | JWT + policy | provider, provider_admin | update:provider-service | Body Object | [update](../src/interface/http/provider.controller.ts#L509) |
| `DELETE /provider-services/:id` | JWT + policy | provider, provider_admin | delete:provider-service |  | [remove](../src/interface/http/provider.controller.ts#L533) |
| `GET /provider-schedules/:id` | Public |  |  |  | [findOne](../src/interface/http/provider.controller.ts#L573) |
| `GET /provider-schedules/provider/:providerId` | Public |  |  | Query.isAvailable String, Query.dayOfWeek String | [findByProvider](../src/interface/http/provider.controller.ts#L596) |
| `POST /provider-schedules` | JWT + policy | provider, provider_admin | create:provider-schedule | Body Object | [create](../src/interface/http/provider.controller.ts#L625) |
| `PUT /provider-schedules/:id` | JWT + policy | provider, provider_admin | update:provider-schedule | Body Object | [update](../src/interface/http/provider.controller.ts#L654) |
| `DELETE /provider-schedules/:id` | JWT + policy | provider, provider_admin | delete:provider-schedule |  | [remove](../src/interface/http/provider.controller.ts#L680) |

## ConsultationRequest

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /consultation-requests` | JWT + policy | subscriber, admin | consultation:create | Body CreateConsultationRequestDTO | [create](../src/interface/http/consultation.controller.ts#L101) |
| `GET /consultation-requests` | JWT + policy | subscriber, provider, admin | consultation:read | Query ListConsultationRequestsQueryDTO | [list](../src/interface/http/consultation.controller.ts#L156) |
| `GET /consultation-requests/my/consultations` | JWT + policy | subscriber | consultation:read | Query ListConsultationRequestsQueryDTO | [getMyConsultations](../src/interface/http/consultation.controller.ts#L208) |
| `GET /consultation-requests/assigned/me` | JWT + policy | provider | consultation:read | Query ListConsultationRequestsQueryDTO | [getAssignedToMe](../src/interface/http/consultation.controller.ts#L241) |
| `GET /consultation-requests/statistics/overview` | JWT + policy | admin, provider_manager, analytics | consultation:view-statistics | Query StatisticsQueryDTO | [getStatistics](../src/interface/http/consultation.controller.ts#L274) |
| `POST /consultation-requests/sla/update` | JWT + policy | admin, system | consultation:update-sla |  | [updateSLAStatuses](../src/interface/http/consultation.controller.ts#L295) |
| `GET /consultation-requests/:id` | JWT + policy | subscriber, provider, admin | consultation:read |  | [getById](../src/interface/http/consultation.controller.ts#L317) |
| `PUT /consultation-requests/:id/assign` | JWT + policy | admin, provider_manager | consultation:assign | Body AssignConsultationDTO | [assign](../src/interface/http/consultation.controller.ts#L345) |
| `PUT /consultation-requests/:id/in-progress` | JWT + policy | provider, admin | consultation:update |  | [markInProgress](../src/interface/http/consultation.controller.ts#L393) |
| `PUT /consultation-requests/:id/complete` | JWT + policy | provider, admin | consultation:complete |  | [complete](../src/interface/http/consultation.controller.ts#L412) |
| `PUT /consultation-requests/:id/cancel` | JWT + policy | subscriber, admin | consultation:cancel | Body CancelConsultationDTO | [cancel](../src/interface/http/consultation.controller.ts#L445) |
| `POST /consultation-requests/:id/dispute` | JWT + policy | subscriber, admin | consultation:dispute | Body DisputeConsultationDTO | [dispute](../src/interface/http/consultation.controller.ts#L469) |
| `POST /consultation-requests/:id/documents` | JWT + policy | subscriber, provider, admin | consultation:upload-document | Body UploadDocumentDTO | [uploadDocument](../src/interface/http/consultation.controller.ts#L494) |
| `POST /consultation-requests/:id/messages` | JWT + policy | subscriber, provider, admin | consultation:send-message | Body SendMessageDTO | [sendMessage](../src/interface/http/consultation.controller.ts#L525) |
| `POST /consultation-requests/:id/rating` | JWT + policy | subscriber, admin | consultation:rate | Body AddRatingDTO | [addRating](../src/interface/http/consultation.controller.ts#L556) |

## SLA

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /sla/policies` | JWT + policy | system admin | manage:sla | Body CreatePolicyRequestDto | [create](../src/interface/http/sla.controller.ts#L131) |
| `GET /sla/policies` | JWT + policy | system admin, platform |  | Query ListPoliciesQueryDto | [list](../src/interface/http/sla.controller.ts#L144) |
| `GET /sla/policies/:id` | JWT + policy | system admin, platform |  |  | [getById](../src/interface/http/sla.controller.ts#L165) |
| `GET /sla/policies/by-type/:requestType` | JWT + policy | system admin, platform, provider |  | Query.priority String | [getByType](../src/interface/http/sla.controller.ts#L177) |
| `PATCH /sla/policies/:id` | JWT + policy | system admin | manage:sla | Body UpdatePolicyRequestDto | [update](../src/interface/http/sla.controller.ts#L190) |
| `DELETE /sla/policies/:id` | JWT + policy | system admin | manage:sla |  | [delete](../src/interface/http/sla.controller.ts#L204) |
| `POST /sla/policies/:id/activate` | JWT + policy | system admin | manage:sla |  | [activate](../src/interface/http/sla.controller.ts#L215) |
| `POST /sla/policies/:id/deactivate` | JWT + policy | system admin | manage:sla |  | [deactivate](../src/interface/http/sla.controller.ts#L228) |
| `POST /sla/policies/seed-defaults` | JWT + policy | system admin | manage:sla |  | [seedDefaultPolicies](../src/interface/http/sla.controller.ts#L241) |
| `GET /sla/calculate` | JWT + policy | system admin, platform, provider |  | Query CalculateDeadlinesQueryDto | [calculateSLADeadlines](../src/interface/http/sla.controller.ts#L255) |
| `POST /sla/check-status` | JWT + policy | system admin, platform, provider |  | Body CheckStatusRequestDto | [checkSLAStatus](../src/interface/http/sla.controller.ts#L278) |
| `POST /sla/check-breaches` | JWT + policy | system admin, platform, provider |  | Body CheckStatusRequestDto | [checkSLABreaches](../src/interface/http/sla.controller.ts#L301) |
| `POST /sla/batch-check` | JWT + policy | system admin, platform |  | Body Array | [batchCheck](../src/interface/http/sla.controller.ts#L332) |
| `POST /sla/run-status-check` | JWT + policy | system admin | manage:sla |  | [runManualStatusCheck](../src/interface/http/sla.controller.ts#L369) |
| `GET /sla/daily-report` | JWT + policy | system admin, platform |  |  | [getDailyReport](../src/interface/http/sla.controller.ts#L392) |

## LegalOpinionRequest

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /legal-opinion-requests` | JWT + policy | client, admin | opinion:create | Body CreateOpinionRequestDto | [create](../src/interface/http/legal-opinion-request.controller.ts#L121) |
| `PUT /legal-opinion-requests/:id` | JWT + policy | client, admin | opinion:update | Body UpdateOpinionRequestDto | [update](../src/interface/http/legal-opinion-request.controller.ts#L150) |
| `POST /legal-opinion-requests/:id/submit` | JWT + policy | client, admin | opinion:update |  | [submit](../src/interface/http/legal-opinion-request.controller.ts#L180) |
| `GET /legal-opinion-requests/my-requests` | JWT + policy | client, admin | opinion:read | Query ListOpinionRequestsDto | [getMyRequests](../src/interface/http/legal-opinion-request.controller.ts#L208) |
| `POST /legal-opinion-requests/:id/cancel` | JWT + policy | client, admin | opinion:update | Body CancelOpinionRequestDto | [cancel](../src/interface/http/legal-opinion-request.controller.ts#L236) |
| `GET /legal-opinion-requests/my-assignments` | JWT + policy | lawyer, provider, admin | opinion:read | Query ListOpinionRequestsDto | [getMyAssignments](../src/interface/http/legal-opinion-request.controller.ts#L267) |
| `POST /legal-opinion-requests/:id/start-research` | JWT + policy | lawyer, provider, admin | opinion:update |  | [startResearch](../src/interface/http/legal-opinion-request.controller.ts#L295) |
| `POST /legal-opinion-requests/:id/start-drafting` | JWT + policy | lawyer, provider, admin | opinion:update |  | [startDrafting](../src/interface/http/legal-opinion-request.controller.ts#L319) |
| `POST /legal-opinion-requests/:id/submit-for-review` | JWT + policy | lawyer, provider, admin | opinion:update |  | [submitForReview](../src/interface/http/legal-opinion-request.controller.ts#L343) |
| `GET /legal-opinion-requests` | JWT + policy | admin, manager | opinion:read | Query ListOpinionRequestsDto | [listAll](../src/interface/http/legal-opinion-request.controller.ts#L371) |
| `POST /legal-opinion-requests/:id/assign` | JWT + policy | admin, manager | opinion:assign | Body AssignToLawyerDto | [assignToLawyer](../src/interface/http/legal-opinion-request.controller.ts#L397) |
| `POST /legal-opinion-requests/:id/set-estimated-cost` | JWT + policy | admin, manager | opinion:manage | Body SetEstimatedCostDto | [setEstimatedCost](../src/interface/http/legal-opinion-request.controller.ts#L443) |
| `POST /legal-opinion-requests/:id/mark-as-paid` | JWT + policy | admin, manager | opinion:manage | Body MarkAsPaidDto | [markAsPaid](../src/interface/http/legal-opinion-request.controller.ts#L469) |
| `POST /legal-opinion-requests/:id/request-revision` | JWT + policy | admin, manager | opinion:manage | Body RequestRevisionDto | [requestRevision](../src/interface/http/legal-opinion-request.controller.ts#L496) |
| `POST /legal-opinion-requests/:id/complete` | JWT + policy | admin, manager | opinion:manage |  | [complete](../src/interface/http/legal-opinion-request.controller.ts#L522) |
| `POST /legal-opinion-requests/:id/reject` | JWT + policy | admin, manager | opinion:manage | Body RejectOpinionRequestDto | [reject](../src/interface/http/legal-opinion-request.controller.ts#L560) |
| `DELETE /legal-opinion-requests/:id` | JWT + policy | admin | opinion:delete |  | [delete](../src/interface/http/legal-opinion-request.controller.ts#L586) |
| `GET /legal-opinion-requests/statistics` | JWT + policy | admin, manager | opinion:read | Query ListOpinionRequestsDto | [getStatistics](../src/interface/http/legal-opinion-request.controller.ts#L606) |
| `GET /legal-opinion-requests/:id` | JWT + policy | client, lawyer, provider, admin, manager | opinion:read |  | [getById](../src/interface/http/legal-opinion-request.controller.ts#L628) |

## LitigationCase

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /litigation-cases` | JWT + policy | subscriber, admin | case:create | Body Object | [create](../src/interface/http/litigation-case.controller.ts#L87) |
| `PUT /litigation-cases/:id` | JWT + policy | subscriber, admin | case:update | Body Object | [update](../src/interface/http/litigation-case.controller.ts#L105) |
| `GET /litigation-cases/my-cases` | JWT + policy | subscriber, admin | case:read | Query Object | [getMyCases](../src/interface/http/litigation-case.controller.ts#L128) |
| `POST /litigation-cases/:id/accept-quote` | JWT + policy | subscriber, admin | case:update |  | [acceptQuote](../src/interface/http/litigation-case.controller.ts#L146) |
| `POST /litigation-cases/:id/cancel` | JWT + policy | subscriber, admin | case:update | Body Object | [cancel](../src/interface/http/litigation-case.controller.ts#L170) |
| `GET /litigation-cases/my-assignments` | JWT + policy | partner, provider, admin | case:read | Query Object | [getMyAssignments](../src/interface/http/litigation-case.controller.ts#L200) |
| `POST /litigation-cases/:id/send-quote` | JWT + policy | partner, provider, admin | case:update | Body Object | [sendQuote](../src/interface/http/litigation-case.controller.ts#L218) |
| `GET /litigation-cases` | JWT + policy | platform, admin | case:read | Query Object | [listAll](../src/interface/http/litigation-case.controller.ts#L248) |
| `POST /litigation-cases/:id/assign` | JWT + policy | platform, admin | case:assign | Body Object | [assignProvider](../src/interface/http/litigation-case.controller.ts#L263) |
| `POST /litigation-cases/:id/mark-as-paid` | JWT + policy | platform, admin | case:manage | Body Object | [markAsPaid](../src/interface/http/litigation-case.controller.ts#L285) |
| `POST /litigation-cases/:id/activate` | JWT + policy | platform, admin | case:manage |  | [activate](../src/interface/http/litigation-case.controller.ts#L305) |
| `POST /litigation-cases/:id/close` | JWT + policy | platform, admin | case:manage |  | [close](../src/interface/http/litigation-case.controller.ts#L325) |
| `POST /litigation-cases/:id/refund` | JWT + policy | platform, admin | case:manage | Body Object | [processRefund](../src/interface/http/litigation-case.controller.ts#L342) |
| `DELETE /litigation-cases/:id` | JWT + policy | admin | case:delete |  | [delete](../src/interface/http/litigation-case.controller.ts#L362) |
| `GET /litigation-cases/statistics` | JWT + policy | platform, admin | case:read | Query Object | [getStatistics](../src/interface/http/litigation-case.controller.ts#L382) |
| `GET /litigation-cases/:id` | JWT + policy | subscriber, partner, provider, platform, admin | case:read |  | [getById](../src/interface/http/litigation-case.controller.ts#L398) |

## PaymentMethod

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /payment-methods` | JWT + policy | subscriber, partner, platform, admin | write:payment-methods | Body AddPaymentMethodDto | [addPaymentMethod](../src/interface/http/payment-method.controller.ts#L94) |
| `PUT /payment-methods/:id` | JWT + policy | subscriber, partner, platform, admin | write:payment-methods | Body UpdatePaymentMethodDto | [updatePaymentMethod](../src/interface/http/payment-method.controller.ts#L118) |
| `POST /payment-methods/:id/set-default` | JWT + policy | subscriber, partner, platform, admin | write:payment-methods |  | [setAsDefault](../src/interface/http/payment-method.controller.ts#L138) |
| `POST /payment-methods/:id/verify` | JWT + policy | subscriber, partner, platform, admin | write:payment-methods | Body VerifyPaymentMethodDto | [verifyPaymentMethod](../src/interface/http/payment-method.controller.ts#L156) |
| `POST /payment-methods/:id/activate` | JWT + policy | subscriber, partner, platform, admin | write:payment-methods |  | [activatePaymentMethod](../src/interface/http/payment-method.controller.ts#L175) |
| `POST /payment-methods/:id/deactivate` | JWT + policy | subscriber, partner, platform, admin | write:payment-methods |  | [deactivatePaymentMethod](../src/interface/http/payment-method.controller.ts#L191) |
| `POST /payment-methods/:id/reset-failed-attempts` | JWT + policy | subscriber, partner, platform, admin | write:payment-methods |  | [resetFailedAttempts](../src/interface/http/payment-method.controller.ts#L207) |
| `DELETE /payment-methods/:id` | JWT + policy | subscriber, partner, platform, admin | delete:payment-methods |  | [deletePaymentMethod](../src/interface/http/payment-method.controller.ts#L223) |
| `POST /payment-methods/:id/restore` | JWT + policy | subscriber, partner, platform, admin | write:payment-methods |  | [restorePaymentMethod](../src/interface/http/payment-method.controller.ts#L244) |
| `GET /payment-methods/my-methods` | JWT + policy | subscriber, partner, platform, admin | read:payment-methods | Query GetMyPaymentMethodsDto | [getMyPaymentMethods](../src/interface/http/payment-method.controller.ts#L260) |
| `GET /payment-methods/my-default` | JWT + policy | subscriber, partner, platform, admin | read:payment-methods |  | [getDefaultPaymentMethod](../src/interface/http/payment-method.controller.ts#L281) |
| `GET /payment-methods/:id` | JWT + policy | subscriber, partner, platform, admin | read:payment-methods |  | [getPaymentMethod](../src/interface/http/payment-method.controller.ts#L293) |
| `GET /payment-methods` | JWT + policy | platform, admin | read:payment-methods | Query ListPaymentMethodsDto | [listPaymentMethods](../src/interface/http/payment-method.controller.ts#L315) |
| `GET /payment-methods/expiring/soon` | JWT + policy | platform, admin | read:payment-methods | Query GetExpiringPaymentMethodsDto | [getExpiringPaymentMethods](../src/interface/http/payment-method.controller.ts#L343) |
| `GET /payment-methods/statistics/overview` | JWT + policy | platform, admin | read:payment-methods | Query.userId String | [getStatistics](../src/interface/http/payment-method.controller.ts#L365) |
| `DELETE /payment-methods/:id/permanent` | JWT + policy | admin | delete:payment-methods |  | [hardDeletePaymentMethod](../src/interface/http/payment-method.controller.ts#L376) |
| `POST /payment-methods/:id/mark-as-used` | JWT + policy | platform, admin | write:payment-methods |  | [markAsUsed](../src/interface/http/payment-method.controller.ts#L396) |
| `POST /payment-methods/:id/record-failed-attempt` | JWT + policy | platform, admin | write:payment-methods | Body.reason String | [recordFailedAttempt](../src/interface/http/payment-method.controller.ts#L408) |

## Billing

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /billing/invoices` | Public |  |  | Body CreateMembershipInvoiceDto | [createMembershipInvoice](../src/interface/http/billing.controller.ts#L216) |
| `GET /billing/invoices` | JWT + policy | system admin, platform | read:invoices | Query ListMembershipInvoicesQueryDto | [listMembershipInvoices](../src/interface/http/billing.controller.ts#L228) |
| `GET /billing/invoices/overdue` | JWT + policy | system admin, platform | read:invoices |  | [getOverdueInvoicesList](../src/interface/http/billing.controller.ts#L243) |
| `GET /billing/invoices/due-soon` | JWT + policy | system admin, platform | read:invoices | Query.days Number | [getInvoicesDueSoonList](../src/interface/http/billing.controller.ts#L253) |
| `GET /billing/invoices/number/:invoiceNumber` | JWT + policy | user, partner, platform, system admin |  |  | [getInvoiceByInvoiceNumber](../src/interface/http/billing.controller.ts#L263) |
| `GET /billing/invoices/membership/:membershipId` | JWT + policy | user, partner, platform, system admin |  |  | [getInvoicesForMembership](../src/interface/http/billing.controller.ts#L272) |
| `GET /billing/invoices/membership/:membershipId/unpaid` | JWT + policy | user, partner, platform, system admin |  |  | [getUnpaidInvoicesForMembership](../src/interface/http/billing.controller.ts#L282) |
| `GET /billing/invoices/:id` | JWT + policy | user, partner, platform, system admin |  |  | [getInvoiceById](../src/interface/http/billing.controller.ts#L300) |
| `PATCH /billing/invoices/:id/paid` | JWT + policy | system admin, platform | update:invoices |  | [markInvoiceAsPaid](../src/interface/http/billing.controller.ts#L309) |
| `PATCH /billing/invoices/:id/overdue` | JWT + policy | system admin, platform | update:invoices |  | [markInvoiceAsOverdue](../src/interface/http/billing.controller.ts#L319) |
| `DELETE /billing/invoices/:id` | JWT + policy | system admin | delete:invoices |  | [cancelMembershipInvoice](../src/interface/http/billing.controller.ts#L329) |
| `POST /billing/transactions/subscription` | JWT + policy | system admin, platform | create:transactions | Body CreateSubscriptionPaymentDto | [createSubscription](../src/interface/http/billing.controller.ts#L343) |
| `POST /billing/transactions/wallet-topup` | JWT + policy | user, partner, platform, system admin |  | Body CreateWalletTopupDto | [createTopup](../src/interface/http/billing.controller.ts#L355) |
| `POST /billing/transactions/service-payment` | JWT + policy | user, partner, platform, system admin |  | Body CreateServicePaymentDto | [createServicePmt](../src/interface/http/billing.controller.ts#L365) |
| `GET /billing/transactions` | JWT + policy | system admin, platform | read:transactions | Query ListTransactionLogsQueryDto | [listAllTransactions](../src/interface/http/billing.controller.ts#L375) |
| `GET /billing/transactions/pending` | JWT + policy | system admin, platform | read:transactions |  | [getPendingTransactionsList](../src/interface/http/billing.controller.ts#L392) |
| `GET /billing/transactions/failed` | JWT + policy | system admin, platform | read:transactions |  | [getFailedTransactionsList](../src/interface/http/billing.controller.ts#L406) |
| `GET /billing/transactions/reference/:reference` | JWT + policy | system admin, platform | read:transactions |  | [getTransactionByRef](../src/interface/http/billing.controller.ts#L420) |
| `GET /billing/transactions/user/:userId` | JWT + policy | user, partner, platform, system admin |  |  | [getUserTransactionsList](../src/interface/http/billing.controller.ts#L431) |
| `GET /billing/transactions/user/:userId/summary` | JWT + policy | user, partner, platform, system admin |  |  | [getUserSummary](../src/interface/http/billing.controller.ts#L444) |
| `GET /billing/transactions/user/:userId/total-spent` | JWT + policy | user, partner, platform, system admin |  |  | [getUserTotalSpent](../src/interface/http/billing.controller.ts#L453) |
| `GET /billing/transactions/:id` | JWT + policy | user, partner, platform, system admin |  |  | [getTransaction](../src/interface/http/billing.controller.ts#L462) |
| `PATCH /billing/transactions/:id/paid` | JWT + policy | system admin, platform | update:transactions |  | [markTransactionAsPaid](../src/interface/http/billing.controller.ts#L471) |
| `PATCH /billing/transactions/:id/failed` | JWT + policy | system admin, platform | update:transactions |  | [markTransactionAsFailed](../src/interface/http/billing.controller.ts#L481) |
| `PATCH /billing/transactions/:id/refunded` | JWT + policy | system admin, platform | update:transactions |  | [markTransactionAsRefunded](../src/interface/http/billing.controller.ts#L491) |
| `POST /billing/refunds` | JWT + policy | user, partner, platform, system admin |  | Body RequestRefundDto | [requestNewRefund](../src/interface/http/billing.controller.ts#L505) |
| `GET /billing/refunds` | JWT + policy | system admin, platform | read:refunds | Query ListRefundsQueryDto | [listAllRefunds](../src/interface/http/billing.controller.ts#L515) |
| `GET /billing/refunds/pending` | JWT + policy | system admin, platform | read:refunds |  | [getPendingRefundsList](../src/interface/http/billing.controller.ts#L530) |
| `GET /billing/refunds/approved` | JWT + policy | system admin, platform | read:refunds |  | [getApprovedRefundsList](../src/interface/http/billing.controller.ts#L538) |
| `GET /billing/refunds/statistics` | JWT + policy | system admin, platform | read:refunds | Query.toDate String, Query.fromDate String | [getRefundStats](../src/interface/http/billing.controller.ts#L546) |
| `GET /billing/refunds/total-refunded` | JWT + policy | system admin, platform | read:refunds |  | [getTotalRefunded](../src/interface/http/billing.controller.ts#L560) |
| `GET /billing/refunds/pending-amount` | JWT + policy | system admin, platform | read:refunds |  | [getPendingAmount](../src/interface/http/billing.controller.ts#L568) |
| `GET /billing/refunds/user/:userId` | JWT + policy | user, partner, platform, system admin |  |  | [getUserRefundsList](../src/interface/http/billing.controller.ts#L576) |
| `GET /billing/refunds/:id` | JWT + policy | user, partner, platform, system admin |  |  | [getRefund](../src/interface/http/billing.controller.ts#L585) |
| `PATCH /billing/refunds/:id/approve` | JWT + policy | system admin, platform | update:refunds | Body ReviewRefundDto | [approveRefundRequest](../src/interface/http/billing.controller.ts#L594) |
| `PATCH /billing/refunds/:id/reject` | JWT + policy | system admin, platform | update:refunds | Body ReviewRefundDto | [rejectRefundRequest](../src/interface/http/billing.controller.ts#L605) |
| `PATCH /billing/refunds/:id/process` | JWT + policy | system admin, platform | update:refunds | Body ProcessRefundDto | [processRefundRequest](../src/interface/http/billing.controller.ts#L616) |
| `POST /billing/disputes` | JWT + policy | user, partner, platform, system admin |  | Body CreateDisputeDto | [createNewDispute](../src/interface/http/billing.controller.ts#L631) |
| `GET /billing/disputes` | JWT + policy | system admin, platform | read:disputes | Query ListDisputesQueryDto | [listAllDisputes](../src/interface/http/billing.controller.ts#L641) |
| `GET /billing/disputes/open` | JWT + policy | system admin, platform | read:disputes |  | [getOpenDisputesList](../src/interface/http/billing.controller.ts#L656) |
| `GET /billing/disputes/active` | JWT + policy | system admin, platform | read:disputes |  | [getActiveDisputesList](../src/interface/http/billing.controller.ts#L664) |
| `GET /billing/disputes/escalated` | JWT + policy | system admin, platform | read:disputes |  | [getEscalatedDisputesList](../src/interface/http/billing.controller.ts#L672) |
| `GET /billing/disputes/high-priority` | JWT + policy | system admin, platform | read:disputes |  | [getHighPriorityDisputesList](../src/interface/http/billing.controller.ts#L682) |
| `GET /billing/disputes/requiring-attention` | JWT + policy | system admin, platform | read:disputes |  | [getDisputesRequiringAttentionList](../src/interface/http/billing.controller.ts#L692) |
| `GET /billing/disputes/statistics` | JWT + policy | system admin, platform | read:disputes | Query.toDate String, Query.fromDate String | [getDisputeStats](../src/interface/http/billing.controller.ts#L702) |
| `GET /billing/disputes/user/:userId` | JWT + policy | user, partner, platform, system admin |  |  | [getUserDisputesList](../src/interface/http/billing.controller.ts#L716) |
| `GET /billing/disputes/:id` | JWT + policy | user, partner, platform, system admin |  |  | [getDispute](../src/interface/http/billing.controller.ts#L725) |
| `PATCH /billing/disputes/:id/review` | JWT + policy | system admin, platform | update:disputes |  | [startReview](../src/interface/http/billing.controller.ts#L734) |
| `PATCH /billing/disputes/:id/escalate` | JWT + policy | system admin, platform | update:disputes | Body EscalateDisputeDto | [escalate](../src/interface/http/billing.controller.ts#L744) |
| `PATCH /billing/disputes/:id/resolve` | JWT + policy | system admin, platform | update:disputes | Body ResolveDisputeDto | [resolve](../src/interface/http/billing.controller.ts#L755) |
| `PATCH /billing/disputes/:id/close` | JWT + policy | system admin, platform | update:disputes |  | [close](../src/interface/http/billing.controller.ts#L766) |
| `PATCH /billing/disputes/:id/priority` | JWT + policy | system admin, platform | update:disputes | Body UpdateDisputePriorityDto | [updatePriority](../src/interface/http/billing.controller.ts#L776) |
| `PATCH /billing/disputes/:id/evidence` | JWT + policy | user, partner, platform, system admin |  | Body AddDisputeEvidenceDto | [addEvidence](../src/interface/http/billing.controller.ts#L787) |

## AdminRoles

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /admin/roles` | JWT + policy | admin, system_admin, platform_admin | read:users |  | [listAllRoles](../src/interface/http/admin-roles.controller.ts#L125) |
| `GET /admin/roles/permissions` | JWT + policy | admin, system_admin, platform_admin | read:users | Query ListPermissionsQueryDto | [listAllPermissions](../src/interface/http/admin-roles.controller.ts#L138) |
| `GET /admin/roles/:roleName/permissions` | JWT + policy | admin, system_admin, platform_admin | read:users |  | [getRoleWithPermissions](../src/interface/http/admin-roles.controller.ts#L158) |
| `GET /admin/roles/:roleName/users` | JWT + policy | admin, system_admin, platform_admin | read:users | Query ListUsersByRoleQueryDto | [getUsersWithRole](../src/interface/http/admin-roles.controller.ts#L170) |
| `GET /admin/roles/users/:userId` | JWT + policy | admin, system_admin, platform_admin | read:users |  | [getUserRolesById](../src/interface/http/admin-roles.controller.ts#L194) |
| `POST /admin/roles/users/:userId/assign` | JWT + policy | admin, system_admin, platform_admin | update:users | Body AssignRoleDto | [assignRoleToUser](../src/interface/http/admin-roles.controller.ts#L210) |
| `DELETE /admin/roles/users/:userId/roles/:roleName` | JWT + policy | admin, system_admin, platform_admin | update:users |  | [removeRoleFromUser](../src/interface/http/admin-roles.controller.ts#L241) |
| `POST /admin/roles/users/:userId/sync` | JWT + policy | admin, system_admin, platform_admin | update:users |  | [syncUserRoles](../src/interface/http/admin-roles.controller.ts#L273) |

## SupportTicket

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /support-tickets` | JWT + policy | user, partner, platform, system admin |  | Body CreateSupportTicketDto | [createTicket](../src/interface/http/support-ticket.controller.ts#L97) |
| `GET /support-tickets` | JWT + policy | system admin, platform | read:support-tickets | Query ListSupportTicketsQueryDto | [listTickets](../src/interface/http/support-ticket.controller.ts#L110) |
| `GET /support-tickets/open` | JWT + policy | system admin, platform | read:support-tickets |  | [getOpenTickets](../src/interface/http/support-ticket.controller.ts#L125) |
| `GET /support-tickets/active` | JWT + policy | system admin, platform | read:support-tickets |  | [getActiveTickets](../src/interface/http/support-ticket.controller.ts#L133) |
| `GET /support-tickets/unassigned` | JWT + policy | system admin, platform | read:support-tickets |  | [getUnassignedTickets](../src/interface/http/support-ticket.controller.ts#L141) |
| `GET /support-tickets/high-priority` | JWT + policy | system admin, platform | read:support-tickets |  | [getHighPriorityTickets](../src/interface/http/support-ticket.controller.ts#L151) |
| `GET /support-tickets/overdue` | JWT + policy | system admin, platform | read:support-tickets | Query.maxAgeDays Number | [getOverdueTickets](../src/interface/http/support-ticket.controller.ts#L161) |
| `GET /support-tickets/requiring-attention` | JWT + policy | system admin, platform | read:support-tickets |  | [getTicketsRequiringAttention](../src/interface/http/support-ticket.controller.ts#L171) |
| `GET /support-tickets/statistics` | JWT + policy | system admin, platform | read:support-tickets | Query.toDate String, Query.fromDate String | [getStatistics](../src/interface/http/support-ticket.controller.ts#L181) |
| `GET /support-tickets/category/:category` | JWT + policy | system admin, platform | read:support-tickets |  | [getTicketsByCategory](../src/interface/http/support-ticket.controller.ts#L195) |
| `GET /support-tickets/number/:ticketNumber` | JWT + policy | user, partner, platform, system admin |  |  | [getTicketByNumber](../src/interface/http/support-ticket.controller.ts#L205) |
| `GET /support-tickets/user/:userId` | JWT + policy | user, partner, platform, system admin |  |  | [getUserTickets](../src/interface/http/support-ticket.controller.ts#L214) |
| `GET /support-tickets/assigned/:agentId` | JWT + policy | partner, platform, system admin | read:support-tickets |  | [getAssignedTickets](../src/interface/http/support-ticket.controller.ts#L223) |
| `GET /support-tickets/agent/:agentId/workload` | JWT + policy | partner, platform, system admin | read:support-tickets |  | [getAgentWorkload](../src/interface/http/support-ticket.controller.ts#L233) |
| `GET /support-tickets/:id` | JWT + policy | user, partner, platform, system admin |  |  | [getTicketById](../src/interface/http/support-ticket.controller.ts#L248) |
| `PATCH /support-tickets/:id/assign` | JWT + policy | system admin, platform | update:support-tickets | Body AssignTicketDto | [assignTicket](../src/interface/http/support-ticket.controller.ts#L260) |
| `PATCH /support-tickets/:id/start-progress` | JWT + policy | partner, platform, system admin | update:support-tickets |  | [startProgress](../src/interface/http/support-ticket.controller.ts#L271) |
| `PATCH /support-tickets/:id/resolve` | JWT + policy | partner, platform, system admin | update:support-tickets |  | [resolveTicket](../src/interface/http/support-ticket.controller.ts#L281) |
| `PATCH /support-tickets/:id/close` | JWT + policy | system admin, platform | update:support-tickets |  | [closeTicket](../src/interface/http/support-ticket.controller.ts#L291) |
| `PATCH /support-tickets/:id/reopen` | JWT + policy | user, partner, platform, system admin |  |  | [reopenTicket](../src/interface/http/support-ticket.controller.ts#L301) |
| `PATCH /support-tickets/:id/priority` | JWT + policy | system admin, platform | update:support-tickets | Body UpdateTicketPriorityDto | [updatePriority](../src/interface/http/support-ticket.controller.ts#L310) |
| `PATCH /support-tickets/:id` | JWT + policy | user, partner, platform, system admin |  | Body UpdateSupportTicketDto | [updateTicketDetails](../src/interface/http/support-ticket.controller.ts#L321) |
| `DELETE /support-tickets/:id` | JWT + policy | system admin | delete:support-tickets |  | [deleteTicket](../src/interface/http/support-ticket.controller.ts#L334) |

## CallRequest

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /call-requests` | JWT + policy | user, system admin |  | Body CreateCallRequestDto | [create](../src/interface/http/call-request.controller.ts#L103) |
| `GET /call-requests` | JWT + policy | system admin, platform |  | Query GetCallRequestsQueryDto | [findAll](../src/interface/http/call-request.controller.ts#L116) |
| `GET /call-requests/:id` | JWT + policy | user, partner, system admin |  |  | [findById](../src/interface/http/call-request.controller.ts#L134) |
| `DELETE /call-requests/:id` | JWT + policy | user, system admin |  | Body CancelCallDto | [cancel](../src/interface/http/call-request.controller.ts#L146) |
| `POST /call-requests/:id/assign` | JWT + policy | system admin, platform |  | Body AssignProviderDto | [assign](../src/interface/http/call-request.controller.ts#L164) |
| `POST /call-requests/:id/schedule` | JWT + policy | partner, system admin, platform |  | Body ScheduleCallDto | [schedule](../src/interface/http/call-request.controller.ts#L191) |
| `POST /call-requests/:id/reschedule` | JWT + policy | user, partner, system admin |  | Body RescheduleCallDto | [reschedule](../src/interface/http/call-request.controller.ts#L211) |
| `PATCH /call-requests/:id/call-link` | JWT + policy | partner, system admin |  | Body UpdateCallLinkDto | [updateLink](../src/interface/http/call-request.controller.ts#L231) |
| `POST /call-requests/:id/start` | JWT + policy | partner, system admin |  |  | [start](../src/interface/http/call-request.controller.ts#L248) |
| `POST /call-requests/:id/end` | JWT + policy | partner, system admin |  | Body EndCallDto | [end](../src/interface/http/call-request.controller.ts#L261) |
| `POST /call-requests/:id/no-show` | JWT + policy | partner, system admin |  |  | [noShow](../src/interface/http/call-request.controller.ts#L281) |
| `GET /call-requests/subscriber/:subscriberId` | JWT + policy | user, system admin |  | Query.offset String, Query.limit String | [findBySubscriber](../src/interface/http/call-request.controller.ts#L298) |
| `GET /call-requests/subscriber/:subscriberId/minutes` | JWT + policy | user, system admin |  | Query.endDate String, Query.startDate String | [getMinutesSummary](../src/interface/http/call-request.controller.ts#L315) |
| `GET /call-requests/provider/:providerId` | JWT + policy | partner, system admin |  | Query.offset String, Query.limit String | [findByProvider](../src/interface/http/call-request.controller.ts#L337) |
| `GET /call-requests/provider/:providerId/upcoming` | JWT + policy | partner, system admin |  | Query.limit String | [findUpcoming](../src/interface/http/call-request.controller.ts#L354) |
| `GET /call-requests/provider/:providerId/availability` | JWT + policy | partner, system admin, platform |  | Query.durationMinutes String, Query.scheduledAt String | [checkAvailability](../src/interface/http/call-request.controller.ts#L370) |
| `GET /call-requests/admin/overdue` | JWT + policy | system admin, platform |  |  | [findOverdue](../src/interface/http/call-request.controller.ts#L400) |
| `GET /call-requests/admin/scheduled` | JWT + policy | system admin, platform |  | Query.providerId String, Query.endDate String, Query.startDate String | [findScheduled](../src/interface/http/call-request.controller.ts#L410) |

## Routing

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `POST /admin/routing/rules` | JWT only |  |  | Body Object | [createRule](../src/interface/http/routing.controller.ts#L71) |
| `GET /admin/routing/rules` | JWT only |  |  | Query.offset String, Query.limit String, Query.search String, Query.isActive String, Query.requestType String | [getRules](../src/interface/http/routing.controller.ts#L83) |
| `GET /admin/routing/rules/:id` | JWT only |  |  |  | [getRuleById](../src/interface/http/routing.controller.ts#L112) |
| `PUT /admin/routing/rules/:id` | JWT only |  |  | Body Object | [updateRule](../src/interface/http/routing.controller.ts#L123) |
| `DELETE /admin/routing/rules/:id` | JWT only |  |  |  | [deleteRule](../src/interface/http/routing.controller.ts#L135) |
| `PATCH /admin/routing/rules/:id/activate` | JWT only |  |  |  | [activateRule](../src/interface/http/routing.controller.ts#L147) |
| `PATCH /admin/routing/rules/:id/deactivate` | JWT only |  |  |  | [deactivateRule](../src/interface/http/routing.controller.ts#L159) |
| `POST /admin/routing/rules/test` | JWT only |  |  | Body Object | [testRule](../src/interface/http/routing.controller.ts#L175) |
| `POST /admin/routing/auto-assign` | JWT only |  |  | Body Object | [autoAssign](../src/interface/http/routing.controller.ts#L194) |
| `POST /admin/routing/reassign` | JWT only |  |  | Body Object | [reassign](../src/interface/http/routing.controller.ts#L203) |
| `GET /admin/routing/providers/workload` | JWT only |  |  |  | [getWorkload](../src/interface/http/routing.controller.ts#L216) |
| `GET /admin/routing/stats` | JWT only |  |  |  | [getStats](../src/interface/http/routing.controller.ts#L228) |
| `GET /admin/routing/reference/request-types` | JWT only |  |  |  | [getRequestTypes](../src/interface/http/routing.controller.ts#L243) |
| `GET /admin/routing/reference/strategies` | JWT only |  |  |  | [getStrategies](../src/interface/http/routing.controller.ts#L256) |

## Reports

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /reports` | JWT + policy | system_admin, platform_admin, manager | read:reports | Query.orderDirection String, Query.orderBy String, Query.offset String, Query.limit String, Query.generatedBefore String, Query.generatedAfter String, Query.generatedBy String, Query.status String, Query.reportType String | [list](../src/interface/http/reports.controller.ts#L82) |
| `GET /reports/:id` | JWT + policy | system_admin, platform_admin, manager | read:reports |  | [findOne](../src/interface/http/reports.controller.ts#L114) |
| `DELETE /reports/:id` | JWT + policy | system_admin, platform_admin | delete:reports |  | [remove](../src/interface/http/reports.controller.ts#L124) |
| `GET /reports/statistics/summary` | JWT + policy | system_admin, platform_admin, manager | read:reports |  | [getStatistics](../src/interface/http/reports.controller.ts#L135) |
| `POST /reports/generate/financial` | JWT + policy | system_admin, platform_admin, finance_admin | create:reports | Body Object | [generateFinancial](../src/interface/http/reports.controller.ts#L149) |
| `POST /reports/generate/operational` | JWT + policy | system_admin, platform_admin, manager | create:reports | Body Object | [generateOperational](../src/interface/http/reports.controller.ts#L180) |
| `POST /reports/generate/performance` | JWT + policy | system_admin, platform_admin, manager | create:reports | Body Object | [generatePerformance](../src/interface/http/reports.controller.ts#L211) |
| `POST /reports/generate/compliance` | JWT + policy | system_admin, platform_admin, compliance_officer | create:reports | Body Object | [generateCompliance](../src/interface/http/reports.controller.ts#L242) |
| `POST /analytics/metrics` | JWT + policy | system_admin, platform_admin, service | create:analytics | Body Object | [record](../src/interface/http/reports.controller.ts#L295) |
| `POST /analytics/metrics/batch` | JWT + policy | system_admin, platform_admin, service | create:analytics | Body Object | [recordBatch](../src/interface/http/reports.controller.ts#L306) |
| `GET /analytics/metrics` | JWT + policy | system_admin, platform_admin, manager | read:analytics | Query.offset String, Query.limit String, Query.endDate String, Query.startDate String, Query.metricType String, Query.metricName String | [query](../src/interface/http/reports.controller.ts#L321) |
| `GET /analytics/metrics/names` | JWT + policy | system_admin, platform_admin, manager | read:analytics |  | [getMetricNames](../src/interface/http/reports.controller.ts#L347) |
| `GET /analytics/metrics/:metricName/summary` | JWT + policy | system_admin, platform_admin, manager | read:analytics |  | [getSummary](../src/interface/http/reports.controller.ts#L358) |
| `POST /analytics/metrics/aggregate` | JWT + policy | system_admin, platform_admin, manager | read:analytics | Body Object | [aggregate](../src/interface/http/reports.controller.ts#L372) |
| `POST /analytics/metrics/timeseries` | JWT + policy | system_admin, platform_admin, manager | read:analytics | Body Object | [timeSeries](../src/interface/http/reports.controller.ts#L382) |
| `DELETE /analytics/metrics/cleanup` | JWT + policy | system_admin | delete:analytics | Query.olderThanDays String | [cleanup](../src/interface/http/reports.controller.ts#L396) |
| `GET /dashboard/admin/summary` | JWT + policy | system_admin, platform_admin, manager | read:dashboard |  | [getAdminSummary](../src/interface/http/reports.controller.ts#L420) |
| `GET /dashboard/provider/summary` | JWT + policy | provider, provider_admin | read:dashboard | Query.providerId String | [getProviderSummary](../src/interface/http/reports.controller.ts#L459) |

## Specialization

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /specializations` | Public |  |  | Query.offset String, Query.limit String, Query.searchTerm String, Query.isActive String, Query.category String | [findAll](../src/interface/http/specialization.controller.ts#L67) |
| `GET /specializations/categories` | Public |  |  |  | [getCategories](../src/interface/http/specialization.controller.ts#L102) |
| `GET /specializations/active` | Public |  |  |  | [findActive](../src/interface/http/specialization.controller.ts#L109) |
| `GET /specializations/category/:category` | Public |  |  |  | [findByCategory](../src/interface/http/specialization.controller.ts#L123) |
| `GET /specializations/:id` | Public |  |  |  | [findOne](../src/interface/http/specialization.controller.ts#L141) |
| `POST /specializations` | JWT + policy | admin | specializations:create | Body Object | [create](../src/interface/http/specialization.controller.ts#L162) |
| `PUT /specializations/:id` | JWT + policy | admin | specializations:update | Body Object | [update](../src/interface/http/specialization.controller.ts#L180) |
| `DELETE /specializations/:id` | JWT + policy | admin | specializations:delete |  | [remove](../src/interface/http/specialization.controller.ts#L200) |
| `PUT /specializations/:id/activate` | JWT + policy | admin | specializations:update |  | [activate](../src/interface/http/specialization.controller.ts#L208) |
| `PUT /specializations/:id/deactivate` | JWT + policy | admin | specializations:update |  | [deactivate](../src/interface/http/specialization.controller.ts#L219) |
| `GET /provider-specializations` | Public |  |  | Query.offset String, Query.limit String, Query.minExperienceYears String, Query.isCertified String, Query.specializationId String, Query.providerId String | [findAll](../src/interface/http/specialization.controller.ts#L250) |
| `GET /provider-specializations/provider/:providerId` | Public |  |  |  | [findByProvider](../src/interface/http/specialization.controller.ts#L291) |
| `GET /provider-specializations/provider/:providerId/expertise` | Public |  |  |  | [getProviderExpertise](../src/interface/http/specialization.controller.ts#L309) |
| `GET /provider-specializations/provider/:providerId/certified` | Public |  |  |  | [findCertifiedByProvider](../src/interface/http/specialization.controller.ts#L328) |
| `GET /provider-specializations/specialization/:specializationId/top-providers` | Public |  |  | Query.limit String | [findTopProviders](../src/interface/http/specialization.controller.ts#L346) |
| `GET /provider-specializations/specialization/:specializationId/count` | Public |  |  |  | [countProviders](../src/interface/http/specialization.controller.ts#L369) |
| `GET /provider-specializations/:id` | Public |  |  |  | [findOne](../src/interface/http/specialization.controller.ts#L379) |
| `POST /provider-specializations` | JWT + policy | provider, admin | provider-specializations:create | Body Object | [create](../src/interface/http/specialization.controller.ts#L401) |
| `PUT /provider-specializations/:id` | JWT + policy | provider, admin | provider-specializations:update | Body Object | [update](../src/interface/http/specialization.controller.ts#L417) |
| `DELETE /provider-specializations/:id` | JWT + policy | provider, admin | provider-specializations:delete |  | [remove](../src/interface/http/specialization.controller.ts#L436) |
| `POST /provider-specializations/:id/certification` | JWT + policy | provider, admin | provider-specializations:update | Body Object | [addCertification](../src/interface/http/specialization.controller.ts#L444) |
| `DELETE /provider-specializations/:id/certification/:certificationName` | JWT + policy | provider, admin | provider-specializations:update |  | [removeCertification](../src/interface/http/specialization.controller.ts#L470) |
| `POST /provider-specializations/record-case-result` | JWT + policy | system, admin | provider-specializations:record-case | Body Object | [recordCase](../src/interface/http/specialization.controller.ts#L493) |

## Document

| Method and path | Guard | Roles | Permissions | Body and query | Handler |
|---|---|---|---|---|---|
| `GET /documents/storage/status` | JWT + policy | admin |  |  | [getStorageStatus](../src/interface/http/document.controller.ts#L65) |
| `POST /documents/upload` | JWT only |  |  | Body.description String, Body.category String, Body.requestId String, Body.requestType String | [upload](../src/interface/http/document.controller.ts#L75) |
| `POST /documents/upload/:requestType/:requestId` | JWT only |  |  | Body.description String, Body.category String | [uploadToRequest](../src/interface/http/document.controller.ts#L133) |
| `GET /documents` | JWT only |  |  | Query.offset String, Query.limit String, Query.searchTerm String, Query.supportTicketId String, Query.litigationCaseId String, Query.serviceRequestId String, Query.legalOpinionId String, Query.consultationId String, Query.isVerified String, Query.verificationStatus String, Query.category String, Query.uploadedBy String | [findAll](../src/interface/http/document.controller.ts#L197) |
| `GET /documents/pending-verification` | JWT + policy | admin, verifier |  | Query.limit String | [getPendingVerification](../src/interface/http/document.controller.ts#L247) |
| `GET /documents/request/:requestType/:requestId` | JWT only |  |  |  | [getByRequest](../src/interface/http/document.controller.ts#L269) |
| `GET /documents/:id` | JWT only |  |  |  | [findOne](../src/interface/http/document.controller.ts#L293) |
| `GET /documents/:id/signed-url` | JWT only |  |  | Query.expiresIn String | [getSignedUrl](../src/interface/http/document.controller.ts#L316) |
| `GET /documents/:id/statistics` | JWT only |  |  |  | [getStatistics](../src/interface/http/document.controller.ts#L329) |
| `PUT /documents/:id/verify` | JWT + policy | admin, verifier | documents:verify | Body.notes String | [verify](../src/interface/http/document.controller.ts#L338) |
| `PUT /documents/:id/reject` | JWT + policy | admin, verifier | documents:verify | Body.reason String | [reject](../src/interface/http/document.controller.ts#L361) |
| `PUT /documents/verify/bulk` | JWT + policy | admin, verifier | documents:verify | Body.notes String, Body.documentIds Array | [verifyBulk](../src/interface/http/document.controller.ts#L389) |
| `DELETE /documents/:id` | JWT + policy |  | documents:delete | Query.hardDelete String | [remove](../src/interface/http/document.controller.ts#L417) |
| `DELETE /documents/request/:requestType/:requestId` | JWT + policy |  | documents:delete | Query.hardDelete String | [removeByRequest](../src/interface/http/document.controller.ts#L432) |
| `PUT /documents/:id/restore` | JWT + policy | admin | documents:restore |  | [restore](../src/interface/http/document.controller.ts#L450) |
