// Run inside the Compose app container after startup. Use only a local demo deployment.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const email = require("node:crypto").randomUUID() + "@example.invalid";
let token = "";
async function call(path, method = "GET", body) {
  const r = await fetch("http://127.0.0.1:3000/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  assert.ok(r.ok, path + " " + JSON.stringify(data));
  return data;
}
(async () => {
  assert.equal(process.env.AI_PROVIDER, "demo");
  assert.equal(process.env.DB_HOST, "mysql");
  try {
    token = (
      await call("register", "POST", {
        email,
        password: require("crypto").randomUUID(),
      })
    ).token;
    assert.equal(
      (
        await call("import", "POST", {
          csv: fs.readFileSync("dist/demo.csv", "utf8"),
        })
      ).imported,
      30,
    );
    const [a] = await call("authors");
    const path = "authors/" + a.id;
    const result = await call(path + "/ai", "POST", { kind: "analysis" });
    assert.ok(result.analysis.score >= 0);
    const d = await call(path + "/ai", "POST", { kind: "draft" });
    await call(path, "PATCH", {
      revision: d.revision,
      approved: true,
      status: "Onboarded",
    });
    assert.equal((await call("dashboard")).events[0].status, "Onboarded");
    console.log("MySQL walkthrough passed");
  } finally {
    const db = await require("./server/db")();
    await db.tx(async (run) => {
      const [u] = await run("SELECT id FROM users WHERE email=?", email);
      if (!u) return;
      for (const table of ["authors", "events", "usage_log"])
        await run("DELETE FROM " + table + " WHERE owner=?", u.id);
      await run("DELETE FROM users WHERE id=?", u.id);
    });
  }
})().then(
  () => process.exit(0),
  (e) => {
    console.error(e.message);
    process.exit(1);
  },
);
