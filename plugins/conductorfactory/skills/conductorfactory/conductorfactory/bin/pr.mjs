#!/usr/bin/env node
// Factory pull request CLI. Prints JSON.
//
//   pr comment <PR> <file.md>      post a PR comment (factory prefix added)
//   pr evidence <PR> <summary.md> <file>… post the evidence summary on the PR; images and
//                                         videos are uploaded and shown inline, other files
//                                         listed by path (same shape as `issue evidence`)
//   pr feedback <PR> [sinceISO]    human comments/reviews since a time (default: 7 days)
//   pr show <PR>                   state, head sha, CI summary, human commit count
//   pr label <PR> <label>          add a label (created if missing)
//   pr unlabel <PR> <label>        remove a label

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "./lib/config.mjs";
import { addLabel, canAttach, commentWithFiles, isMedia, listPrFeedback, readPr, removeLabel, upsertComment } from "./lib/github-client.mjs";

const WEEK_AGO = () => new Date(Date.now() - 7 * 86400000).toISOString();

// Files that are not uploaded (logs, reports, or everything when gh is too old
// for --attach) stay in the workspace; the comment says where.
function evidenceMarkdown(summary, local) {
  if (!local.length) return summary.trim();
  const lines = [summary.trim(), "", "Other evidence files (on the factory machine, in the PR's workspace):"];
  for (const f of local) lines.push(`- \`${resolve(f)}\``);
  return lines.join("\n");
}

const commands = {
  comment: ([pr, file]) => upsertComment(pr, readFileSync(file, "utf8")),
  evidence([pr, summaryFile, ...files]) {
    const missing = files.filter((f) => !existsSync(f));
    if (missing.length) throw new Error(`No such evidence file: ${missing.join(", ")}`);
    if (files.length > config.limits.maxEvidenceFiles) throw new Error(`At most ${config.limits.maxEvidenceFiles} evidence files`);
    const upload = config.evidence.attach && canAttach() ? files.filter(isMedia) : [];
    const local = files.filter((f) => !upload.includes(f));
    const body = evidenceMarkdown(readFileSync(summaryFile, "utf8"), local);
    const c = upload.length ? commentWithFiles(pr, body, upload) : upsertComment(pr, body);
    return { ok: true, pr, commentId: c.id, url: c.url, uploaded: upload, local: local.map((f) => resolve(f)) };
  },
  feedback: ([pr, since]) => listPrFeedback(pr, since ?? WEEK_AGO()),
  show: ([pr]) => readPr(pr),
  label: ([pr, label]) => (addLabel(pr, label), { ok: true, pr, label }),
  unlabel: ([pr, label]) => (removeLabel(pr, label), { ok: true, pr, label }),
};

const [cmd, ...args] = process.argv.slice(2);
try {
  if (!commands[cmd]) throw new Error(`usage: pr <${Object.keys(commands).join("|")}> …`);
  console.log(JSON.stringify(commands[cmd](args), null, 2));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
