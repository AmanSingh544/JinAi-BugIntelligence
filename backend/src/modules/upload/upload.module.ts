import { Module } from '@nestjs/common';
import { UploadController } from './upload.controller';

// Files under ./uploads are not served publicly. Screenshots are streamed by
// BugsController after JWT + project-membership checks.
@Module({
  controllers: [UploadController],
})
export class UploadModule {}
