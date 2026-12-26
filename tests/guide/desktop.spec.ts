/** The image of the user guide on a desktop computer. */
import { changesOf, expect, expectSplit, openMainScreen, test } from './fixtures';

test('the main screen', async ({ page, saveImage }) => {
  await openMainScreen(page);
  await changesOf(page).getByRole('button', { name: 'Apply suggestions' }).click();
  await expectSplit(
    page.getByRole('region', { name: 'Summary' }),
    ['54.0%', '34.0%', '12.0%'],
    ['50.0%', '30.0%', '20.0%'],
  );
  await expect(changesOf(page)).toContainText('0 of 13 done');
  await saveImage('desktop');
});
