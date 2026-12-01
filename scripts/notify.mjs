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
const SENDER_NAME = process.env.BREVO_SENDER_NAME || "Knight of the Holy Temple";
const SENDER_EMAIL = process.env.BREVO_SENDER || "";
const DRY = process.env.DRY_RUN === "1";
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
  if (!SENDER_EMAIL) return log("BREVO_SENDER is not set — email skipped.");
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
  if (!process.env.BREVO_API_KEY) log("BREVO_API_KEY is not set — push only, no email.");

  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(JSON.parse(raw)) });
  const db = getFirestore();
  const now = Date.now();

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

  let emailed = 0;
  let failures = 0;
  for (const member of members) {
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
      log("email failed for", member.email, "-", error.message);
    }
  }
  log(`email: ${emailed} sent, ${failures} failed`);

  if (DRY) return log("[dry run] markers not written.");
  const batch = db.batch();
  for (const a of announcements) batch.update(db.collection("announcements").doc(a.id), { notifiedAt: FieldValue.serverTimestamp() });
  for (const e of reminders) batch.update(db.collection("events").doc(e.id), { remindedAt: FieldValue.serverTimestamp() });
  await batch.commit();
  log("marked", announcements.length, "announcement(s) and", reminders.length, "reminder(s) as sent.");
}

function selfTest() {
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
  console.log("self-test complete");
}

if (process.argv.includes("--self-test")) selfTest();
else main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
