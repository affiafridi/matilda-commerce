import { displayNameOf } from './reviews.service';

describe('displayNameOf', () => {
  it('shows a first name and the last initial only', () => {
    expect(displayNameOf('Sara Ahmed Khan')).toBe('Sara K.');
    expect(displayNameOf('  omar   ali ')).toBe('omar A.');
    expect(displayNameOf('Layla')).toBe('Layla');
    expect(displayNameOf('')).toBe('Customer');
  });
});
