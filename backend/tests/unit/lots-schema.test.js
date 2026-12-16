import { describe, expect, it } from 'vitest';
import {
  addLotItemBodySchema,
  createLotBodySchema,
  listLotsQuerySchema,
  updateItemBodySchema,
  updateLotBodySchema,
} from '../../src/modules/lots/lots.schema.js';

function carItem(overrides = {}) {
  return {
    itemType: 'CAR',
    description: '2020 Toyota Corolla Sedan',
    chassisNumber: 'JTDBR32E120054321',
    engineCc: 1600,
    condition: 'Good',
    ...overrides,
  };
}

function scrapItem(overrides = {}) {
  return {
    itemType: 'SCRAP',
    description: 'Mixed scrap metal batch',
    materialType: 'Steel',
    estimatedWeight: '1250.50',
    ...overrides,
  };
}

describe('lots.schema', () => {
  describe('createLotBodySchema', () => {
    it('accepts a valid SINGLE lot with 1 CAR item and normalizes optional fields', () => {
      const parsed = createLotBodySchema.parse({
        lotType: 'SINGLE',
        yardId: '1',
        items: [
          carItem({
            photoUrl: '  https://cdn.example.eg/cars/1.jpg  ',
            condition: '   ',
          }),
        ],
      });

      expect(parsed).toEqual({
        lotType: 'SINGLE',
        yardId: '1',
        items: [
          {
            itemType: 'CAR',
            description: '2020 Toyota Corolla Sedan',
            photoUrl: 'https://cdn.example.eg/cars/1.jpg',
            bodyId: null,
            chassisNumber: 'JTDBR32E120054321',
            engineCc: 1600,
            condition: null,
          },
        ],
      });
    });

    it('accepts a valid BULK lot with 2+ CAR items and a valid SCRAP lot with 1+ SCRAP items', () => {
      expect(
        createLotBodySchema.safeParse({
          lotType: 'BULK',
          yardId: '2',
          items: [
            carItem({ chassisNumber: 'CHASSIS-1' }),
            carItem({ chassisNumber: 'CHASSIS-2' }),
          ],
        }).success,
      ).toBe(true);

      expect(
        createLotBodySchema.safeParse({
          lotType: 'SCRAP',
          yardId: '3',
          items: [scrapItem()],
        }).success,
      ).toBe(true);
    });

    it('rejects SINGLE lots with more than 1 item or with SCRAP items', () => {
      expect(
        createLotBodySchema.safeParse({
          lotType: 'SINGLE',
          yardId: '1',
          items: [
            carItem({ chassisNumber: 'C1' }),
            carItem({ chassisNumber: 'C2' }),
          ],
        }).success,
      ).toBe(false);

      expect(
        createLotBodySchema.safeParse({
          lotType: 'SINGLE',
          yardId: '1',
          items: [scrapItem()],
        }).success,
      ).toBe(false);
    });

    it('rejects BULK lots with fewer than 2 items or containing SCRAP items', () => {
      expect(
        createLotBodySchema.safeParse({
          lotType: 'BULK',
          yardId: '1',
          items: [carItem()],
        }).success,
      ).toBe(false);

      expect(
        createLotBodySchema.safeParse({
          lotType: 'BULK',
          yardId: '1',
          items: [carItem(), scrapItem()],
        }).success,
      ).toBe(false);
    });

    it('rejects SCRAP lots containing CAR items', () => {
      expect(
        createLotBodySchema.safeParse({
          lotType: 'SCRAP',
          yardId: '1',
          items: [carItem()],
        }).success,
      ).toBe(false);
    });

    it('rejects case-insensitive duplicate chassis numbers in the same BULK lot', () => {
      const result = createLotBodySchema.safeParse({
        lotType: 'BULK',
        yardId: '1',
        items: [
          carItem({ chassisNumber: 'VIN-ABC-123' }),
          carItem({ chassisNumber: 'vin-abc-123' }),
        ],
      });

      expect(result.success).toBe(false);
    });

    it.each([
      'http://example.com/photo.jpg',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'ftp://example.com/photo.jpg',
      'https://example.com/bad url.jpg',
      'not-a-url',
    ])('rejects non-HTTPS or malformed photoUrl: %s', (photoUrl) => {
      expect(
        createLotBodySchema.safeParse({
          lotType: 'SINGLE',
          yardId: '1',
          items: [carItem({ photoUrl })],
        }).success,
      ).toBe(false);
    });

    it.each(['0', '0.00', '-10', '1.001', '10000000000', '1e5', 'abc', NaN])(
      'rejects invalid scrap estimatedWeight: %s',
      (estimatedWeight) => {
        expect(
          addLotItemBodySchema.safeParse(scrapItem({ estimatedWeight }))
            .success,
        ).toBe(false);
      },
    );

    it.each(['0.01', '1250.5', '9999999999.99', 500])(
      'accepts valid scrap estimatedWeight: %s',
      (estimatedWeight) => {
        expect(
          addLotItemBodySchema.safeParse(scrapItem({ estimatedWeight }))
            .success,
        ).toBe(true);
      },
    );

    it.each([0, -1, 1600.5, 2147483648])(
      'rejects invalid car engineCc: %s',
      (engineCc) => {
        expect(
          addLotItemBodySchema.safeParse(carItem({ engineCc })).success,
        ).toBe(false);
      },
    );

    it('rejects client-controlled lotStatus or itemStatus fields', () => {
      expect(
        createLotBodySchema.safeParse({
          lotType: 'SINGLE',
          lotStatus: 'SOLD',
          yardId: '1',
          items: [carItem()],
        }).success,
      ).toBe(false);

      expect(
        addLotItemBodySchema.safeParse(carItem({ itemStatus: 'RELEASED' }))
          .success,
      ).toBe(false);
    });
  });

  describe('updateLotBodySchema', () => {
    it('accepts yardId and rejects immutable lot fields', () => {
      expect(updateLotBodySchema.parse({ yardId: '5' })).toEqual({
        yardId: '5',
      });
      expect(
        updateLotBodySchema.safeParse({ yardId: '5', lotType: 'BULK' }).success,
      ).toBe(false);
      expect(updateLotBodySchema.safeParse({}).success).toBe(false);
    });
  });

  describe('updateItemBodySchema', () => {
    it('rejects empty bodies and mixed CAR + SCRAP fields', () => {
      expect(updateItemBodySchema.safeParse({}).success).toBe(false);
      expect(
        updateItemBodySchema.safeParse({
          engineCc: 2000,
          materialType: 'Copper',
        }).success,
      ).toBe(false);
    });

    it('rejects immutable fields itemType, itemStatus, lotId, and yardId', () => {
      for (const field of [
        { itemType: 'SCRAP' },
        { itemStatus: 'RELEASED' },
        { lotId: '2' },
        { yardId: '2' },
      ]) {
        expect(
          updateItemBodySchema.safeParse({
            description: 'Updated',
            ...field,
          }).success,
        ).toBe(false);
      }
    });

    it('distinguishes omitted nullable fields from explicit null clears', () => {
      const omitted = updateItemBodySchema.parse({ description: 'Updated' });
      expect(omitted.photoUrl).toBeUndefined();
      expect(omitted.bodyId).toBeUndefined();
      expect(omitted.engineCc).toBeUndefined();
      expect(omitted.condition).toBeUndefined();

      const cleared = updateItemBodySchema.parse({
        photoUrl: '',
        bodyId: null,
        engineCc: null,
        condition: '   ',
      });
      expect(cleared).toEqual({
        photoUrl: null,
        bodyId: null,
        engineCc: null,
        condition: null,
      });
    });
  });

  describe('listLotsQuerySchema', () => {
    it('accepts valid filters and rejects unknown query parameters', () => {
      expect(
        listLotsQuerySchema.parse({
          lotType: 'BULK',
          lotStatus: 'AVAILABLE',
          yardId: '1',
          bodyId: '2',
          page: '2',
          limit: '10',
        }),
      ).toEqual({
        lotType: 'BULK',
        lotStatus: 'AVAILABLE',
        yardId: '1',
        bodyId: '2',
        page: 2,
        limit: 10,
      });

      expect(
        listLotsQuerySchema.safeParse({ unknownFilter: 'x' }).success,
      ).toBe(false);
    });
  });
});
