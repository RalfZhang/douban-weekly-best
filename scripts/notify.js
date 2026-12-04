#!/usr/bin/env node
// Send the result of a workflow run to Telegram.
// Env: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, REPORT_FILE, SITE_URL, RUN_URL,
//      COMMIT_OUTCOME, BUILD_OUTCOME, DEPLOY_OUTCOME.
// Without the Telegram variables it only prints the message.

import { readFile } from 'node:fs/promises';
import { buildMessage, sendTelegram } from '../src/notify.js';

const env = process.env;
let report = null;
if (env.REPORT_FILE) {
  try {
    report = JSON.parse(await readFile(env.REPORT_FILE, 'utf8'));
  } catch (err) {
    console.warn(`Could not read the report (${err.message}). Sending an error message.`);
  }
}

if (report && (report.status === 'skipped' || report.status === 'dry-run')) {
  console.log(`Status is "${report.status}": no message.`);
} else {
  const text = buildMessage(report, env);
  console.log(text);
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    console.log('\nTELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set: message not sent.');
  } else {
    await sendTelegram(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID, text);
    console.log('\nSent to Telegram.');
  }
}
