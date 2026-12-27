#!/usr/bin/env bash
# Two sides of a one-on-one, spoken by Piper, used as fake microphones so the AI notes flow
# transcribes real speech. Needs Piper + voices (Unblur's demo venv by default) and ffmpeg.
set -euo pipefail
cd "$(dirname "$0")"
PIPER_DIR="${PIPER_DIR:-$HOME/Downloads/Unblur-Implementation/investor-demo-src}"
say() { # voice, text, out, lead-in seconds
  "$PIPER_DIR/.venv/bin/piper" -m "$PIPER_DIR/voices/$1.onnx" -f /tmp/patchup-say.wav --length-scale 1.05 --sentence-silence 0.4 <<<"$2" >/dev/null 2>&1
  # 16 kHz mono, a lead-in, then silence to 60 s so the fake mic doesn't loop mid-sitting
  ffmpeg -y -v error -i /tmp/patchup-say.wav -af "adelay=${4}s:all=1,apad=whole_dur=60" -ar 16000 -ac 1 "$3"
}
say en_GB-cori-high "When Ammi fell ill, I took every decision on my own, because I was scared. I never meant to push Rashid out. I miss my brother. I want us to sit together at Eid again, like we used to." sana.wav 2
say en_US-lessac-high "Thank you for telling me this, Sana. It sounds like fear made you carry everything alone. What would you most like Rashid to understand about those weeks?" scholar.wav 20
ls -la *.wav
