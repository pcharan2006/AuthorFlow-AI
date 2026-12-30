process.env.DB_HOST = "";
process.env.AI_DAILY_LIMIT = "100";
const { chromium } = require("playwright-core");
const crypto = require("crypto");
Object.assign(process.env, {
  JWT_SECRET: crypto.randomUUID(),
  AI_PROVIDER: "demo",
  DB_FILE: ":memory:",
});

(async () => {
  const app = await require("../server/app")();
  const server = app.listen(0, "127.0.0.1");
  let browser;
  try {
    browser = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL || "msedge",
      headless: true,
    });
    const p = await browser.newPage({ viewport: { width: 1400, height: 950 } });
    p.setDefaultTimeout(10000);
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto("http://127.0.0.1:" + server.address().port);
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    const shot = async (name) => {
      await p.evaluate(() => window.scrollTo(0, 0));
      await p.waitForTimeout(1200);
      await p.screenshot({ path: "docs/" + name + ".png", fullPage: true });
    };
    await click("Create an account");
    await p.fill("[name=email]", "browser@example.invalid");
    await p.fill("[name=password]", crypto.randomUUID());
    await click("Register");
    await click("Load 30 demo authors");
    await click("Camille Demo 1");
    await click("Analyze profile");
    await p.getByText("summary", { exact: true }).waitFor();
    await click("Generate draft");
    await p.getByText("Approve", { exact: true }).waitFor();
    await p.locator('textarea[rows="1"]').fill("Invitation personnalisée");
    await click("Save edits");
    await click("Approve");
    await p.getByText("Outreach · Approved").waitFor();
    for (const s of [
      "Qualified",
      "Contacted",
      "Responded",
      "Interested",
      "Onboarded",
    ]) {
      await p.selectOption("[name=status]", s);
      await click("Save profile");
      await p.getByText("Working…").waitFor({ state: "hidden" });
    }
    await p.getByText(/Interested → Onboarded/).waitFor();
    await shot("profile");
    await p.locator("aside button").first().click();
    await shot("dashboard");
    await p.locator("aside button").nth(1).click();
    await click("Camille Demo 1");
    await p.getByText("Outreach · Approved").waitFor();
    if (
      (await p.locator('textarea[rows="1"]').inputValue()) !==
      "Invitation personnalisée"
    )
      throw Error("Edit lost");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.locator("aside button").first().click();
    await shot("mobile");
    console.log("Browser walkthrough passed");
  } finally {
    await browser?.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
