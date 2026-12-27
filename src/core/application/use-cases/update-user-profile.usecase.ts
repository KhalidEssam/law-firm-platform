import type {
  IUserRepository,
  UserProfileChanges,
} from '../../domain/user/ports/user.repository';
import { City } from '../../../core/domain/user/value-objects/city.vo';
import { Biography } from '../../../core/domain/user/value-objects/biography.vo';
import { Profession } from '../../../core/domain/user/value-objects/profession.vo';
import { UserPhoto } from '../../../core/domain/user/value-objects/user-photo.vo';
import { UserAgeGroup } from '../../../core/domain/user/value-objects/age-group.vo';
import { Nationality } from '../../../core/domain/user/value-objects/nationality.vo';
import { UserEmploymentSector } from '../../../core/domain/user/value-objects/employment-sector.vo';
import { User } from '../../../core/domain/user/entities/user.entity';
import {
  BadRequestException,
  Injectable,
  Inject,
  NotFoundException,
} from '@nestjs/common';

export interface UpdateUserProfileCommand {
  fullName?: string;
  gender?: string;
  city?: string;
  biography?: string;
  profession?: string;
  photo?: string;
  ageGroup?: string;
  nationality?: string;
  employmentSector?: string;
}

@Injectable()
export class UpdateUserProfileUseCase {
  constructor(
    @Inject('IUserRepository')
    private readonly userRepository: IUserRepository,
  ) {}

  async execute(
    userId: string,
    command: UpdateUserProfileCommand,
  ): Promise<User> {
    const changes = this.toChanges(command);
    const updated = await this.userRepository.updateProfile(userId, changes);
    if (!updated) throw new NotFoundException('User not found');
    return updated;
  }

  private toChanges(command: UpdateUserProfileCommand): UserProfileChanges {
    const changes: UserProfileChanges = {};
    try {
      if (command.fullName !== undefined) changes.fullName = command.fullName;
      if (command.gender !== undefined) changes.gender = command.gender;
      if (command.city !== undefined) changes.city = City.create(command.city);
      if (command.biography !== undefined)
        changes.biography = Biography.create(command.biography);
      if (command.profession !== undefined)
        changes.profession = Profession.create(command.profession);
      if (command.photo !== undefined)
        changes.photo = UserPhoto.create(command.photo);
      if (command.ageGroup !== undefined)
        changes.ageGroup = UserAgeGroup.create(command.ageGroup);
      if (command.nationality !== undefined)
        changes.nationality = Nationality.create(command.nationality);
      if (command.employmentSector !== undefined)
        changes.employmentSector = UserEmploymentSector.create(
          command.employmentSector,
        );
    } catch {
      throw new BadRequestException('Invalid profile field');
    }
    if (!Object.keys(changes).length)
      throw new BadRequestException('Provide at least one profile field');
    return changes;
  }
}
