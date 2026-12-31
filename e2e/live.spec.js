import { expect, test } from "@playwright/test";

test("shows a forecast and a stock suggestion on a small phone", async ({ page }) => {
	await page.goto("/");
	const product = page.getByLabel("Product");
	await expect(product).toBeEnabled({ timeout: 45_000 });
	await expect(page.locator("#chart svg")).toBeVisible();
	const advice = page.locator("#advice");
	await expect(advice).toContainText(/\d/);
	const before = await advice.innerText();
	await page.getByLabel("Running out costs").fill("40");
	await expect(advice).not.toHaveText(before);
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
	expect(overflow).toBe(0);
});

test("uses its saved copy when GitHub cannot be reached", async ({ page }) => {
	await page.route("https://raw.githubusercontent.com/**", (route) => route.abort());
	await page.goto("/");
	await expect(page.getByLabel("Product")).toBeEnabled({ timeout: 45_000 });
	await expect(page.locator("#status")).toContainText("copy saved with this page");
});
