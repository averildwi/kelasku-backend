import { DevicePlatform } from '../../generated/prisma/client';
import { MessageResponse } from '../common/interceptors/transform.interceptor';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { RegisterDeviceDto } from './dto/register-device.dto';

describe('DevicesController', () => {
  let devicesService: {
    register: jest.Mock;
    remove: jest.Mock;
  };
  let controller: DevicesController;

  beforeEach(() => {
    devicesService = {
      register: jest.fn(),
      remove: jest.fn(),
    };
    controller = new DevicesController(
      devicesService as unknown as DevicesService,
    );
  });

  describe('DevicesController.register', () => {
    it('delegates to the service and returns the registered device', async () => {
      const dto: RegisterDeviceDto = {
        token: 'token-1',
        platform: DevicePlatform.ANDROID,
      };
      const device = {
        id: 'device-1',
        token: 'token-1',
        platform: DevicePlatform.ANDROID,
        lastSeenAt: new Date('2026-01-01T00:00:00.000Z'),
      };
      devicesService.register.mockResolvedValue(device);

      const result = await controller.register('user-1', dto);

      expect(devicesService.register).toHaveBeenCalledWith('user-1', dto);
      expect(result).toBe(device);
      expect(result).not.toBeInstanceOf(MessageResponse);
    });
  });

  describe('DevicesController.remove', () => {
    it('delegates to the service and returns the removed message', async () => {
      devicesService.remove.mockResolvedValue(undefined);

      const result = await controller.remove('user-1', 'device-1');

      expect(devicesService.remove).toHaveBeenCalledWith('user-1', 'device-1');
      expect(result).toBeInstanceOf(MessageResponse);
      expect(result).toEqual(new MessageResponse(null, 'Device removed'));
    });
  });
});
