const { timingSafeEqual } = require("crypto");
module.exports = (c) => {
  const { api, jobs, provider, now, q, list, run, fail, z } = c;
  async function dashboard(owner) {
    const read = async (table) =>
      (
        await q(
          "SELECT * FROM " + table + " WHERE owner=? ORDER BY atTime DESC",
          owner,
        )
      ).map((r) => ({
        at: r.atTime,
        author: r.author,
        ...JSON.parse(r.detail),
      }));
    const events = await read("events"),
      usage = await read("usage_log"),
      logs = await read("jobs");
    return { events, usage, logs, provider };
  }
  api.get("/dashboard", async (req, res) =>
    res.json(await dashboard(req.owner)),
  );
  jobs.post("/:kind", async (req, res) => {
    const token = process.env.JOB_TOKEN;
    const supplied = Buffer.from(req.headers.authorization || ""),
      expected = Buffer.from("Bearer " + token);
    if (
      !token ||
      token.length < 32 ||
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    )
      fail(401, "Unauthorized");
    const kind = z
      .enum(["imports", "reminders", "summary"])
      .parse(req.params.kind);
    const event = z
      .string()
      .regex(/^[\w-]{1,64}$/)
      .parse(req.body.event);
    const [user] = await q(
      "SELECT id FROM users WHERE email=?",
      process.env.JOB_EMAIL || "",
    );
    if (!user) fail(400, "Configure JOB_EMAIL");
    const owner = user.id,
      key = [owner, kind, event].join("-");
    const [previous] = await q("SELECT detail FROM jobs WHERE id=?", key);
    if (previous) {
      const prior = JSON.parse(previous.detail);
      return res
        .status(prior.state === "complete" ? 200 : 503)
        .json({ ...prior, replay: true });
    }
    let result = { kind, event, state: "running" };
    await q(
      "INSERT INTO jobs VALUES(?,?,?,?)",
      key,
      owner,
      now(),
      JSON.stringify(result),
    );
    try {
      const authors = await list(owner),
        { events } = await dashboard(owner);
      const due = authors.filter(
        (a) =>
          a.due &&
          a.due <= now().slice(0, 10) &&
          !["Onboarded", "Not interested"].includes(a.status),
      );
      if (kind === "imports") {
        const imported = new Set(
          events.filter((e) => e.action === "Imported").map((e) => e.author),
        );
        result.processed = 0;
        for (const a of authors
          .filter((a) => imported.has(a.id) && !a.analysis)
          .slice(0, 5)) {
          await run(owner, a, { kind: "analysis" });
          result.processed++;
        }
      } else if (kind === "reminders") result.ids = due.map((a) => a.id);
      else
        Object.assign(result, {
          total: authors.length,
          due: due.length,
          stages: Object.fromEntries(
            c.stages.map((s) => [
              s,
              authors.filter((a) => a.status === s).length,
            ]),
          ),
        });
      result.state = "complete";
    } catch {
      result.state = "failed";
    }
    await q("UPDATE jobs SET detail=? WHERE id=?", JSON.stringify(result), key);
    res.status(result.state === "failed" ? 503 : 200).json(result);
  });
};
