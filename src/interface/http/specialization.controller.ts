import { Permission } from '../../authorization/catalog';
import { Controller, Get, Post, Put, Delete, Param } from '@nestjs/common';
import { Allow, Payload, Filters } from './provider-http';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import type { AuthorizationActor as Actor } from '../../core/application/auth/authorization-actor';
import * as D from '../../core/application/provider/provider.dto';
import { ProviderDirectory } from '../../infrastructure/persistence/provider/provider-directory';
import { ProviderExpertise } from '../../infrastructure/persistence/provider/provider-expertise';
import {
  managers,
  reviewers,
  editors,
} from '../../core/application/provider/provider-organization.policy';

@LocalGrants(true)
@Controller('specializations')
export class SpecializationController {
  constructor(
    private readonly directory: ProviderDirectory,
    private readonly expertise: ProviderExpertise,
  ) {}
  @Public() @Get() list(@Filters(D.CatalogQuery) q: Readonly<D.CatalogQuery>) {
    return this.directory.catalog(q);
  }
  @Public() @Get('categories') categories() {
    return this.directory.categories();
  }
  @Public() @Get('active') active(@Filters(D.Page) q: Readonly<D.Page>) {
    return this.directory.catalog(q);
  }
  @Public() @Get('category/:category') category(
    @Param('category') category: string,
    @Filters(D.Page) q: Readonly<D.Page>,
  ) {
    return this.directory.catalog({ ...q, category });
  }
  @Public() @Get(':id') detail(@Param('id') id: string) {
    return this.directory.specialization(id);
  }
  @Allow(editors, Permission.SPECIALIZATIONS_CREATE) @Post() create(
    @CurrentUser() a: Actor,
    @Payload(D.CatalogCreate) d: Readonly<D.CatalogCreate>,
  ) {
    return this.expertise.create(a, d);
  }
  @Allow(editors, Permission.SPECIALIZATIONS_UPDATE) @Put(':id') edit(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.CatalogEdit) d: Readonly<D.CatalogEdit>,
  ) {
    return this.expertise.catalog(a, id, d);
  }
  @Allow(editors, Permission.SPECIALIZATIONS_DELETE) @Delete(':id') remove(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
  ) {
    return this.expertise.catalog(a, id);
  }
  @Allow(editors, Permission.SPECIALIZATIONS_UPDATE)
  @Put(':id/activate')
  activate(@CurrentUser() a: Actor, @Param('id') id: string) {
    return this.expertise.catalog(a, id, true);
  }
  @Allow(editors, Permission.SPECIALIZATIONS_UPDATE)
  @Put(':id/deactivate')
  deactivate(@CurrentUser() a: Actor, @Param('id') id: string) {
    return this.expertise.catalog(a, id, false);
  }
}

@LocalGrants(true)
@Controller('provider-specializations')
export class ProviderSpecializationController {
  constructor(
    private readonly directory: ProviderDirectory,
    private readonly expertise: ProviderExpertise,
  ) {}
  @Public() @Get() list(
    @Filters(D.ExpertiseQuery) q: Readonly<D.ExpertiseQuery>,
  ) {
    return this.directory.list(q);
  }
  @Public() @Get('provider/:providerId') byProvider(
    @Param('providerId') providerId: string,
    @Filters(D.Page) q: Readonly<D.Page>,
  ) {
    return this.directory.list({ ...q, providerId });
  }
  @Public() @Get('provider/:providerId/expertise') details(
    @Param('providerId') providerId: string,
    @Filters(D.Page) q: Readonly<D.Page>,
  ) {
    return this.directory.list({ ...q, providerId });
  }
  @Public() @Get('provider/:providerId/certified') certified(
    @Param('providerId') providerId: string,
    @Filters(D.Page) q: Readonly<D.Page>,
  ) {
    return this.directory.list({ ...q, providerId, isCertified: 'true' });
  }
  @Public() @Get('specialization/:specializationId/top-providers') top(
    @Param('specializationId') specializationId: string,
    @Filters(D.Page) q: Readonly<D.Page>,
  ) {
    return this.directory.list(
      { ...q, specializationId, isCertified: 'true' },
      undefined,
      true,
    );
  }
  @Public() @Get('specialization/:specializationId/count') count(
    @Param('specializationId') id: string,
  ) {
    return this.directory.count(id);
  }
  @Public() @Get(':id') detail(@Param('id') id: string) {
    return this.directory.expertise(id);
  }
  @Allow(managers, Permission.PROVIDER_SPECIALIZATIONS_CREATE) @Post() create(
    @CurrentUser() a: Actor,
    @Payload(D.ExpertiseCreate) d: Readonly<D.ExpertiseCreate>,
  ) {
    return this.expertise.declare(a, d);
  }
  @Allow(managers, Permission.PROVIDER_SPECIALIZATIONS_UPDATE) @Put(':id') edit(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.ExpertiseEdit) d: Readonly<D.ExpertiseEdit>,
  ) {
    return this.expertise.modify(a, id, d);
  }
  @Allow(managers, Permission.PROVIDER_SPECIALIZATIONS_DELETE)
  @Delete(':id')
  remove(@CurrentUser() a: Actor, @Param('id') id: string) {
    return this.expertise.modify(a, id);
  }
  @Allow(reviewers, Permission.PROVIDER_SPECIALIZATIONS_VERIFY)
  @Post(':id/certification')
  certify(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Payload(D.Credential) d: Readonly<D.Credential>,
  ) {
    return this.expertise.credential(a, id, d);
  }
  @Allow(reviewers, Permission.PROVIDER_SPECIALIZATIONS_VERIFY)
  @Delete(':id/certification/:certificationName')
  revoke(
    @CurrentUser() a: Actor,
    @Param('id') id: string,
    @Param('certificationName') name: string,
  ) {
    return this.expertise.credential(a, id, name);
  }
  @Allow(['system'], Permission.PROVIDER_SPECIALIZATIONS_RECORD_CASE)
  @Post('record-case-result')
  record(
    @CurrentUser() a: Actor,
    @Payload(D.CaseResult) d: Readonly<D.CaseResult>,
  ) {
    return this.expertise.result(a, d.caseId);
  }
}
