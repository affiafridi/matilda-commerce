import { moneyMethodFor, sourceKeys } from './ledger';

describe('money record rules (step 9.3)', () => {
  it('names how the money moved from the payment', () => {
    expect(moneyMethodFor('CCAVENUE', undefined)).toBe('ONLINE_CARD');
    // An online card payment stays a card payment whatever the summary says.
    expect(moneyMethodFor('CCAVENUE', 'CASH')).toBe('ONLINE_CARD');
    expect(moneyMethodFor('COD', undefined)).toBe('CASH');
    expect(moneyMethodFor('COD', 'CARD_MACHINE')).toBe('CARD_MACHINE');
    expect(moneyMethodFor('MANUAL', 'BANK_TRANSFER')).toBe('BANK_TRANSFER');
    expect(moneyMethodFor('MANUAL', 'ONLINE_CARD')).toBe('OTHER');
    expect(moneyMethodFor('MANUAL', 42)).toBe('OTHER');
  });

  it('keys each real event once', () => {
    expect(sourceKeys.attempt('a1')).toBe('attempt:a1');
    expect(sourceKeys.refund('r1')).toBe('refund:r1');
    expect(sourceKeys.correction('k1')).toBe('correction:k1');
  });
});
