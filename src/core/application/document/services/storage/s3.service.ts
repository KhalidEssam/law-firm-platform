import { Injectable } from '@nestjs/common';
// Deliberately unavailable until a private, version-aware adapter is verified.
@Injectable()
export class S3StorageService {
  isConfigured() {
    return false;
  }
}
