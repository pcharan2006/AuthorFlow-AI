const fs = require("node:fs");
module.exports = async function connect() {
  const mysql = process.env.DB_HOST;
  const db = mysql
    ? await require("mysql2/promise").createPool({
        host: mysql,
        serverPublicKey: process.env.DB_PUBLIC_KEY ? fs.readFileSync(process.env.DB_PUBLIC_KEY,"utf8") : undefined,
        user: "flow",
        database: "flow",
        password: process.env.DB_PASSWORD,
        connectionLimit: 6,
      })
    : new (require("node:sqlite").DatabaseSync)(
        process.env.DB_FILE || "flow.sqlite",
      );
  function runner(c) {
    return async (sql, ...args) => {
      if (mysql) {
        const [r] = args.length
          ? await c.execute(sql, args)
          : await c.query(sql);
        return r.affectedRows ?? r;
      }
      const stmt = c.prepare(sql);
      return /^select/i.test(sql)
        ? stmt.all(...args)
        : stmt.run(...args).changes;
    };
  }
  const q = runner(db);
  for (const s of fs
    .readFileSync(__dirname + "/../db/001.sql", "utf8")
    .split(";"))
    if (s.trim()) await q(s.trim());
  let tail = Promise.resolve();
  async function tx(fn) {
    const c = mysql ? await db.getConnection() : db,
      run = runner(c);
    try {
      await run(mysql ? "START TRANSACTION" : "BEGIN");
      const result = await fn(run);
      await run("COMMIT");
      return result;
    } catch (e) {
      await run("ROLLBACK");
      throw e;
    } finally {
      if (mysql) c.release();
    }
  }
  function queue(fn) {
    if (mysql) return fn();
    const r = tail.then(fn);
    tail = r.catch(() => {});
    return r;
  }
  return { q: (...a) => queue(() => q(...a)), tx: (f) => queue(() => tx(f)) };
};
