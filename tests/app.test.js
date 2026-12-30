process.env.DB_HOST = "";
process.env.AI_DAILY_LIMIT = "100";
process.env.AI_PROVIDER = "demo";
process.env.DB_FILE = ":memory:";

process.env.JWT_SECRET = require("crypto").randomBytes(32).toString("hex");
const request = require("supertest");
let api, token;
const user = { email: "demo@example.invalid", password: "test-password-only" };
beforeAll(async () => {
  api = request(await require("../server/app")());
});
const call = (method, path) =>
  api[method]("/api/" + path).set("Authorization", "Bearer " + token);
test("register, revoke and log in", async () => {
  await call("post", "logout").expect(401);
  token = (await call("post", "register").send(user).expect(200)).body.token;
  await call("post", "logout").expect(204);
  await call("post", "logout").expect(401);
  token = (await call("post", "login").send(user).expect(200)).body.token;
});
let a;
test("atomic import, replay, export, stage and isolation", async () => {
  const csv = require("fs").readFileSync("public/demo.csv", "utf8");
  await call("post", "import")
    .send({ csv: csv.trim() + "\ninvalid" })
    .expect(400);
  await call("post", "import")
    .send({ csv })
    .expect({ imported: 30, duplicates: 0 });
  await call("post", "import")
    .send({ csv })
    .expect({ imported: 0, duplicates: 30 });
  expect((await call("get", "export")).text).toContain("Synthetic demo");
  a = (await call("get", "authors")).body[0];
  const other = (
    await call("post", "register").send({
      ...user,
      email: "other@example.invalid",
    })
  ).body.token;
  await api
    .delete("/api/authors/" + a.id)
    .set("Authorization", "Bearer " + other)
    .expect(404);
  a = (
    await call("patch", "authors/" + a.id)
      .send({ revision: 1, status: "Qualified" })
      .expect(200)
  ).body;
});
test("analysis, localizations, approval reset and human status review", async () => {
  const path = "authors/" + a.id;
  const ai = async (body) =>
    (
      await call("post", path + "/ai")
        .send(body)
        .expect(200)
    ).body;
  a = await ai({ kind: "analysis" });
  expect(a.analysis.score).toBeLessThanOrEqual(100);
  for (const language of ["English", "Spanish", "French", "German"]) {
    a = await ai({ kind: "draft", language });
    expect(a.draft.initial).toContain(a.name);
  }
  a = (
    await call("patch", path)
      .send({ revision: a.revision, approved: true })
      .expect(200)
  ).body;
  expect(a.approved).toBe(true);
  a = await ai({ kind: "draft" });
  expect(a.approved).toBe(false);
  a = await ai({ kind: "reply", response: "I am interested" });
  expect(a.reply.category).toBe("Interested");
  expect(a.status).toBe("Qualified");
});
test("invalid provider data is rejected", async () => {
  process.env.AI_PROVIDER = "openai";
  process.env.OPENAI_API_KEY = "fixture";
  const spy = jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    json: async () => ({ choices: [{ message: { content: "{}" } }] }),
  });
  const instance = request(await require("../server/app")());
  const t = (await instance.post("/api/register").send(user)).body.token;
  const post = (path) =>
    instance.post("/api/" + path).set("Authorization", "Bearer " + t);
  const row = (await post("authors").send(a)).body;
  await post("authors/" + row.id + "/ai")
    .send({ kind: "analysis" })
    .expect(502);
  expect(spy).toHaveBeenCalled();
  spy.mockRestore();
  process.env.AI_PROVIDER = "demo";
});

test("job auth, replay, summary and onboarding history", async () => {
  process.env.JOB_EMAIL = user.email;
  process.env.JOB_TOKEN = process.env.JWT_SECRET;
  const job = (k) =>
    api
      .post("/api/jobs/" + k)
      .set("Authorization", "Bearer " + process.env.JOB_TOKEN)
      .send({ event: "fixture" });
  await call("post", "jobs/imports").expect(401);
  expect((await job("imports")).body.processed).toBe(5);
  expect((await job("imports")).body.replay).toBe(true);
  expect((await job("summary")).body.total).toBe(30);
  await call("patch", "authors/" + a.id)
    .send({ revision: a.revision, status: "Onboarded" })
    .expect(200);
  const report = (await call("get", "dashboard")).body;
  expect(report.events[0].status).toBe("Onboarded");
  expect(report.usage.length).toBe(12);
});
test("reminders exclude closed records and stale changes fail", async () => {
  const created = (
    await call("post", "authors")
      .send({
        ...a,
        name: "Synthetic Reminder",
        due: "2020-01-01",
        status: "Interested",
      })
      .expect(200)
  ).body;
  const path = "authors/" + created.id;
  const due = async (event) =>
    (
      await api
        .post("/api/jobs/reminders")
        .set("Authorization", "Bearer " + process.env.JOB_TOKEN)
        .send({ event })
        .expect(200)
    ).body.ids;
  expect(await due("before")).toContain(created.id);
  await call("patch", path)
    .send({ revision: 1, status: "Not interested" })
    .expect(200);
  await call("patch", path)
    .send({ revision: 1, status: "Qualified" })
    .expect(409);
  expect(await due("after")).not.toContain(created.id);
  await call("delete", path).expect(204);
  await call("delete", path).expect(404);
});
test("daily quota, configured cost and profile data minimization", async () => {
  Object.assign(process.env, {
    AI_PROVIDER: "openai",
    OPENAI_API_KEY: "fixture",
    AI_DAILY_LIMIT: "1",
    INPUT_USD_PER_M: "2",
    OUTPUT_USD_PER_M: "4",
  });
  const mock = jest
    .spyOn(global, "fetch")
    .mockResolvedValue({
      ok: true,
      json: async () => ({
        usage: { prompt_tokens: 100, completion_tokens: 50 },
        choices: [
          {
            message: {
              content: JSON.stringify({
                subject: "Hello",
                initial: "Invitation",
                followUp: "Hello again",
              }),
            },
          },
        ],
      }),
    });
  try {
    const instance = request(await require("../server/app")());
    const t = (await instance.post("/api/register").send(user)).body.token;
    const auth = (req) => req.set("Authorization", "Bearer " + t);
    const row = (
      await auth(instance.post("/api/authors")).send({
        ...a,
        contact: "hidden@example.invalid",
        notes: "PRIVATE_NOTE",
      })
    ).body;
    const generate = () =>
      auth(instance.post("/api/authors/" + row.id + "/ai")).send({
        kind: "draft",
      });
    await generate().expect(200);
    await generate().expect(429);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0][1].body).not.toMatch(
      /hidden@example|PRIVATE_NOTE/,
    );
    expect(
      (await auth(instance.get("/api/dashboard"))).body.usage[0].usd,
    ).toBeCloseTo(0.0004, 6);
  } finally {
    mock.mockRestore();
    process.env.AI_PROVIDER = "demo";
  }
});
