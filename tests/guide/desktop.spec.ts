/** The image of the user guide on a desktop computer. */
import { applySuggestions } from '../e2e/tutorial';
import { openMainScreen, test } from './fixtures';

test('the main screen', async ({ page, saveImage }) => {
  await openMainScreen(page);
  await applySuggestions(page);
  await saveImage('desktop');
});
