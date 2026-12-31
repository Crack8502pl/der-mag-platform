// tests/unit/controllers/BrigadeController.test.ts
import { Request, Response } from 'express';
import { BrigadeController } from '../../../src/controllers/BrigadeController';
import { BrigadeMemberValidationError } from '../../../src/services/BrigadeService';

const mockUpdateMember = jest.fn();

jest.mock('../../../src/config/database', () => ({
  AppDataSource: { getRepository: jest.fn() },
}));

jest.mock('../../../src/services/BrigadeService', () => {
  const actual = jest.requireActual('../../../src/services/BrigadeService');
  return {
    ...actual,
    BrigadeService: jest.fn().mockImplementation(() => ({
      updateMember: (...args: unknown[]) => mockUpdateMember(...args),
    })),
  };
});

const makeResponse = () => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res) as unknown as Response['status'];
  res.json = jest.fn().mockReturnValue(res) as unknown as Response['json'];
  return res as Response & { status: jest.Mock; json: jest.Mock };
};

const makeRequest = (body: object) =>
  ({ params: { brigadeId: '1', memberId: '10' }, body, userId: 7 } as unknown as Request);

describe('BrigadeController.updateMember', () => {
  let controller: BrigadeController;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    controller = new BrigadeController();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('zwraca 400 z polskim komunikatem przy próbie zmiany brygady', async () => {
    mockUpdateMember.mockRejectedValue(
      new BrigadeMemberValidationError('Nie można zmienić brygady członkostwa. Usuń członka i dodaj go ponownie do wybranej brygady.')
    );
    const res = makeResponse();

    await controller.updateMember(makeRequest({ brigadeId: 2 }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: expect.stringContaining('Nie można zmienić brygady członkostwa'),
    });
  });

  it('zwykła edycja (np. aktywność) zwraca 200', async () => {
    mockUpdateMember.mockResolvedValue({ id: 10, active: false });
    const res = makeResponse();

    await controller.updateMember(makeRequest({ active: false }), res);

    expect(res.status).not.toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });
});
