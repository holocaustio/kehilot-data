/**
 * Bring www.yadkehilot.com up to date with this repository's main branch. Run by
 * .github/workflows/update-site.yml after every push; needs nothing installed.
 *
 * 1. The site compares itself with this repository and takes what changed (one call).
 * 2. A book published as a whole is too much for one call. The site then says, step by step, which
 *    record files it needs, and this sends them. Visitors keep the old version until the new one is
 *    complete, and a run that was cut off is continued by the next one.
 *
 * The site's side: lib/content/load-steps.ts in holocaustio/kehilot.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const { SITE, GITHUB_SHA, ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN } = process.env;
const allowSmaller = process.env.ALLOW_SMALLER === "true";
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const seconds = () => Math.round(performance.now() / 1000);
const say = (text) => console.log(`${String(seconds()).padStart(4)}s  ${text}`);

/** GitHub's signature on this run, renewed before it expires. The site needs no password. */
let identity = { token: "", at: -Infinity };
async function token() {
  if (performance.now() - identity.at < 120_000) return identity.token;
  const response = await fetch(`${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(SITE)}`, {
    headers: { authorization: `bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}` }, signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok) throw new Error(`GitHub gave no identity: ${response.status}`);
  identity = { token: (await response.json()).value, at: performance.now() };
  return identity.token;
}

/** Every call can safely be repeated, so a busy moment is waited out. */
async function call(name, body) {
  let problem;
  for (const pause of [0, 3, 10, 20, 30, 45]) {
    await wait(pause);
    try {
      const response = await fetch(`${SITE}/api/v1/content/${name}`, {
        method: "POST", signal: AbortSignal.timeout(120_000),
        headers: { authorization: `Bearer ${await token()}`, "content-type": "application/octet-stream" },
        body: body && gzipSync(JSON.stringify(body))
      });
      const text = await response.text();
      if (response.ok) return JSON.parse(text);
      problem = `${response.status} ${text.slice(0, 300)}`;
    } catch (error) {
      problem = error.message;
    }
    say(`${name}: ${problem}`);
  }
  throw new Error(`The site did not answer: ${problem}`);
}

async function sync() {
  let answer;
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    answer = await call("sync");
    // GitHub can take a moment to show the site a commit this new. A newer one is fine too.
    if (answer.head === GITHUB_SHA || attempt > 1) break;
    await wait(15);
  }
  for (const book of answer.books) if (!book.pending) say(`${book.community}: ${book.changed} changed, ${book.removed} removed`);
  return answer.waiting;
}

const git = (...args) => execFileSync("git", args, { cwd: "data-files", stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });
let checkedOut = "";
/** The files of one folder at one commit, and nothing else of this large repository. */
function checkOut(commit, dir) {
  if (checkedOut === `${commit}:${dir}`) return;
  if (!fs.existsSync("data-files")) {
    fs.mkdirSync("data-files");
    git("init", "-q");
    git("remote", "add", "origin", `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}.git`);
  }
  git("fetch", "-q", "--depth=1", "--filter=blob:none", "origin", commit);
  git("sparse-checkout", "set", "--no-cone", `/${dir}/`);
  git("checkout", "-q", "-f", "--detach", commit);
  checkedOut = `${commit}:${dir}`;
}

const AT_ONCE = 3, BYTES = 2_000_000;
async function send({ community, commit, dir, ids }) {
  checkOut(commit, dir);
  const batches = [];
  let files = null, size = 0;
  for (const id of ids) {
    const text = fs.readFileSync(path.join("data-files", dir, `${id}.json`), "utf8"), bytes = Buffer.byteLength(text);
    if (!files || size + bytes > BYTES) { files = {}; size = 0; batches.push(files); }
    files[id] = text; size += bytes;
  }
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let batch = batches.shift(); batch; batch = batches.shift()) await call("load", { community, files: batch });
  }));
}

/** Load every book that waits. Returns what a person has to look at. */
async function load() {
  const stopped = new Map();
  let same = 0, last = "";
  for (;;) {
    const step = await call("load", { skip: [...stopped.keys()], allowSmaller });
    if (step.do === "nothing") return stopped;
    const now = step.do === "send" ? `${step.community}: ${step.left} records left` : `${step.community}: ${step.note || step.reason}`;
    if (!now.includes("search: ")) say(now);
    // Work that does not get smaller would go on for ever.
    same = now === last && step.do === "send" ? same + 1 : 0;
    last = now;
    if (step.do === "stop" || same >= 3) stopped.set(step.community, step.reason || "its files do not arrive");
    else if (step.do === "send") await send(step);
  }
}

let waiting = await sync();
let stopped = new Map();
// Whatever was merged while a book was loading comes with the comparison after it.
for (let round = 1; waiting.length && round <= 3; round += 1) {
  say(`To load: ${waiting.map((book) => `${book.community} (${book.pending})`).join(", ")}`);
  stopped = await load();
  waiting = await sync();
  if (waiting.every((book) => stopped.has(book.community))) break;
}
if (!waiting.length) say("The site is up to date.");
for (const book of waiting) {
  const reason = stopped.get(book.community) || book.pending;
  const help = reason.includes("smaller") ? " If that is right, choose Run workflow and tick \"Show a book even if it became smaller\"." : "";
  console.log(`::error::${book.community} still shows its previous version: ${reason}.${help}`);
  process.exitCode = 1;
}
