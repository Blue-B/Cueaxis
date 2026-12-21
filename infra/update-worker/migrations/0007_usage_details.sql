-- From 2.6.5, still one row per install per UTC day (no row per file, no job time):
--   gpu_family           NVIDIA only: the architecture family from the compute capability, pascal | volta | turing |
--                        ampere | ada | hopper | blackwell | other (which generation, next to the vram_gb step)
--   transcription_runs   up to 20 "model:device:lang:length:speed" entries, comma-separated: the speech model id the
--                        job ran with, cuda | vulkan | cpu, the spoken-language setting (2-3 letter code or auto),
--                        the audio length (lt5m, 5-30m, 30-90m, ge90m) and work seconds per audio second (2 digits)
--   translation_runs     up to 20 "engine:lines:speed" entries: local:<local model id> | deepl | openai | gemini |
--                        claude | custom | mymemory, the subtitle line count (lt100, 100-500, 500-2000, ge2000) and
--                        seconds per line
--   local_model_failures up to 8 "model:code:count" entries: failed jobs with a LOCAL_MODEL_* code per local model id
--   downloads            first-run downloads, up to 12 "step-result:count" entries: step sm (speech model), np (NVIDIA
--                        pack) or lm (local translation model), result ok or a short failure code (ENOSPC, 404, ...)
--   jobs_started         jobs started since the previous ping (minus jobs_ok and failures: stopped or abandoned)
--   estimate_hits        "bucket:count,..." with bucket (tr|tl)-(w10|w25|w50|over): how close time estimates came
-- Added columns only: older app versions leave them NULL. Never stored: file names, paths, subtitle or audio content,
-- titles, API keys, cloud model names, prompts, GPU model names, user names, IP addresses or the time of a job.
ALTER TABLE daily_installs ADD COLUMN transcription_runs TEXT;
ALTER TABLE daily_installs ADD COLUMN translation_runs TEXT;
ALTER TABLE daily_installs ADD COLUMN estimate_hits TEXT;
ALTER TABLE daily_installs ADD COLUMN gpu_family TEXT;
ALTER TABLE daily_installs ADD COLUMN local_model_failures TEXT;
ALTER TABLE daily_installs ADD COLUMN downloads TEXT;
ALTER TABLE daily_installs ADD COLUMN jobs_started INTEGER;
