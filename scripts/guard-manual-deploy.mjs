#!/usr/bin/env node
/**
 * ROADMAP DEP-1 / DEP-2 / RC-9.
 *
 * `npm run deploy` used to be a bare `firebase deploy`, which skips the two
 * mutations CI performs on public/ before uploading:
 *
 *   1. generating public/firebase-config.js  — it is gitignored, so a manual
 *      deploy from a clean checkout uploads the site WITHOUT it. app.js:136
 *      then throws, the chrome never un-hides, and the 6s loader fade masks the
 *      failure. Production goes blank with no error.
 *
 *   2. stamping CACHE_VERSION in public/sw.js — without it the service worker
 *      ships the literal 'ft-shell-BUILD_TIMESTAMP'. Its activate handler
 *      deletes every cache starting with 'ft-shell-' that is not the current
 *      name, so it wipes every real timestamped cache. Users then oscillate
 *      between full cache rebuilds as CI and manual deploys alternate.
 *
 * Deploys go through CI (push to main). This guard makes that explicit instead
 * of leaving a loaded footgun in package.json.
 */

const RED = '\x1b[31m', BOLD = '\x1b[1m', DIM = '\x1b[2m', OFF = '\x1b[0m';

console.error(`
${RED}${BOLD}Manual deploy is disabled.${OFF}

${BOLD}Deploy by pushing to main.${OFF} GitHub Actions performs two steps that a local
\`firebase deploy\` skips, and skipping either one breaks production:

  ${DIM}1.${OFF} generates ${BOLD}public/firebase-config.js${OFF} (gitignored)
     → without it the deployed app is a blank page with no error
  ${DIM}2.${OFF} stamps ${BOLD}CACHE_VERSION${OFF} in public/sw.js
     → without it the service worker wipes every real cache on activate

If you genuinely need to deploy by hand, run both steps first:

  ${BOLD}npm run gen:config${OFF}
  ${BOLD}BUILD_TS=\$(date -u +%Y%m%d%H%M%S) && sed -i '' "s/BUILD_TIMESTAMP/\${BUILD_TS}/g" public/sw.js${OFF}
  ${BOLD}npx firebase deploy${OFF}
  ${DIM}# then: git checkout public/sw.js   (don't commit the stamp)${OFF}

See docs/internal/DEPLOYMENT.md
`);

process.exit(1);
