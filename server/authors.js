const { parse } = require("csv-parse/sync"),
  { stringify } = require("csv-stringify/sync");
module.exports = (c) => {
  const { api, q, db, id, fail, z, createHash } = c;
  const short = z.string().trim().min(1).max(150),
    optional = z.string().trim().max(2000).default("");
  const stages = [
    "Discovered",
    "Qualified",
    "Contacted",
    "Responded",
    "Interested",
    "Onboarded",
    "Not interested",
  ];
  const profile = z.object({
    name: short,
    country: short,
    language: short,
    genre: short,
    biography: optional,
    interests: optional,
    profileUrl: z
      .string()
      .url()
      .regex(/^https?:\/\//)
      .max(500)
      .or(z.literal(""))
      .default(""),
    contact: z.string().email().max(254).or(z.literal("")).default(""),
    source: short,
    status: z.enum(stages).default(stages[0]),
    notes: optional,
    due: z.iso.date().or(z.literal("")).default(""),
  });
  const draft = z.object({
    subject: short.max(300),
    initial: z.string().trim().min(1).max(3000),
    followUp: z.string().trim().min(1).max(3000),
  });
  const fingerprint = (a) =>
    createHash("sha256")
      .update(
        JSON.stringify([a.name, a.country])
          .normalize("NFKC")
          .toLowerCase()
          .replace(/\s+/g, " "),
      )
      .digest("hex");
  const unpack = (r) => ({
    ...JSON.parse(r.body),
    id: r.id,
    revision: r.revision,
  });
  async function get(owner, key) {
    const [r] = await q(
      "SELECT * FROM authors WHERE owner=? AND id=?",
      owner,
      key,
    );
    if (!r) fail(404, "Author unavailable");
    return unpack(r);
  }
  const list = async (owner) =>
    (await q("SELECT * FROM authors WHERE owner=?", owner)).map(unpack);
  const now = () => new Date().toISOString();
  const log = (run, owner, a, action) =>
    run(
      "INSERT INTO events VALUES(?,?,?,?,?)",
      id(),
      owner,
      a.id,
      now(),
      JSON.stringify({
        action,
        name: a.name,
        status: a.status,
        notes: a.notes,
      }),
    );
  async function add(owner, rows, action) {
    const data = z.array(profile).min(1).max(200).parse(rows);
    return db.tx(async (run) => {
      const created = [];
      for (const a of data) {
        const fp = fingerprint(a);
        if (
          (
            await run(
              "SELECT id FROM authors WHERE owner=? AND fingerprint=?",
              owner,
              fp,
            )
          ).length
        )
          continue;
        const key = id();
        await run(
          "INSERT INTO authors(id,owner,fingerprint,body) VALUES(?,?,?,?)",
          key,
          owner,
          fp,
          JSON.stringify(a),
        );
        const item = { ...a, id: key, revision: 1 };
        created.push(item);
        await log(run, owner, item, action);
      }
      return created;
    });
  }
  async function save(owner, a, patch, action) {
    const { id: key, revision, ...body } = { ...a, ...patch };
    const json = JSON.stringify(body);
    if (Buffer.byteLength(json) > 60000) fail(400, "Profile too large");
    return db.tx(async (run) => {
      if (
        !(await run(
          "UPDATE authors SET body=?,fingerprint=?,revision=revision+1 WHERE owner=? AND id=? AND revision=?",
          json,
          fingerprint(body),
          owner,
          key,
          revision,
        ))
      )
        fail(409, "Profile changed. Refresh and retry.");
      await log(run, owner, { ...body, id: key }, action);
      return { ...body, id: key, revision: revision + 1 };
    });
  }
  Object.assign(c, { get, list, save, draft, now, stages });
  api.get("/authors", async (req, res) => res.json(await list(req.owner)));
  api.post("/authors", async (req, res) => {
    const [a] = await add(req.owner, [req.body], "Created");
    if (!a) fail(409, "Duplicate author");
    res.json(a);
  });
  api.post("/import", async (req, res) => {
    let rows;
    try {
      rows = parse(req.body.csv, {
        columns: true,
        bom: true,
        trim: true,
        skip_empty_lines: true,
      });
    } catch {
      fail(400, "Invalid CSV");
    }
    const created = await add(req.owner, rows, "Imported");
    res.json({
      imported: created.length,
      duplicates: rows.length - created.length,
    });
  });
  api.get("/export", async (req, res) =>
    res.type("csv").send(
      stringify(await list(req.owner), {
        columns: Object.keys(profile.shape),
        header: true,
        escape_formulas: true,
      }),
    ),
  );
  api.delete("/authors/:id", async (req, res) => {
    const a = await get(req.owner, req.params.id);
    await db.tx(async (run) => {
      await run("DELETE FROM authors WHERE owner=? AND id=?", req.owner, a.id);
      await run(
        "DELETE FROM events WHERE owner=? AND author=?",
        req.owner,
        a.id,
      );
    });
    res.sendStatus(204);
  });
  api.patch("/authors/:id", async (req, res) => {
    const a = await get(req.owner, req.params.id);
    if (req.body.revision !== a.revision) fail(409, "Refresh profile first");
    let p = profile.parse({ ...a, ...req.body });
    if (
      ["name", "country", "language", "genre", "biography", "interests"].some(
        (k) => p[k] !== a[k],
      )
    )
      Object.assign(p, { analysis: null, draft: null, approved: false });
    if (req.body.draft) {
      p.draft = draft.parse(req.body.draft);
      p.approved = false;
    }
    if (req.body.approved === true) {
      if (!a.draft || p.draft !== undefined) fail(400, "Save draft first");
      p.approved = true;
    }
    res.json(
      await save(
        req.owner,
        a,
        p,
        p.approved
          ? "Approved"
          : a.status !== p.status
            ? a.status + " → " + p.status
            : "Updated",
      ),
    );
  });
};
