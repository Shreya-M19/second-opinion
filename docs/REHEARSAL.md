# Pre-Demo Rehearsal Checklist

- [ ] **T−30 min:** Open the deployed Cloud Run URL once to warm the container and verify `/api/health` returns `ok`.
- [ ] **T−15 min (only if using `IMAGE_PROVIDER=medgemma`):** Start `colab/medgemma_worker.ipynb` on a T4 GPU and run `uv run --directory backend python ../scripts/check_worker.py` to confirm heartbeat `< 30 s`. If Colab disconnects, switch `IMAGE_PROVIDER=gemini` explicitly and state it out loud.
- [ ] Grant browser microphone permission on the deployed HTTPS domain and test speaker output volume.
- [ ] Set browser zoom to **100%** at `1440×900` or `1920×1080`, and close heavy background apps on the 8 GB MacBook M1.
- [ ] Complete **3 timed 90-second rehearsals** end-to-end (Compare → Review → Save → Download PDF) and verify the backup MP4 recording plays cleanly.
