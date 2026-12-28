import { expect, type Page } from '@playwright/test';
import { nextCode, readState } from './support';

export { readState };

/**
 * Sensitive changes ask for a fresh two-factor code when the sign-in is older than ten minutes.
 * If the confirmation dialog appears, answer it with the next valid code for the Super Admin.
 */
export async function stepUpIfAsked(page: Page): Promise<void> {
  // By its heading: other dialogs (Export) also mention the two-factor code.
  const dialog = page.getByRole('dialog').filter({ hasText: 'Confirm it is you' });
  const shown = await dialog
    .first()
    .waitFor({ state: 'visible', timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  if (!shown) return;
  await dialog.first().getByLabel(/code/i).fill(nextCode(readState().personas.admin.secret));
  await dialog
    .first()
    .getByRole('button', { name: /confirm|verify|continue/i })
    .click();
}

/** Opens the store switcher in the top bar. */
export async function openStoreSwitcher(page: Page) {
  await page.getByRole('button', { name: /^Switch store/ }).click();
  return page.getByRole('dialog', { name: 'Switch store' });
}

/** Picks a brand (or "All brands") in the store switcher and closes it again. */
export async function chooseBrand(page: Page, name: string): Promise<void> {
  const switcher = await openStoreSwitcher(page);
  const radio = switcher.getByRole('group', { name: 'Brand' }).getByRole('radio', { name });
  // The brand is checked with the server before it is selected, so wait for the mark.
  await radio.click();
  await expect(radio).toBeChecked();
  await page.keyboard.press('Escape');
}
