import { ForbiddenException } from '@nestjs/common';
import { ApplicationSessions } from './application-sessions';
import { digest } from './session.config';

describe('Account release transitions', () => {
  it.each([true, false])(
    'consumes an outstanding transaction but refuses a paused callback (enrollment=%s)',
    async (enroll) => {
      const input = { state: 'state', browser: 'browser', code: 'code' };
      const updateManyAndReturn = jest
        .fn<
          Promise<{ browserHash: string }[]>,
          [{ data: { consumedAt: Date } }]
        >()
        .mockResolvedValue([
          { browserHash: digest(enroll ? 'enroll:browser' : 'browser') },
        ]);
      const exchange = jest.fn(),
        authorize = jest.fn();
      const service = new ApplicationSessions(
        { loginTransaction: { updateManyAndReturn } } as never,
        { exchange, authorize } as never,
        {
          tenant: { issuer: 'https://example.invalid/' },
          clientId: 'client',
        } as never,
        {
          accounts: {
            login: enroll,
            registration: false,
            devices: false,
            profile: false,
          },
        },
        {} as never,
      );
      await expect(service.begin(enroll)).rejects.toThrow(ForbiddenException);
      expect(authorize).not.toHaveBeenCalled();
      await expect(service.complete(input)).rejects.toThrow(ForbiddenException);
      expect(updateManyAndReturn).toHaveBeenCalledTimes(1);
      expect(
        updateManyAndReturn.mock.calls[0][0].data.consumedAt,
      ).toBeInstanceOf(Date);
      expect(exchange).not.toHaveBeenCalled();
    },
  );
});
