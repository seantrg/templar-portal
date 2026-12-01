#!/usr/bin/env node
/**
 * Free notification job for the Templar portal.
 *
 * The site is static, so this runs from GitHub Actions on a schedule (free for
 * public repositories) and needs no server:
 *   - push  -> Firebase Cloud Messaging, a no-cost Firebase product
 *   - email -> Brevo free plan (300 sends/day, verified sender, no card)
 *
 * It sends new announcements and "starting soon" reminders once each, marking
 * the document so a later run does not repeat it.
 *
 * Usage: node scripts/notify.mjs            (real run, from the workflow)
 *        node scripts/notify.mjs --self-test (no network, no credentials)
 */
const RAW_APP_URL = process.env.APP_URL || "https://seantrg.github.io/templar-portal/";
const APP_URL = RAW_APP_URL.endsWith("/") ? RAW_APP_URL : RAW_APP_URL + "/";
const TIME_ZONE = process.env.TIME_ZONE || "America/New_York";
/**
 * Brevo rejects anything but a bare address in sender.email, and it does not
 * trim, so a secret entered as `Name <a@b.c>`, in quotes, or with a trailing
 * newline comes back as 400 "valid sender email required".
 */
function parseSender(value) {
  const raw = String(value ?? "").trim().replace(/\s+/g, " ");
  const angled = raw.match(/<\s*([^<>\s]+@[^<>\s]+)\s*>/);
  const unquote = text => text.replace(/^["']+|["']+$/g, "").trim();
  return {
    email: unquote(angled ? angled[1] : raw),
    name: angled ? unquote(raw.slice(0, angled.index)) : "",
  };
}
const SENDER = parseSender(process.env.BREVO_SENDER);
const SENDER_NAME = SENDER.name || process.env.BREVO_SENDER_NAME || "Knight of the Holy Temple";
const SENDER_EMAIL = SENDER.email;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DRY = process.env.DRY_RUN === "1";
const TEST_EMAIL = process.env.TEST_EMAIL || "";
const REMIND_MINUTES = Number(process.env.REMIND_MINUTES || 60);
const LOOKBACK_HOURS = 24;
const MAX_RECIPIENTS = 200;

const log = (...parts) => console.log(new Date().toISOString(), ...parts);
const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const when = date =>
  date.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  });

/** Events that start within the reminder window and have not been reminded yet. */
function dueReminders(events, now = Date.now(), minutes = REMIND_MINUTES) {
  return events.filter(event => {
    if (event.remindedAt) return false;
    const start = toDate(event.startsAt);
    if (!start) return false;
    const delta = start.getTime() - now;
    return delta > 0 && delta <= minutes * 60000;
  });
}

/** Announcements that have not been announced and are recent enough to matter. */
function freshAnnouncements(announcements, now = Date.now(), hours = LOOKBACK_HOURS) {
  return announcements.filter(item => {
    if (item.notifiedAt) return false;
    const posted = toDate(item.at);
    return !posted || now - posted.getTime() <= hours * 3600000;
  });
}

function digestSubject({ announcements, reminders }) {
  if (announcements.length === 1 && !reminders.length) return `Announcement: ${announcements[0].title}`;
  if (reminders.length === 1 && !announcements.length) return `Starting soon: ${reminders[0].title}`;
  return `${announcements.length + reminders.length} chapter updates`;
}

