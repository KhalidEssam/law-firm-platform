import {
  Inject,
  Injectable,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  requireActiveActor,
  type AuthorizationActor as Actor,
} from '../../auth/authorization-actor';
import {
  DocumentCategory,
  DocumentVerificationStatus,
} from '../../../domain/document/value-objects/document.vo';
import {
  DOCUMENT_REPOSITORY,
  type IDocumentRepository,
} from '../../../domain/document/ports/document.repository';
import { metadata } from '../private-file';
import { DocumentAccessPolicy as Policy } from '../document-access.policy';
function page(
  value: string | undefined,
  defaultValue: number,
  min: number,
  max: number,
) {
  if (value === undefined) return defaultValue;
  if (
    !/^(0|[1-9]\d*)$/.test(value) ||
    Number(value) < min ||
    Number(value) > max
  )
    throw new BadRequestException();
  return Number(value);
}
@Injectable()
export class ListDocumentsUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY)
    private readonly repository: IDocumentRepository,
  ) {}
  async execute(
    actor: Actor,
    query: Record<string, string | undefined>,
    queue = false,
  ) {
    requireActiveActor(actor);
    if (Object.values(query).some((v) => typeof v !== 'string'))
      throw new BadRequestException();
    const {
      uploadedBy,
      category,
      verificationStatus,
      isVerified,
      searchTerm,
      limit: take,
      offset: skip,
      ...extra
    } = query;
    if (Policy.parent(extra))
      throw new ForbiddenException('Use the parent document endpoint');
    if (uploadedBy !== undefined) Policy.id(uploadedBy);
    if (
      (category !== undefined &&
        !Object.values(DocumentCategory).some((c) => c === category)) ||
      (verificationStatus !== undefined &&
        !Object.values(DocumentVerificationStatus).some(
          (s) => s === verificationStatus,
        )) ||
      (isVerified !== undefined && !['true', 'false'].includes(isVerified)) ||
      (searchTerm?.length ?? 0) > 200 ||
      (queue &&
        [uploadedBy, category, verificationStatus, isVerified, searchTerm].some(
          (v) => v !== undefined,
        ))
    )
      throw new BadRequestException();
    const limit = page(take, 50, 1, 100),
      offset = page(skip, 0, 0, 100000);
    const { rows, total } = await this.repository.list(
      actor,
      {
        uploadedBy,
        category,
        verificationStatus,
        searchTerm,
        isVerified:
          isVerified === undefined ? undefined : isVerified === 'true',
        limit,
        offset,
      },
      queue,
    );
    await this.repository.audit(actor, actor.userId, 'metadata_viewed');
    return { data: rows.map(metadata), total, limit, offset };
  }
}
