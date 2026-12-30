import React, { useState as state, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from "recharts";
import "./style.css";
const stages = [
  "Discovered",
  "Qualified",
  "Contacted",
  "Responded",
  "Interested",
  "Onboarded",
  "Not interested",
];
const fields = [
  "name",
  "country",
  "language",
  "genre",
  "biography",
  "interests",
  "source",
  "profileUrl",
  "contact",
  "notes",
  "due",
];
const labels = {
  profileUrl: "Profile URL",
  contact: "Authorized email only",
  due: "Follow-up date",
};
const colors = ["#6755df", "#18a58a", "#ee9956", "#6294ea", "#d36ba1"];
const today = () => new Date().toISOString().slice(0, 10);
function Chart({ rows, field, title }) {
  const data = [...new Set(rows.map((r) => r[field]))].map((name) => ({
    name,
    Authors: rows.filter((r) => r[field] === name).length,
  }));
  return (
    <article>
      <h2>{title}</h2>
      <ResponsiveContainer width="100%" height={210}>
        <BarChart data={data}>
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: "currentColor" }} />
          <YAxis width={28} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: "#8881" }}
            contentStyle={{ color: "#222" }}
          />
          <Bar dataKey="Authors" radius={[7, 7, 0, 0]} maxBarSize={56}>
            {data.map((d, i) => (
              <Cell key={d.name} fill={colors[i % 5]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </article>
  );
}
function App() {
  const [token, T] = state(sessionStorage.token || ""),
    [signup, S] = state(false),
    [page, P] = state("Overview"),
    [rows, R] = state([]),
    [report, D] = state({ events: [], usage: [], logs: [] }),
    [key, K] = state(""),
    [busy, B] = state(false),
    [error, E] = state(""),
    [msg, M] = state(""),
    [search, Q] = state(""),
    [filter, F] = state(""),
    [country, C] = state(""),
    [sort, O] = state("name"),
    [n, N] = state(0),
    [dark, L] = state(localStorage.theme === "dark");
  const a = rows.find((x) => x.id === key);
  async function api(path, method = "GET", body) {
    const r = await fetch("/api/" + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (r.status === 401) {
      sessionStorage.removeItem("token");
      T("");
    }
    if (!r.ok)
      throw Error(
        (await r.json().catch(() => ({}))).error ||
          "Request failed. Please retry later.",
      );
    return path === "export" ? r.blob() : r.status === 204 ? null : r.json();
  }
  async function refresh() {
    const [r, d] = await Promise.all([api("authors"), api("dashboard")]);
    R(r);
    D(d);
  }
  async function work(fn, reload = true) {
    if (busy) return;
    B(true);
    E("");
    M("");
    try {
      await fn();
      if (reload) await refresh();
    } catch (e) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    if (token) work(refresh, false);
  }, [token]);
  const go = (p, k = "") => {
    P(p);
    K(k);
    N(0);
    E("");
    M("");
  };
  const open = (x) => go("Profile", x.id);
  const patch = (x, p) =>
    work(async () => {
      await api("authors/" + x.id, "PATCH", { ...p, revision: x.revision });
      M("Changes saved");
    });
  const load = (csv) =>
    work(async () => {
      const r = await api("import", "POST", { csv: await csv });
      go("Authors");
      M(r.imported + " imported · " + r.duplicates + " duplicates skipped");
    });
  const notice = (
    <div role="status">
      {busy ? "Working…" : error ? <strong>{error}</strong> : msg}
    </div>
  );
  if (!token)
    return (
      <main className="login">
        <article>
          <b className="brand">✦ AuthorFlow AI</b>
          <h1>{signup ? "Create workspace" : "Welcome back"}</h1>
          <p>Discover writers and manage collaborations across markets.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const body = Object.fromEntries(new FormData(e.target));
              work(async () => {
                const r = await api(
                  signup ? "register" : "login",
                  "POST",
                  body,
                );
                sessionStorage.token = r.token;
                T(r.token);
              }, false);
            }}
          >
            <input type="email" name="email" required placeholder="Email" />
            <input
              type="password"
              name="password"
              minLength={10}
              required
              placeholder="Password · 10+ characters"
            />
            <button className="primary">
              {signup ? "Register" : "Sign in"}
            </button>
          </form>
          {notice}
          <button onClick={() => S(!signup)}>
            {signup ? "Back to login" : "Create an account"}
          </button>
          <p>Independent portfolio demo · No messages sent</p>
        </article>
      </main>
    );
  const due = rows.filter(
    (x) => x.due && x.due <= today() && !stages.slice(5).includes(x.status),
  );
  const counts = stages
    .slice(0, 6)
    .map((s, i) =>
      i
        ? new Set(
            report.events.filter((e) => e.status === s).map((e) => e.author),
          ).size
        : rows.length,
    );
  const found = rows
    .filter(
      (x) =>
        (!filter || filter === x.status) &&
        (!country || country === x.country) &&
        [x.name, x.genre, x.country, x.language]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "score"
        ? (b.analysis?.score || 0) - (a.analysis?.score || 0)
        : a[sort].localeCompare(b[sort]),
    );
  const actions = (
    <div className="flex flex-wrap gap-2">
      <button onClick={() => load(fetch("/demo.csv").then((r) => r.text()))}>
        Load 30 demo authors
      </button>
      <label className="button">
        Import CSV
        <input
          hidden
          type="file"
          accept=".csv"
          onChange={(e) => {
            if (e.target.files[0]) load(e.target.files[0].text());
            e.target.value = "";
          }}
        />
      </label>
      <button
        onClick={() =>
          work(async () => {
            const link = document.createElement("a");
            link.href = URL.createObjectURL(await api("export"));
            link.download = "authors.csv";
            link.click();
            URL.revokeObjectURL(link.href);
          }, false)
        }
      >
        Export
      </button>
      <button className="primary" onClick={() => go("New author")}>
        ＋ Add author
      </button>
    </div>
  );
  const history = (items) =>
    items.map((e, i) => (
      <p key={i}>
        <b>{e.name}</b> · {e.action}
        <small>
          {new Date(e.at).toLocaleString()} {e.notes}
        </small>
      </p>
    ));
  const card = (x) => (
    <button
      className="card"
      key={x.id}
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/plain", x.id)}
      onClick={() => open(x)}
    >
      <b>{x.name}</b>
      <small>
        {x.country} · {x.genre} · {x.due || x.source}
      </small>
    </button>
  );
  const u = report.usage;
  return (
    <div className={dark ? "app dark" : "app"}>
      <aside>
        <b className="brand">✦ AuthorFlow AI</b>
        <small>WORKSPACE</small>
        {["Overview", "Authors", "Pipeline", "AI activity"].map((p, i) => (
          <button
            key={p}
            className={page === p ? "active" : ""}
            onClick={() => go(p)}
          >
            {["◫", "◎", "▥", "✧"][i]}　{p}
          </button>
        ))}
        <small>EUROPE + LATAM</small>
        <p>Independent portfolio demo</p>
      </aside>
      <main>
        <header>
          <b>Workspace　/　{page}</b>
          <div>
            <button
              onClick={() => {
                localStorage.theme = dark ? "light" : "dark";
                L(!dark);
              }}
            >
              {dark ? "☀ Light" : "☾ Dark"}
            </button>{" "}
            <button
              onClick={() =>
                work(async () => {
                  await api("logout", "POST");
                  sessionStorage.removeItem("token");
                  location.reload();
                }, false)
              }
            >
              Sign out
            </button>
          </div>
        </header>
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1>{page}</h1>
            <span>
              {report.provider === "demo" ? "Offline templates" : "OpenAI"} ·
              Drafts only
            </span>
          </div>
          {notice}
          {["Overview", "Authors"].includes(page) && actions}
          {page === "Overview" && (
            <>
              <div className="stats">
                {[0, 1, 2, 3, 5].map((i) => (
                  <article key={i}>
                    {i ? stages[i] : "Total authors"}
                    <h1>{counts[i]}</h1>
                  </article>
                ))}
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <Chart rows={rows} field="country" title="Authors by market" />
                <Chart rows={rows} field="genre" title="Genre mix" />
                <article>
                  <h2>Conversion funnel</h2>
                  <p>Share of current authors ever recorded in each stage</p>
                  {counts.map((v, i) => (
                    <div key={i}>
                      {i ? stages[i] : "All authors"} ·{" "}
                      {Math.round((100 * v) / (rows.length || 1))}%
                      <progress max={rows.length || 1} value={v} />
                    </div>
                  ))}
                </article>
                <article>
                  <h2>Follow-ups due · {due.length}</h2>
                  {due.length ? due.map(card) : "Nothing due today"}
                </article>
                <article>
                  <h2>Recent activity</h2>
                  {history(report.events.slice(0, 6))}
                </article>
              </div>
            </>
          )}
          {page === "Authors" && (
            <article>
              <div className="flex flex-wrap gap-2">
                <input
                  value={search}
                  placeholder="Search authors or genres"
                  onChange={(e) => {
                    Q(e.target.value);
                    N(0);
                  }}
                />
                {[
                  [filter, F, stages, "All stages"],
                  [
                    country,
                    C,
                    [...new Set(rows.map((x) => x.country))],
                    "All markets",
                  ],
                  [sort, O, ["name", "country", "genre", "score"], ""],
                ].map(([v, set, options, title]) => (
                  <select
                    key={title}
                    value={v}
                    onChange={(e) => {
                      set(e.target.value);
                      N(0);
                    }}
                  >
                    {title && <option value="">{title}</option>}
                    {options.map((o) => (
                      <option key={o} value={o}>
                        {title ? o : "Sort by " + o}
                      </option>
                    ))}
                  </select>
                ))}
              </div>
              <div className="overflow-auto">
                <table>
                  <thead>
                    <tr>
                      {["Author", "Market", "Genre", "Fit", "Stage"].map(
                        (t) => (
                          <th key={t}>{t}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {found.slice(n, n + 10).map((x) => (
                      <tr key={x.id} onClick={() => open(x)}>
                        <td>
                          <button>{x.name}</button>
                          <small>{x.source}</small>
                        </td>
                        <td>
                          {x.country}
                          <small>{x.language}</small>
                        </td>
                        <td>{x.genre}</td>
                        <td>{x.analysis?.score ?? "—"}</td>
                        <td>
                          <span>{x.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button disabled={!n} onClick={() => N(n - 10)}>
                Previous
              </button>{" "}
              {found.length} results · Page {1 + n / 10}{" "}
              <button
                disabled={n + 10 >= found.length}
                onClick={() => N(n + 10)}
              >
                Next
              </button>
            </article>
          )}
          {page === "Pipeline" && (
            <div className="flex gap-3 overflow-auto">
              {stages.map((s) => {
                const items = rows.filter((x) => x.status === s);
                return (
                  <article
                    className="min-w-60 flex-1"
                    key={s}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const x = rows.find(
                        (x) => x.id === e.dataTransfer.getData("text/plain"),
                      );
                      if (x && s !== x.status) patch(x, { status: s });
                    }}
                  >
                    <h2>
                      {s} · {items.length}
                    </h2>
                    {items.map(card)}
                  </article>
                );
              })}
            </div>
          )}
          {(page === "New author" || a) && (
            <Profile
              key={key}
              {...{ a, patch, api, work, go, history, report }}
            />
          )}
          {page === "AI activity" && (
            <article>
              <h2>
                {u.length} requests ·{" "}
                {u.filter((x) => x.state === "success").length} successful ·{" "}
                {u.filter((x) => x.state === "failed").length} failed
              </h2>
              {u.map((x, i) => (
                <p key={i}>
                  {x.at} · {x.provider} / {x.kind} · {x.state} · {x.ms ?? "—"}{" "}
                  ms · {x.input ?? "—"} in / {x.output ?? "—"} out{" "}
                  {x.usd != null && "~ $" + x.usd.toFixed(6)}
                </p>
              ))}
              <h2>Automation logs</h2>
              {report.logs.map((l, i) => (
                <p key={i}>{JSON.stringify(l)}</p>
              ))}
            </article>
          )}
        </section>
      </main>
    </div>
  );
}
function Profile({ a, patch, api, work, go, history, report }) {
  const [language, L] = state(
      ["English", "French", "German", "Spanish"].includes(a?.language)
        ? a.language
        : "English",
    ),
    [response, R] = state(""),
    [draft, D] = state(a?.draft);
  const ai = (kind) =>
    work(async () => {
      const x = await api("authors/" + a.id + "/ai", "POST", {
        kind,
        language,
        response: kind === "reply" ? response : "",
      });
      D(x.draft);
    });
  useEffect(() => D(a?.draft), [a?.revision]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(a?.draft);
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <article>
        <h2>{a?.name || "Author details"}</h2>
        <form
          key={a?.revision}
          onSubmit={(e) => {
            e.preventDefault();
            const body = Object.fromEntries(new FormData(e.target));
            if (a) patch(a, body);
            else
              work(async () =>
                go("Profile", (await api("authors", "POST", body)).id),
              );
          }}
        >
          <label>
            Stage
            <select name="status" defaultValue={a?.status}>
              {stages.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {fields.map((f) => (
            <label key={f}>
              {labels[f] || f}
              {["notes", "biography"].includes(f) ? (
                <textarea name={f} defaultValue={a?.[f]} />
              ) : (
                <input
                  name={f}
                  required={[
                    "name",
                    "country",
                    "genre",
                    "source",
                    "language",
                  ].includes(f)}
                  type={
                    f === "due" ? "date" : f === "contact" ? "email" : "text"
                  }
                  defaultValue={a?.[f]}
                />
              )}
            </label>
          ))}
          <button className="primary">Save profile</button>
        </form>
        {a && (
          <>
            <button
              onClick={() =>
                confirm("Delete author and history?") &&
                work(async () => {
                  await api("authors/" + a.id, "DELETE");
                  go("Authors");
                })
              }
            >
              Delete author
            </button>
            <h2>History</h2>
            {history(report.events.filter((e) => e.author === a.id))}
          </>
        )}
      </article>
      {a && (
        <div>
          <article>
            <h2>Author intelligence · {a.analysis?.score ?? "—"}/100</h2>
            <p>Save profile edits before generating. Verify all suggestions.</p>
            <button className="primary" onClick={() => ai("analysis")}>
              Analyze profile
            </button>
            {Object.entries(a.analysis || {}).map(([k, v]) => (
              <p key={k}>
                <b>{k}</b>　{[].concat(v).join(", ")}
              </p>
            ))}
          </article>
          <article>
            <h2>
              Outreach · {a.approved && !dirty ? "Approved" : "In review"}
            </h2>
            <select value={language} onChange={(e) => L(e.target.value)}>
              {["English", "French", "German", "Spanish"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>{" "}
            <button onClick={() => ai("draft")}>
              {draft ? "Regenerate" : "Generate draft"}
            </button>
            {draft && (
              <>
                {Object.entries(draft).map(([k, v]) => (
                  <label key={k}>
                    {k}
                    <textarea
                      rows={k === "subject" ? 1 : 5}
                      value={v}
                      onChange={(e) => D({ ...draft, [k]: e.target.value })}
                    />
                  </label>
                ))}
                <button disabled={!dirty} onClick={() => patch(a, { draft })}>
                  Save edits
                </button>{" "}
                <button
                  disabled={dirty || a.approved}
                  onClick={() => patch(a, { approved: true })}
                >
                  Approve
                </button>{" "}
                <button
                  onClick={() =>
                    work(
                      () =>
                        navigator.clipboard.writeText(
                          Object.values(draft).join("\n\n"),
                        ),
                      false,
                    )
                  }
                >
                  Copy
                </button>
              </>
            )}
          </article>
          <article>
            <h2>Review a reply</h2>
            <textarea
              placeholder="Paste an authorized response"
              value={response}
              onChange={(e) => R(e.target.value)}
            />
            <button onClick={() => ai("reply")}>Classify reply</button>
            {a.reply && (
              <>
                <p>
                  {a.reply.category} · {a.reply.nextAction}
                </p>
                <p>{a.reply.response}</p>
                <button
                  onClick={() =>
                    patch(a, {
                      status: stages.includes(a.reply.category)
                        ? a.reply.category
                        : "Responded",
                    })
                  }
                >
                  Confirm stage ·{" "}
                  {stages.includes(a.reply.category)
                    ? a.reply.category
                    : "Responded"}
                </button>
              </>
            )}
          </article>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