function digestHtml({ name, announcements, reminders }) {
  const row = (heading, body) =>
    `<div style="margin:0 0 16px"><h2 style="margin:0 0 4px;font-size:16px;color:#13263c">${heading}</h2>${body}</div>`;
  const anns = announcements
    .map(a =>
      row(
        esc(a.title),
        `<p style="margin:0 0 4px;color:#3c5068">${esc(a.body).replace(/\n/g, "<br>")}</p>
         <p style="margin:0;font-size:12px;color:#7b8a99">${esc(a.priority || "Normal")} · ${esc(a.committee || "All")} · by ${esc(a.byName || a.by || "an officer")}</p>`
      )
    )
    .join("");
  const rems = reminders
    .map(e => {
      const start = toDate(e.startsAt);
      return row(
        esc(e.title),
        `<p style="margin:0 0 4px;color:#3c5068">Starts ${esc(start ? when(start) : "soon")}${e.location ? " · " + esc(e.location) : ""}</p>`
      );
    })
    .join("");
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f1ea;font-family:Georgia,serif;color:#3c5068">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:24px;border:1px solid #e2dccd">
    <p style="margin:0 0 16px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#9a7b33">Knights of the Holy Temple</p>
    <p style="margin:0 0 20px;color:#13263c">Hello ${esc(name || "brother")},</p>
    ${anns}${rems}
    <p style="margin:24px 0 0"><a href="${esc(APP_URL)}" style="display:inline-block;background:#13263c;color:#f4f1ea;padding:10px 18px;border-radius:8px;text-decoration:none;font-family:Arial,sans-serif;font-size:14px">Open the portal</a></p>
    <p style="margin:20px 0 0;font-size:11px;color:#9aa5b1">You receive this because email notifications are on for your account. Turn them off under Settings in the portal.</p>
  </div></body></html>`;
}

function digestText({ name, announcements, reminders }) {
  const lines = [`Hello ${name || "brother"},`, ""];
  for (const a of announcements) lines.push(`ANNOUNCEMENT: ${a.title}`, a.body || "", `By ${a.byName || a.by || "an officer"}`, "");
  for (const e of reminders) {
    const start = toDate(e.startsAt);
    lines.push(`STARTING SOON: ${e.title}`, `${start ? when(start) : "Soon"}${e.location ? " · " + e.location : ""}`, "");
  }
  lines.push(`Open the portal: ${APP_URL}`, "", "Turn these off under Settings in the portal.");
  return lines.join("\n");
}

const siteUrl = hash => `${APP_URL}#${hash}`;

async function sendPush(messages, tokens) {
  if (!tokens.length) return { sent: 0, stale: [] };
  if (DRY) {
    for (const message of messages) log("[dry run] push:", message.title, "->", tokens.length, "devices");
    return { sent: 0, stale: [] };
  }
  const { getMessaging } = await import("firebase-admin/messaging");
  let sent = 0;
  const stale = [];
  for (const message of messages) {
    for (let i = 0; i < tokens.length; i += 500) {
      const chunk = tokens.slice(i, i + 500);
      const result = await getMessaging().sendEachForMulticast({
        tokens: chunk,
        notification: { title: message.title, body: message.body },
        data: { url: message.url, tag: message.tag },
        webpush: { fcmOptions: { link: message.url } },
      });
      sent += result.successCount;
      result.responses.forEach((response, index) => {
        if (response.success) return;
        const code = response.error?.code || "";
        if (/not-registered|invalid-argument|invalid-registration|unregistered/i.test(code)) stale.push(chunk[index]);
      });
    }
  }
  return { sent, stale };
}

async function sendEmail({ to, name, announcements, reminders }) {
  if (DRY) {
    log("[dry run] email:", digestSubject({ announcements, reminders }), "->", to);
    return;
  }
  if (!process.env.BREVO_API_KEY) throw new Error("BREVO_API_KEY is not set");
  if (!SENDER_EMAIL) throw new Error("BREVO_SENDER is not set");
  if (!EMAIL_RE.test(SENDER_EMAIL))
    throw new Error(
      `BREVO_SENDER must be only the verified address, but it is "${SENDER_EMAIL.slice(0, 80)}". Set the secret to just the address, e.g. chapter@gmail.com`
    );
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: SENDER_NAME, email: SENDER_EMAIL },
      to: [{ email: to, name: name || undefined }],
      subject: digestSubject({ announcements, reminders }),
      htmlContent: digestHtml({ name, announcements, reminders }),
      textContent: digestText({ name, announcements, reminders }),
    }),
  });
  if (!response.ok) throw new Error(`Brevo ${response.status}: ${(await response.text()).slice(0, 300)}`);
}

