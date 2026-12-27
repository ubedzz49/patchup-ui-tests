#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
get() { grep -m1 "^$1=" ~/.patchup/secrets.env | cut -d= -f2-; }
export ADMIN_USERNAME="$(get ADMIN_USERNAME)" ADMIN_PASSWORD="$(get ADMIN_PASSWORD)"
export PW_MODULE="${PW_MODULE:-$HOME/.npm/_npx/e41f203b7505f1fb/node_modules/playwright}"
rm -rf shots
node flow.mjs
[ "${V2:-1}" = "1" ] && rm -rf shots-v2 && node flow-v2.mjs
[ "${VERIFY:-1}" = "1" ] && rm -rf shots-verify && node flow-verify.mjs
[ "${STALL:-1}" = "1" ] && rm -rf shots-stall && node flow-stall.mjs
[ "${PANEL:-1}" = "1" ] && rm -rf shots-panel && node flow-panel.mjs
[ "${REACH:-1}" = "1" ] && rm -rf shots-reach && node flow-reach.mjs
[ "${SCALE:-1}" = "1" ] && rm -rf shots-scale && node flow-scale.mjs
[ "${V6:-1}" = "1" ] && rm -rf shots-v6 && node flow-v6.mjs
[ "${V7:-1}" = "1" ] && rm -rf shots-v7 && node flow-v7.mjs
