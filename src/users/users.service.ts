import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { profileSelect } from '../auth/auth.service';
import {
  StorageService,
  UploadedImageFile,
} from '../common/upload/storage.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

/** Avatars use the same 5 MB jpg/png/webp limit as other image uploads. */
export const MAX_AVATAR_FILE_SIZE = 5 * 1024 * 1024;

/** Cloudinary folder for one user's avatar (outside any classroom folder). */
export function buildAvatarFolder(userId: string): string {
  return `kelasku/users/${userId}/avatar`;
}

/** The shared profile plus the fields the user may edit themselves. */
export const userProfileSelect = {
  ...profileSelect,
  name: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('User not found');

    // Only fields the client sent are written, so a partial update cannot wipe
    // the other one. `avatarUrl: null` is a deliberate clear.
    const data: Prisma.UserUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.avatarUrl !== undefined) data.avatarUrl = dto.avatarUrl;

    return this.prisma.user.update({
      where: { id: userId },
      data,
      select: userProfileSelect,
    });
  }

  /**
   * F-AUTH-4: uploads the avatar to Cloudinary, then stores its URL on the
   * user. A failed DB write removes the freshly uploaded asset.
   */
  async uploadAvatar(userId: string, file: UploadedImageFile) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('User not found');

    const stored = await this.storage.uploadImage(
      file,
      buildAvatarFolder(userId),
    );
    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data: { avatarUrl: stored.url },
        select: userProfileSelect,
      });
    } catch (error) {
      await this.removeUploadedAvatar(stored.publicId);
      throw error;
    }
  }

  /** Best-effort cleanup: a failed delete is logged, never masking the DB error. */
  private async removeUploadedAvatar(publicId: string): Promise<void> {
    try {
      await this.storage.deleteImage(publicId);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`Avatar cleanup failed: ${reason}`);
    }
  }
}
