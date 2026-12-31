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

test("the headline stays when less motion is asked for", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.goto("/");
	await expect(page.locator("#walk.ready")).toBeVisible({ timeout: 45_000 });
	await page.evaluate(() => scrollTo(0, 5));
	await page.waitForTimeout(400);
	expect(await page.locator(".pitch").evaluate((box) => getComputedStyle(box).opacity)).toBe("1");
});
