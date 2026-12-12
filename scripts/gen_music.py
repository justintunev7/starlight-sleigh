#!/usr/bin/env python3
"""Generate the game's background music with the local ACE-Step 1.5 model.

Run with the ACE-Step virtualenv python:
  <ace-step>/.venv/bin/python scripts/gen_music.py <ace-step-root> <out-dir>

Waits for the XL-SFT checkpoint download to finish, then renders two
instrumental tracks (title, game) as WAV files into <out-dir>.
"""

import glob
import os
import sys
import time

ACE = os.path.abspath(sys.argv[1])
OUT = os.path.abspath(sys.argv[2])
os.makedirs(OUT, exist_ok=True)
sys.path.insert(0, ACE)
os.chdir(ACE)
for k in ["http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"]:
    os.environ.pop(k, None)

DIT = "acestep-v15-xl-sft"
LM = "acestep-5Hz-lm-4B"
ckpt = os.path.join(ACE, "checkpoints")


def download_done():
    d = os.path.join(ckpt, DIT)
    shards = glob.glob(os.path.join(d, "model-0000*-of-00004.safetensors"))
    pending = glob.glob(os.path.join(ckpt, "**", "*.incomplete"), recursive=True)
    return len(shards) == 4 and not pending


while not download_done():
    print("waiting for checkpoint download...", flush=True)
    time.sleep(20)
print("checkpoints ready", flush=True)


def other_gpu_jobs():
    # Another ACE-Step job on the same GPU slows both and causes timeouts.
    import subprocess
    out = subprocess.run(["pgrep", "-f", "gen_noturbo.py|acestep.*generate"], capture_output=True, text=True).stdout.split()
    return [p for p in out if int(p) != os.getpid()]


while other_gpu_jobs():
    print("waiting for other ACE-Step job(s) to finish:", other_gpu_jobs(), flush=True)
    time.sleep(30)
print("GPU free", flush=True)

from acestep.handler import AceStepHandler  # noqa: E402
from acestep.llm_inference import LLMHandler  # noqa: E402
from acestep.inference import GenerationParams, GenerationConfig, generate_music  # noqa: E402

t0 = time.time()
dit = AceStepHandler()
msg, ok = dit.initialize_service(project_root=ACE, config_path=DIT, device="auto", offload_to_cpu=False)
print("DiT:", ok, msg, f"{time.time() - t0:.0f}s", flush=True)
if not ok:
    sys.exit(1)

t0 = time.time()
llm = LLMHandler()
msg, ok = llm.initialize(checkpoint_dir=ckpt, lm_model_path=LM, backend="mlx", device="auto", offload_to_cpu=False, dtype=None)
if not ok:
    print("MLX LM failed, trying pt:", msg, flush=True)
    msg, ok = llm.initialize(checkpoint_dir=ckpt, lm_model_path=LM, backend="pt", device="auto", offload_to_cpu=False, dtype=None)
print("LM:", ok, msg, f"{time.time() - t0:.0f}s", flush=True)
if not ok:
    sys.exit(1)

TRACKS = [
    dict(
        name="title",
        caption=(
            "Enchanting orchestral Christmas lullaby for a snowy night. A delicate celesta and "
            "glockenspiel melody floats over warm legato strings, soft harp arpeggios and gentle "
            "sleigh bells. Hushed wordless choir pads, a tender French horn countermelody, slow "
            "magical build, cinematic holiday film score, cozy and wondrous, instrumental."
        ),
        bpm=84,
        keyscale="D major",
        timesignature="4",
        duration=110,
    ),
    dict(
        name="game",
        caption=(
            "Upbeat festive orchestral adventure for flying a sleigh across the night sky. Bright "
            "jingling sleigh bells drive a galloping rhythm, playful pizzicato strings, soaring "
            "brass fanfares, sparkling glockenspiel runs, whimsical woodwinds and rolling timpani. "
            "Energetic, joyful, heroic holiday film score, catchy main theme, instrumental."
        ),
        bpm=148,
        keyscale="G major",
        timesignature="4",
        duration=150,
    ),
]

for tr in TRACKS:
    for attempt in range(2):
        t0 = time.time()
        params = GenerationParams(
            task_type="text2music",
            thinking=True,
            caption=tr["caption"],
            lyrics="[Instrumental]",
            instrumental=True,
            bpm=tr["bpm"],
            keyscale=tr["keyscale"],
            timesignature=tr["timesignature"],
            vocal_language="unknown",
            duration=tr["duration"],
            inference_steps=32,
            guidance_scale=7.0,
            seed=-1,
        )
        config = GenerationConfig(batch_size=1, audio_format="wav")
        save = os.path.join(OUT, tr["name"])
        os.makedirs(save, exist_ok=True)
        res = generate_music(dit, llm, params=params, config=config, save_dir=save)
        print(tr["name"], "ok" if res.success else "FAILED", f"{time.time() - t0:.0f}s", res.status_message if not res.success else "", flush=True)
        if res.success:
            for a in res.audios:
                print("  ->", a.get("path"), flush=True)
            break
        # A timed-out run may leave its worker thread busy on the GPU; do not retry on top of it.
        if "timed out" in (res.status_message or ""):
            sys.exit(2)
print("ALL DONE", flush=True)
