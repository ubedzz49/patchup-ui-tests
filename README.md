# Patch Up UI tests

`./run.sh` drives real Chromium (fake camera and mic) through the P1 journey on http://localhost:8089: a family registers a case, the counsellor and scholar accept, times are proposed, picked and confirmed, the sitting is paid, the family and the scholar meet in LiveKit, the scholar ends it, chat reaches the panel, the other party opens their SMS link, and the admin console loads every tab. Screenshots go to `shots/`.

Needs Playwright (`PW_MODULE` points at it) and a seeded stack (`../api-tests/seed.sh`). `HEADED=1 ./run.sh` shows the browsers.

`flow-v2.mjs` (run by `run.sh` too) covers trust and safety: the scholar stops a live sitting, the admin reviews the chat and the real LiveKit recordings and confirms the report, the case closes for conduct, the other party reads the transcript from their SMS, and the family rates both experts (the low rating asks what went wrong). Screenshots go to `shots-v2/`.
