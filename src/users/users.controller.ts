import {
  Body,
  Controller,
  FileTypeValidator,
  MaxFileSizeValidator,
  ParseFilePipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { MessageResponse } from '../common/interceptors/transform.interceptor';
import type { UploadedImageFile } from '../common/upload/storage.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { MAX_AVATAR_FILE_SIZE, UsersService } from './users.service';

const IMAGE_TYPE_PATTERN = /^image\/(jpeg|png|webp)$/;
const AVATAR_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('Users')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Patch('me')
  @ApiOperation({ summary: '[AUTH] Update my profile' })
  async updateMe(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProfileDto,
  ) {
    return new MessageResponse(
      await this.usersService.updateProfile(userId, dto),
      'Profile updated',
    );
  }

  @Post('me/avatar')
  @Throttle(AVATAR_THROTTLE)
  @UseInterceptors(FileInterceptor('avatar'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['avatar'],
      properties: {
        avatar: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({
    summary: '[AUTH] Upload my avatar',
    description:
      'One jpg/png/webp image of at most 5 MB in the `avatar` field. Returns the updated profile including avatarUrl.',
  })
  async uploadAvatar(
    @CurrentUser('id') userId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: MAX_AVATAR_FILE_SIZE }),
          new FileTypeValidator({ fileType: IMAGE_TYPE_PATTERN }),
        ],
      }),
    )
    avatar: UploadedImageFile,
  ) {
    return new MessageResponse(
      await this.usersService.uploadAvatar(userId, avatar),
      'Avatar updated',
    );
  }
}
