#!/usr/bin/env node
'use strict';

/**
 * scripts/getGmailToken.js
 * One-time script to generate your Gmail OAuth2 refresh token.
 *
 * Run: node scripts/getGmailToken.js
 * Requires: GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in .env
 *
 * Steps:
 *   1. Creates an OAuth2 client
 *   2. Prints an authorisation URL — open it in your browser
 *   3. You paste the code back here
 *   4. Prints your GMAIL_REFRESH_TOKEN — add it to .env
 */

require('dotenv').config();
const { google }   = require('googleapis');
const readline     = require('readline');

const { GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_USER } = process.env;

if (!GMAIL_CLIENT_ID || !GMAIL_CLIENT_SECRET) {
  console.error('\n❌  GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET must be set in .env first.');
  console.error('    See README → "Setting Up Gmail OAuth2" for instructions.\n');
  process.exit(1);
}

// Scope: full Gmail access (needed for both sending and IMAP-style reads via API)
const SCOPES = ['https://mail.google.com/'];

const oauth2Client = new google.auth.OAuth2(
  GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET,
  'urn:ietf:wg:oauth:2.0:oob' // out-of-band — no redirect server needed
);

const authUrl = oauth2Client.generateAuthUrl({
  access_type: 'offline',
  scope:       SCOPES,
  prompt:      'consent', // force consent screen so we always get a refresh_token
});

console.log('\n📧  Gmail OAuth2 Token Generator');
console.log('═'.repeat(50));
console.log('\n Step 1 — Open this URL in your browser:\n');
console.log('  ' + authUrl);
console.log('\n Step 2 — Sign in as:', GMAIL_USER || '<your Gmail address>');
console.log(' Step 3 — Grant access, copy the code shown.\n');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

rl.question(' Paste the authorization code here: ', async (code) => {
  rl.close();
  try {
    const { tokens } = await oauth2Client.getToken(code.trim());

    if (!tokens.refresh_token) {
      console.error('\n⚠️   No refresh_token returned.');
      console.error('    This usually means you already authorised this app.');
      console.error('    Go to https://myaccount.google.com/permissions, revoke access, then run this script again.\n');
      process.exit(1);
    }

    console.log('\n✅  Success! Add this line to your .env:\n');
    console.log(`GMAIL_REFRESH_TOKEN=${tokens.refresh_token}\n`);
    console.log('⚠️   Keep this token secret — it grants full Gmail access.');
    console.log('    Never commit it to git.\n');
  } catch (err) {
    console.error('\n❌  Error exchanging code for token:', err.message);
    console.error('    Make sure you copied the full code without spaces.\n');
    process.exit(1);
  }
});
