import { Logger, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { UploadedImageFile } from '../common/upload/storage.service';
import { StorageService } from '../common/upload/storage.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildAvatarFolder,
  userProfileSelect,
  UsersService,
} from './users.service';

const AVATAR: UploadedImageFile = {
  buffer: Buffer.from('image'),
  mimetype: 'image/png',
  size: 5,
  originalname: 'avatar.png',
};

describe('UsersService', () => {
  let service: UsersService;
  let prisma: { user: { findUnique: jest.Mock; update: jest.Mock } };
  let storage: { uploadImage: jest.Mock; deleteImage: jest.Mock };

  beforeEach(async () => {
    prisma = { user: { findUnique: jest.fn(), update: jest.fn() } };
    storage = { uploadImage: jest.fn(), deleteImage: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();

    service = moduleRef.get(UsersService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('UsersService.updateProfile', () => {
    it('updates the fields that were sent and returns the profile', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      const profile = {
        id: 'u1',
        name: 'Budi',
        email: 'a@x.com',
        globalRole: 'MURID',
        avatarUrl: 'https://x/y.png',
        emailVerifiedAt: null,
        createdAt: new Date(),
      };
      prisma.user.update.mockResolvedValue(profile);

      await expect(
        service.updateProfile('u1', {
          name: 'Budi',
          avatarUrl: 'https://x/y.png',
        }),
      ).resolves.toEqual(profile);

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { name: 'Budi', avatarUrl: 'https://x/y.png' },
        select: userProfileSelect,
      });
    });

    it('writes only the provided field on a partial update', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      prisma.user.update.mockResolvedValue({ id: 'u1' });

      await service.updateProfile('u1', { name: 'Budi' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { name: 'Budi' },
        select: userProfileSelect,
      });
    });

    it('clears the avatar when null is sent', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      prisma.user.update.mockResolvedValue({ id: 'u1' });

      await service.updateProfile('u1', { avatarUrl: null });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { avatarUrl: null },
        select: userProfileSelect,
      });
    });

    it('throws NotFoundException and writes nothing when the user is gone', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.updateProfile('u1', { name: 'Budi' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('UsersService.uploadAvatar', () => {
    it('uploads to the user folder and saves the returned URL on the profile', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      storage.uploadImage.mockResolvedValue({
        url: 'https://res.cloudinary.com/demo/avatar.png',
        publicId: 'kelasku/users/u1/avatar/pid',
        width: 256,
        height: 256,
      });
      const profile = {
        id: 'u1',
        name: 'Budi',
        email: 'a@x.com',
        globalRole: 'MURID',
        avatarUrl: 'https://res.cloudinary.com/demo/avatar.png',
        emailVerifiedAt: null,
        createdAt: new Date(),
      };
      prisma.user.update.mockResolvedValue(profile);

      await expect(service.uploadAvatar('u1', AVATAR)).resolves.toEqual(
        profile,
      );

      expect(storage.uploadImage).toHaveBeenCalledWith(
        AVATAR,
        buildAvatarFolder('u1'),
      );
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { avatarUrl: 'https://res.cloudinary.com/demo/avatar.png' },
        select: userProfileSelect,
      });
      expect(storage.deleteImage).not.toHaveBeenCalled();
    });

    it('throws NotFoundException before uploading when the user is gone', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.uploadAvatar('u9', AVATAR)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(storage.uploadImage).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('propagates an upload failure without writing the profile', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      storage.uploadImage.mockRejectedValue(new Error('cloudinary down'));

      await expect(service.uploadAvatar('u1', AVATAR)).rejects.toThrow(
        'cloudinary down',
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('deletes the uploaded asset and rethrows when the profile update fails', async () => {
      const loggerSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      storage.uploadImage.mockResolvedValue({
        url: 'https://res.cloudinary.com/demo/avatar.png',
        publicId: 'pid',
        width: 256,
        height: 256,
      });
      const dbError = new Error('db down');
      prisma.user.update.mockRejectedValue(dbError);
      storage.deleteImage.mockRejectedValue(new Error('cleanup down'));

      await expect(service.uploadAvatar('u1', AVATAR)).rejects.toBe(dbError);

      expect(storage.deleteImage).toHaveBeenCalledWith('pid');
      expect(loggerSpy).toHaveBeenCalled();
    });
  });
});
