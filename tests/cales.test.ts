import { describe, expect, it } from 'vitest';
import { CALE_HEIGHTS, calesOf, calesSummary, lowStock, orderRows, statusOf } from '../src/lib/cales';

describe('cales box', () => {
  it('has the 14 heights of the real box, tallest first', () => {
    expect([...CALE_HEIGHTS]).toEqual([43, 42, 41, 40, 38, 36, 35, 33, 30, 28, 25, 22, 20, 15, 8]);
  });

  it('reads one machine from the server rows; every other pair is in place', () => {
    const state = calesOf(
      [
        { machine_id: 'HAAS-1', height: 8, status: 'MISSING', count: 1 },
        { machine_id: 'HAAS-1', height: 41, status: 'MISSING', count: 2 },
        { machine_id: 'HAAS-1', height: 30, status: 'DAMAGED', count: 2 },
        { machine_id: 'FANUC-1', height: 43, status: 'DAMAGED', count: 1 },
      ],
      'HAAS-1',
    );
    expect(statusOf(state, 41)).toBe('missing');
    expect(statusOf(state, 30)).toBe('damaged');
    expect(statusOf(state, 43)).toBe('present');
    expect(calesSummary(state)).toEqual({ missing: [41, 8], damaged: [30], missingCales: 3, damagedCales: 2 });
  });

  it('orders, per size, what brings the general stock back to 4, as the page does (hunt E1-1); missing and damaged beside it', () => {
    const rows = orderRows(
      [
        { machine_id: 'HAAS-1', height: 30, status: 'MISSING', count: 2 },
        { machine_id: 'FANUC-1', height: 30, status: 'DAMAGED', count: 1 },
        { machine_id: 'HAAS-1', height: 43, status: 'DAMAGED', count: 1 },
        { machine_id: 'FANUC-1', height: 8, status: 'MISSING', count: 2 },
      ],
      CALE_HEIGHTS.map((h) => ({ height: h as number, qty: h === 30 ? 1 : h === 43 ? 5 : h === 8 ? 0 : 4 })),
    );
    expect(rows).toEqual([
      { height: 43, missing: 0, damaged: 1, stock: 5, toOrder: 0 },
      { height: 30, missing: 2, damaged: 1, stock: 1, toOrder: 3 },
      { height: 8, missing: 2, damaged: 0, stock: 0, toOrder: 4 },
    ]);
    // The same total as the page's list.
    const stock = CALE_HEIGHTS.map((h) => ({ height: h as number, qty: h === 30 ? 1 : h === 43 ? 5 : h === 8 ? 0 : 4 }));
    expect(orderRows([], stock).reduce((n, r) => n + r.toOrder, 0)).toBe(lowStock(stock).reduce((n, r) => n + r.need, 0));
  });
});

describe('cales to order', () => {
  it('lists every size under 4 in the general stock, with what brings it back to 4', () => {
    const stock = CALE_HEIGHTS.map((h) => ({ height: h as number, qty: 4 }));
    stock[0] = { height: 43, qty: 1 };
    stock[stock.length - 1] = { height: 8, qty: 9 };
    expect(lowStock(stock)).toEqual([{ height: 43, stock: 1, need: 3 }]);
    // nothing counted yet: 4 of every size
    expect(lowStock([]).map((r) => r.need)).toEqual(CALE_HEIGHTS.map(() => 4));
  });
});
