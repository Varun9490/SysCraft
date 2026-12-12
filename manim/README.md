# Manim scenes

Long-form concept videos rendered offline with [Manim Community](https://github.com/ManimCommunity/manim).
The web app does not depend on Python: the in-browser versions of these ideas are the
Remotion compositions under `src/components/explainers/remotion/`. These scenes are for
lecture cuts, embeds and exports where a full video is wanted.

## Setup (isolated venv)

```powershell
python -m venv .venv-manim
.venv-manim\Scripts\python -m pip install -r manim\requirements.txt
```

`ffmpeg` must be on PATH (it is on this machine).

## Render

```powershell
manim -pqh manim/scenes/queueing.py QueueExplosion
manim -pqh manim/scenes/consensus.py MajorityMatters
```

Output lands in `media/videos/<scene>/1080p60/`. Copy the MP4 into `public/explainers/`
if you want the static site to serve it.

## Scenes

| File | Scene | Teaches |
| --- | --- | --- |
| `scenes/queueing.py` | `QueueExplosion` | ρ → queue length → p99 blow-up (Little's law in motion) |
| `scenes/consensus.py` | `MajorityMatters` | Leader failure, election, partition, uncommitted rollback |
