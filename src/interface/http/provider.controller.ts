import { Controller, Get, Post, Put, Delete, Param } from '@nestjs/common';
import { Allow, Payload, Filters } from './provider-http';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import type { AuthorizationActor as Actor } from '../../core/application/auth/authorization-actor';
import * as D from '../../core/application/provider/provider.dto';
import { ProviderDirectory } from '../../infrastructure/persistence/provider/provider-directory';
import { OrganizationManagement } from '../../infrastructure/persistence/provider/organization-management';
import { ProviderOfferings } from '../../infrastructure/persistence/provider/provider-offerings';
import {
  applicants,
  managers,
  reviewers,
} from '../../core/application/provider/provider-organization.policy';

@LocalGrants(true)
@Controller('provider-profiles')
export class ProviderProfileController {
  constructor(
    private readonly directory: ProviderDirectory,
    private readonly org: OrganizationManagement,
  ) {}
  @Public() @Get(':id') profile(@Param('id') id: string) {
    return this.directory.profile(id);
  }
  @Public() @Get() list(@Filters(D.Page) q: Readonly<D.Page>) {
    return this.directory.profiles(q);
  }
  @Allow(applicants, 'create:provider-profile') @Post() create(
    @CurrentUser() a: Actor,
    @Payload(D.ProfileCreate) d: Readonly<D.ProfileCreate>,
  ) {
    return this.org.register(a, d);
  }
  @Allow(applicants, 'update:provider-profile') @Put(':id') edit(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.ProfileEdit) d: Readonly<D.ProfileEdit>,
  ) {
    return this.org.edit(a, id, d);
  }
  @Allow(applicants, 'delete:provider-profile') @Delete(':id') remove(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Filters(D.Empty) _q: Readonly<D.Empty>,
  ) {
    return this.org.deactivate(a, id);
  }
  @Allow(reviewers, 'approve:provider-profile') @Post(':id/approve') approve(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.Empty) _d: Readonly<D.Empty>,
  ) {
    return this.org.review(a, id, true);
  }
  @Allow(reviewers, 'reject:provider-profile') @Post(':id/reject') reject(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.Empty) _d: Readonly<D.Empty>,
  ) {
    return this.org.review(a, id, false);
  }
}

@LocalGrants(true)
@Controller('provider-users')
export class ProviderUserController {
  constructor(private readonly org: OrganizationManagement) {}
  @Allow(managers, 'read:provider-user') @Get(':id') member(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
  ) {
    return this.org.member(a, id);
  }
  @Allow(managers, 'read:provider-user') @Get('provider/:providerId') list(
    @CurrentUser() a: Actor,
    @Param('providerId') id: string,
    @Filters(D.Page) q: Readonly<D.Page>,
  ) {
    return this.org.team(a, id, q);
  }
  @Allow(managers, 'create:provider-user') @Post() create(
    @CurrentUser() a: Actor,
    @Payload(D.TeamCreate) d: Readonly<D.TeamCreate>,
  ) {
    return this.org.add(a, d);
  }
  @Allow(managers, 'update:provider-user') @Put(':id') edit(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.TeamEdit) d: Readonly<D.TeamEdit>,
  ) {
    return this.org.changeMember(a, id, d);
  }
  @Allow(managers, 'delete:provider-user') @Delete(':id') remove(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Filters(D.Empty) _q: Readonly<D.Empty>,
  ) {
    return this.org.changeMember(a, id);
  }
}

@LocalGrants(true)
@Controller('provider-services')
export class ProviderServiceController {
  constructor(
    private readonly directory: ProviderDirectory,
    private readonly offers: ProviderOfferings,
  ) {}
  @Public() @Get(':id') service(@Param('id') id: string) {
    return this.directory.service(id);
  }
  @Public() @Get('provider/:providerId') list(
    @Param('providerId') id: string,
    @Filters(D.Page) q: Readonly<D.Page>,
  ) {
    return this.directory.services(id, q);
  }
  @Allow(managers, 'create:provider-service') @Post() create(
    @CurrentUser() a: Actor,
    @Payload(D.ServiceCreate) d: Readonly<D.ServiceCreate>,
  ) {
    return this.offers.offer(a, d);
  }
  @Allow(managers, 'update:provider-service') @Put(':id') edit(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.ServiceEdit) d: Readonly<D.ServiceEdit>,
  ) {
    return this.offers.service(a, id, d);
  }
  @Allow(managers, 'delete:provider-service') @Delete(':id') remove(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
  ) {
    return this.offers.service(a, id);
  }
}

@LocalGrants(true)
@Controller('provider-schedules')
export class ProviderScheduleController {
  constructor(
    private readonly directory: ProviderDirectory,
    private readonly offers: ProviderOfferings,
  ) {}
  @Public() @Get(':id') slot(@Param('id') id: string) {
    return this.directory.schedule(id);
  }
  @Public() @Get('provider/:providerId') list(
    @Param('providerId') id: string,
    @Filters(D.DayQuery) q: Readonly<D.DayQuery>,
  ) {
    return this.directory.hours(id, q.dayOfWeek);
  }
  @Allow(managers, 'create:provider-schedule') @Post() create(
    @CurrentUser() a: Actor,
    @Payload(D.ScheduleCreate) d: Readonly<D.ScheduleCreate>,
  ) {
    return this.offers.open(a, d);
  }
  @Allow(managers, 'update:provider-schedule') @Put(':id') edit(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.ScheduleEdit) d: Readonly<D.ScheduleEdit>,
  ) {
    return this.offers.hours(a, id, d);
  }
  @Allow(managers, 'delete:provider-schedule') @Delete(':id') remove(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
  ) {
    return this.offers.hours(a, id);
  }
}
