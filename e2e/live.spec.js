import { expect, test } from "@playwright/test";

test("shows a forecast and a stock suggestion on a small phone", async ({ page }) => {
	await page.goto("/");
	const product = page.getByLabel("Product", { exact: true });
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
	await expect(page.getByLabel("Product", { exact: true })).toBeEnabled({ timeout: 45_000 });
	await expect(page.locator("#status")).toContainText("copy saved with this page");
});

test("the wall shows every product, and a click opens one", async ({ page }) => {
	await page.goto("/");
	const cells = page.locator("#wall button");
	await expect(cells).toHaveCount(100, { timeout: 45_000 });
	const before = await page.getByLabel("Product", { exact: true }).inputValue();
	await cells.nth(42).click();
	await expect(page.getByLabel("Product", { exact: true })).not.toHaveValue(before);
	await expect(cells.nth(42)).toHaveAttribute("aria-pressed", "true");
	await page.getByRole("button", { name: "Slow" }).click();
	expect(await page.locator("#wall .off").count()).toBeGreaterThan(20);
});

test("every heading can be read after scrolling to it, and nothing breaks on the way", async ({ page }) => {
	const errors = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/");
	const headings = page.locator("main h2:visible");
	for (let i = 0; i < (await headings.count()); i += 1) {
		const heading = headings.nth(i);
		await heading.evaluate((box) => box.scrollIntoView({ block: "center", behavior: "instant" }));
		const faintest = () =>
			heading.evaluate((box) => {
				let least = 1;
				for (const part of [box, ...box.querySelectorAll("*")]) {
					const { opacity, scale, transform } = getComputedStyle(part);
					least = Math.min(least, Number(opacity));
					if (scale === "0" || /^matrix\(0, 0, 0, 0/.test(transform)) least = 0;
				}
				return least;
			});
		await expect.poll(faintest, { timeout: 6000 }).toBeGreaterThan(0.95);
	}
	expect(errors).toEqual([]);
});

test("the page still works when its movement cannot load", async ({ page }) => {
	await page.route("**/vendor/motion.js", (route) => route.abort());
	await page.goto("/");
	await expect(page.getByLabel("Product", { exact: true })).toBeEnabled({ timeout: 45_000 });
});

test("the weekly results show when the database cannot load", async ({ page }) => {
	await page.route("https://cdn.jsdelivr.net/**", (route) => route.abort());
	await page.goto("/");
	await expect(page.locator("#expected")).toContainText("could not be loaded");
	await expect(page.locator("#status")).toContainText("Champion");
	await expect(page.locator("#accuracy svg")).toBeVisible();
});