async function main() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    log("FIREBASE_SERVICE_ACCOUNT is not set, so there is nothing to send. Follow the readme's notification setup.");
    return;
  }

  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(JSON.parse(raw)) });
  const db = getFirestore();
  const now = Date.now();

  if (TEST_EMAIL) {
    log(`test mode: sending one email to ${TEST_EMAIL}. No Firestore reads or writes.`);
    try {
      await sendEmail({
        to: TEST_EMAIL,
        name: "Test member",
        announcements: [
          { title: "Test announcement", body: "If this arrived, Brevo is set up correctly.", byName: SENDER_NAME },
        ],
        reminders: [],
      });
      log("test email: accepted by Brevo. Check the inbox and the spam folder.");
    } catch (error) {
      log("test email FAILED -", error.message);
      process.exitCode = 1;
    }
    return;
  }

  const [roster, tokens, anns, events] = await Promise.all([
    db.collection("roster").where("status", "==", "active").get(),
    db.collection("pushSubs").get(),
    db.collection("announcements").orderBy("at", "desc").limit(10).get(),
    db.collection("events").where("startsAt", "<=", new Date(now + REMIND_MINUTES * 60000)).get(),
  ]);

  const members = roster.docs.map(d => ({ email: d.id, ...d.data() })).filter(m => String(m.email || "").includes("@"));
  const tokenIds = tokens.docs.map(d => d.id);
  const announcements = freshAnnouncements(anns.docs.map(d => ({ id: d.id, ...d.data() })), now);
  const reminders = dueReminders(events.docs.map(d => ({ id: d.id, ...d.data() })), now);

  if (!announcements.length && !reminders.length) return log("nothing to send.");

  const messages = [
    ...announcements.map(a => ({
      title: `New announcement: ${a.title}`,
      body: String(a.body || "").slice(0, 140),
      tag: `announcement-${a.id}`,
      url: siteUrl("announcements"),
    })),
    ...reminders.map(e => ({
      title: `Starting soon: ${e.title}`,
      body: `${toDate(e.startsAt) ? when(toDate(e.startsAt)) : "Soon"}${e.location ? " · " + e.location : ""}`,
      tag: `event-${e.id}`,
      url: siteUrl("calendar"),
    })),
  ];

  const push = await sendPush(messages, tokenIds);
  log(`push: ${push.sent} delivered, ${push.stale.length} stale token(s)`);
  for (const id of push.stale) await db.collection("pushSubs").doc(id).delete();

  const emailReady = Boolean(process.env.BREVO_API_KEY && SENDER_EMAIL);
  if (!emailReady) {
    log("email: skipped. Add the BREVO_API_KEY and BREVO_SENDER repository secrets to turn it on (see the readme).");
    if (members.length)
      log("email: off, so these items get marked as sent anyway to avoid repeating push; clear notifiedAt/remindedAt in Firestore to replay them by email later.");
  } else {
    log(`email: sending to ${members.length} active member(s) via Brevo as ${SENDER_EMAIL}.`);
  }

  let emailed = 0;
  let failures = 0;
  const failed = new Set();
  for (const member of emailReady ? members : []) {
    if (member.notify === false || !member.email) continue;
    const mine = item => String(item.by || "").toLowerCase() === member.email;
    const theirs = announcements.filter(a => !mine(a));
    const theirReminders = reminders.filter(e => !mine(e));
    if (!theirs.length && !theirReminders.length) continue;
    if (emailed >= MAX_RECIPIENTS) {
      log(`stopping at ${MAX_RECIPIENTS} emails to stay inside the free daily allowance.`);
      break;
    }
    try {
      await sendEmail({ to: member.email, name: member.name, announcements: theirs, reminders: theirReminders });
      emailed++;
    } catch (error) {
      failures++;
      for (const a of theirs) failed.add(`a:${a.id}`);
      for (const e of theirReminders) failed.add(`e:${e.id}`);
      log("email failed for", member.email, "-", error.message);
    }
  }
  if (emailReady) log(`email: ${emailed} sent, ${failures} failed`);

  if (DRY) return log("[dry run] markers not written.");
  const annsToMark = announcements.filter(a => !failed.has(`a:${a.id}`));
  const remsToMark = reminders.filter(e => !failed.has(`e:${e.id}`));
  if (failed.size) log(`${failed.size} item(s) keep their marker unset so the next run retries them.`);
  if (!annsToMark.length && !remsToMark.length) return log("nothing marked.");
  const batch = db.batch();
  for (const a of annsToMark) batch.update(db.collection("announcements").doc(a.id), { notifiedAt: FieldValue.serverTimestamp() });
  for (const e of remsToMark) batch.update(db.collection("events").doc(e.id), { remindedAt: FieldValue.serverTimestamp() });
  await batch.commit();
  log("marked", annsToMark.length, "announcement(s) and", remsToMark.length, "reminder(s) as sent.");
}

