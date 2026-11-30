import { AppDataSource } from '../../../src/config/database';
import { RailwayService } from '../../../src/services/RailwayService';

jest.mock('../../../src/config/database', () => ({
  AppDataSource: { getRepository: jest.fn() },
}));

describe('RailwayService.validateKilometraz', () => {
  const service = new RailwayService();
  const lineRepo = { findOne: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    (AppDataSource.getRepository as jest.Mock).mockReturnValue(lineRepo);
    lineRepo.findOne.mockResolvedValue({
      code: '91',
      kmFrom: '-0.720',
      kmTo: '258.254',
      kmFromPlk: '-0.500',
      kmToPlk: '257.000',
    });
  });

  it('accepts kilometre values inside the line range, including negative values', async () => {
    await expect(service.validateKilometraz(-0.5, 'LK-091')).resolves.toMatchObject({
      valid: true,
      min: -0.72,
      max: 258.254,
    });
  });

  it('rejects values outside the line range with a readable message', async () => {
    await expect(service.validateKilometraz(300, '91')).resolves.toMatchObject({
      valid: false,
      min: -0.72,
      max: 258.254,
      message: expect.stringContaining('poza zakresem'),
    });
  });

  it('uses the PLK range when requested', async () => {
    await expect(service.validateKilometraz(-0.6, '91', true)).resolves.toMatchObject({
      valid: false,
      min: -0.5,
      max: 257,
    });
  });

  it('rejects an unknown line instead of returning a generic range', async () => {
    lineRepo.findOne.mockResolvedValue(null);

    await expect(service.validateKilometraz(12, '9999')).resolves.toMatchObject({
      valid: false,
      min: null,
      max: null,
      message: expect.stringContaining('Nieznana linia'),
    });
  });
});
