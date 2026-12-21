-- Per-job speeds for processing-time estimates, still one row per install per UTC day (no row per file, no job time):
--   transcription_runs   up to 20 "model:device:lang:length:speed" entries, comma-separated: the speech model id the
--                        job ran with, cuda | vulkan | cpu, the spoken-language setting (2-3 letter code or auto),
--                        the audio length (lt5m, 5-30m, 30-90m, ge90m) and work seconds per audio second (2 digits)
--   translation_runs     up to 20 "engine:lines:speed" entries: local | deepl | openai | gemini | claude | custom |
--                        mymemory, the subtitle line count (lt100, 100-500, 500-2000, ge2000) and seconds per line
--   estimate_hits        "bucket:count,..." with bucket (tr|tl)-(w10|w25|w50|over): how close time estimates came
-- Added columns only: older app versions leave them NULL. Never stored: file names, paths, subtitle or audio content,
-- titles, API keys, cloud model names, prompts, GPU model names, user names, IP addresses or the time of a job.
ALTER TABLE daily_installs ADD COLUMN transcription_runs TEXT;
ALTER TABLE daily_installs ADD COLUMN translation_runs TEXT;
ALTER TABLE daily_installs ADD COLUMN estimate_hits TEXT;