async function selfTest() {
  const assert = (ok, label) => {
    console.log(ok ? "ok  " : "FAIL", label);
    if (!ok) process.exitCode = 1;
  };
  const now = Date.parse("2026-12-01T18:00:00Z");
  const events = [
    { id: "soon", startsAt: new Date(now + 30 * 60000).toISOString() },
    { id: "later", startsAt: new Date(now + 90 * 60000).toISOString() },
    { id: "started", startsAt: new Date(now - 5 * 60000).toISOString() },
    { id: "reminded", startsAt: new Date(now + 20 * 60000).toISOString(), remindedAt: "x" },
  ];
  assert(dueReminders(events, now).map(e => e.id).join() === "soon", "only the event inside the window is reminded");

  const anns = [
    { id: "new", title: "Retreat", body: "Bring <script>", at: new Date(now - 3600000).toISOString() },
    { id: "old", title: "Old news", at: new Date(now - 48 * 3600000).toISOString() },
    { id: "done", title: "Already sent", at: new Date(now).toISOString(), notifiedAt: "x" },
  ];
  assert(freshAnnouncements(anns, now).map(a => a.id).join() === "new", "only unsent recent announcements are picked");

  const html = digestHtml({ name: "Alex", announcements: [anns[0]], reminders: [] });
  assert(html.includes("Retreat") && !html.includes("<script>"), "digest escapes member-authored HTML");
  assert(digestSubject({ announcements: [anns[0]], reminders: [] }) === "Announcement: Retreat", "single announcement subject");
  assert(digestSubject({ announcements: anns.slice(0, 2), reminders: [] }).includes("2 chapter updates"), "digest subject for several items");
  assert(digestText({ name: "Alex", announcements: [anns[0]], reminders: [] }).includes("Open the portal"), "plain-text alternative is present");

  assert(parseSender("  Knight of the Temple <officers@example.com>\n").email === "officers@example.com", "sender display name is split off the address");
  assert(parseSender("  Knight of the Temple <officers@example.com>\n").name === "Knight of the Temple", "sender display name is kept as the sender name");
  assert(parseSender('"officers@example.com"').email === "officers@example.com", "a quoted sender is unquoted");
  assert(parseSender(" officers@example.com ").email === "officers@example.com", "a padded sender is trimmed");
  assert(!EMAIL_RE.test("Knight <officers@example.com>"), "a display-name string is not accepted as the sender address");

  // Brevo request shape and error reporting, with fetch stubbed so nothing is sent.
  if (SENDER_EMAIL && !DRY) {
    const realFetch = globalThis.fetch;
    const calls = [];
    try {
      globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        return new Response(JSON.stringify({ messageId: "self-test" }), { status: 201 });
      };
      await sendEmail({ to: "member@example.com", name: "Alex", announcements: [anns[0]], reminders: [] });
      const body = JSON.parse(calls[0].options.body);
      assert(calls[0].url === "https://api.brevo.com/v3/smtp/email", "email goes to the Brevo endpoint");
      assert(calls[0].options.headers["api-key"] === process.env.BREVO_API_KEY, "email sends the api-key header");
      assert(body.sender.email === SENDER_EMAIL && body.to[0].email === "member@example.com", "email payload has a sender and one recipient");
      assert(body.subject === "Announcement: Retreat" && body.htmlContent.includes("Retreat"), "email payload carries the digest");

      globalThis.fetch = async () => new Response('{"code":"unauthorized"}', { status: 401 });
      let message = "";
      try {
        await sendEmail({ to: "member@example.com", announcements: [anns[0]], reminders: [] });
      } catch (error) {
        message = error.message;
      }
      assert(/Brevo 401/.test(message), "a Brevo rejection shows the status in the log");
    } finally {
      globalThis.fetch = realFetch;
    }
  } else {
    console.log("skip  email checks (set BREVO_SENDER to include them)");
  }
  console.log("self-test complete");
}

if (process.argv.includes("--self-test")) selfTest();
else main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
