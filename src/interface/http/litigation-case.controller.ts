import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiBadRequestResponse,
} from '@nestjs/swagger';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
import * as dto from '../../core/application/litigation-case/litigation.dtos';
import * as cases from '../../core/application/litigation-case/use-cases/litigation-case.use-cases';

@ApiTags('Litigation Cases')
@ApiBearerAuth()
@ApiBadRequestResponse({ description: 'Invalid case input' })
@ApiForbiddenResponse({ description: 'Missing role or permission' })
@ApiNotFoundResponse({ description: 'Case unavailable' })
@ApiConflictResponse({
  description: 'Stale state, invalid transition or missing settlement evidence',
})
@LocalGrants(true)
@Controller('litigation-cases')
export class LitigationCaseController {
  constructor(
    private readonly createCase: cases.CreateLitigationCaseUseCase,
    private readonly updateCase: cases.UpdateLitigationCaseUseCase,
    private readonly getMyCasesUseCase: cases.GetMyCasesUseCase,
    private readonly acceptQuoteUseCase: cases.AcceptQuoteUseCase,
    private readonly cancelCase: cases.CancelCaseUseCase,
    private readonly getMyAssignmentsUseCase: cases.GetProviderCasesUseCase,
    private readonly sendQuoteUseCase: cases.SendQuoteUseCase,
    private readonly listAllUseCase: cases.ListLitigationCasesUseCase,
    private readonly assignProviderUseCase: cases.AssignProviderUseCase,
    private readonly markAsPaidUseCase: cases.MarkAsPaidUseCase,
    private readonly activateCase: cases.ActivateCaseUseCase,
    private readonly closeCase: cases.CloseCaseUseCase,
    private readonly processRefundUseCase: cases.ProcessRefundUseCase,
    private readonly deleteCase: cases.DeleteLitigationCaseUseCase,
    private readonly getStatisticsUseCase: cases.GetLitigationStatisticsUseCase,
    private readonly getByIdUseCase: cases.GetLitigationCaseUseCase,
  ) {}

  @Post()
  @Roles('subscriber')
  @Permissions('case:create')
  @ApiOperation({ summary: 'Create Litigation Case' })
  create(
    @CurrentUser() actor: AuthorizationActor,
    @Body() input: dto.CreateCaseDto,
  ) {
    return this.createCase.execute(actor, input);
  }

  @Put(':id')
  @Roles('subscriber')
  @Permissions('case:update')
  @ApiOperation({ summary: 'Update Litigation Case' })
  update(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.UpdateCaseDto,
  ) {
    return this.updateCase.execute(actor, id, input);
  }

  @Get('my-cases')
  @Roles('subscriber')
  @Permissions('case:read')
  @ApiOperation({ summary: 'Get My Cases' })
  getMyCases(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.CaseQuery,
  ) {
    return this.getMyCasesUseCase.execute(actor, input);
  }

  @Post(':id/accept-quote')
  @HttpCode(200)
  @Roles('subscriber')
  @Permissions('case:update')
  @ApiOperation({ summary: 'Accept Quote' })
  acceptQuote(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.AcceptQuoteDto,
  ) {
    return this.acceptQuoteUseCase.execute(actor, id, input);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Roles('subscriber', 'platform', 'admin')
  // The policy accepts case:update for the owner or case:manage for staff.
  @ApiOperation({ summary: 'Cancel Case' })
  cancel(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.ReasonDto,
  ) {
    return this.cancelCase.execute(actor, id, input);
  }

  @Get('my-assignments')
  @Roles('provider', 'lawyer')
  @Permissions('case:read')
  @ApiOperation({ summary: 'Get Provider Cases' })
  getMyAssignments(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.CaseQuery,
  ) {
    return this.getMyAssignmentsUseCase.execute(actor, input);
  }

  @Post(':id/send-quote')
  @HttpCode(200)
  @Roles('provider', 'lawyer')
  @Permissions('case:update')
  @ApiOperation({ summary: 'Send Quote' })
  sendQuote(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.SendQuoteDto,
  ) {
    return this.sendQuoteUseCase.execute(actor, id, input);
  }

  @Get()
  @Roles('platform', 'admin')
  @Permissions('case:read')
  @ApiOperation({ summary: 'List Litigation Cases' })
  listAll(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.CaseQuery,
  ) {
    return this.listAllUseCase.execute(actor, input);
  }

  @Post(':id/assign')
  @HttpCode(200)
  @Roles('platform', 'admin')
  @Permissions('case:assign')
  @ApiOperation({ summary: 'Assign Provider' })
  assignProvider(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.AssignCaseDto,
  ) {
    return this.assignProviderUseCase.execute(actor, id, input.providerId);
  }

  @Post(':id/mark-as-paid')
  @HttpCode(200)
  @Roles('platform', 'admin')
  @Permissions('case:manage')
  @ApiOperation({ summary: 'Mark As Paid' })
  markAsPaid(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.PaidDto,
  ) {
    return this.markAsPaidUseCase.execute(actor, id, input);
  }

  @Post(':id/activate')
  @HttpCode(200)
  @Roles('platform', 'admin')
  @Permissions('case:manage')
  @ApiOperation({ summary: 'Activate Case' })
  activate(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() _input: dto.EmptyCaseDto,
  ) {
    return this.activateCase.execute(actor, id);
  }

  @Post(':id/close')
  @HttpCode(200)
  @Roles('platform', 'admin')
  @Permissions('case:manage')
  @ApiOperation({ summary: 'Close Case' })
  close(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.ReasonDto,
  ) {
    return this.closeCase.execute(actor, id, input);
  }

  @Post(':id/refund')
  @HttpCode(200)
  @Roles('platform', 'admin')
  @Permissions('case:manage')
  @ApiOperation({ summary: 'Process Refund' })
  processRefund(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.RefundDto,
  ) {
    return this.processRefundUseCase.execute(actor, id, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles('admin', 'system admin')
  @Permissions('case:delete')
  @ApiOperation({ summary: 'Delete Litigation Case' })
  delete(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.deleteCase.execute(actor, id);
  }

  @Get('statistics')
  @Roles('platform', 'admin')
  @Permissions('case:read')
  @ApiOperation({ summary: 'Get Litigation Statistics' })
  getStatistics(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.CaseQuery,
  ) {
    return this.getStatisticsUseCase.execute(actor, input);
  }

  @Get(':id')
  @Roles('subscriber', 'provider', 'lawyer', 'platform', 'admin')
  @Permissions('case:read')
  @ApiOperation({ summary: 'Get Litigation Case' })
  getById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.getByIdUseCase.execute(actor, id);
  }
}
