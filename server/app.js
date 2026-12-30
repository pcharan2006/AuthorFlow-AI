require("dotenv").config({ quiet: true });
const express = require("express"),
  bcrypt = require("bcryptjs"),
  jwt = require("jsonwebtoken"),
  { z } = require("zod"),
  { rateLimit } = require("express-rate-limit");
const { randomUUID: id, createHash } = require("node:crypto");
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status, public: true });
};
module.exports = async function create() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32)
    throw Error("Set JWT_SECRET to at least 32 random characters");
  const db = await require("./db")(),
    { q } = db;
  const app = express(),
    api = express.Router();
  app.use(
    require("helmet")({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
    }),
    express.json({ limit: "1mb" }),
  );
  app.use("/api", rateLimit({ limit: 300, windowMs: 60000 }), api);
  const authLimit = rateLimit({ limit: 15, windowMs: 60000 });
  for (const action of ["login", "register"])
    api.post("/" + action, authLimit, async (req, res) => {
      const { email, password } = z
        .object({
          email: z.string().trim().email().max(254).toLowerCase(),
          password: z
            .string()
            .min(10)
            .refine((v) => Buffer.byteLength(v) <= 72),
        })
        .parse(req.body);
      if (action === "register")
        await q(
          "INSERT INTO users(id,email,hash) VALUES(?,?,?)",
          id(),
          email,
          await bcrypt.hash(password, 12),
        );
      const [u] = await q("SELECT * FROM users WHERE email=?", email);
      if (!u || !(await bcrypt.compare(password, u.hash)))
        fail(401, "Invalid credentials");
      res.json({
        token: jwt.sign({ sub: u.id, v: u.version }, secret, {
          expiresIn: "8h",
          algorithm: "HS256",
        }),
      });
    });
  const context = { api, db, q, fail, id, z, createHash };
  context.jobs = express.Router();
  api.use("/jobs", context.jobs);
  api.use(async (req, res, next) => {
    let t;
    try {
      t = jwt.verify(
        (req.headers.authorization || "").replace(/^Bearer /, ""),
        secret,
        { algorithms: ["HS256"] },
      );
    } catch {
      fail(401, "Please sign in");
    }
    if (
      !(await q("SELECT id FROM users WHERE id=? AND version=?", t.sub, t.v))
        .length
    )
      fail(401, "Session expired");
    req.owner = t.sub;
    next();
  });
  api.post("/logout", async (req, res) => {
    await q("UPDATE users SET version=version+1 WHERE id=?", req.owner);
    res.sendStatus(204);
  });
  require("./authors")(context);
  require("./ai")(context);
  require("./jobs")(context);
  app.use(express.static("dist"));
  app.use((e, req, res, next) => {
    const duplicate =
      e.code === "ER_DUP_ENTRY" || e.errcode === 2067 || e.errcode === 1555;
    const validation = e instanceof z.ZodError;
    res.status(duplicate ? 409 : validation ? 400 : e.status || 500).json({
      error: duplicate
        ? "Duplicate record"
        : validation
          ? "Invalid field " + e.issues[0].path.join(".")
          : e.public
            ? e.message
            : "Request failed",
    });
  });
  return app;
};
if (require.main === module)
  module
    .exports()
    .then((app) =>
      app.listen(3000, process.env.HOST || "127.0.0.1", () =>
        console.log("AuthorFlow on http://localhost:3000"),
      ),
    );
