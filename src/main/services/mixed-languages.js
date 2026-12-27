// Whisper writes a file in the one language it detects at the start and leaves out most speech in another one, with
// sentences of its own language next to it. Heard again in short pieces, each in its own language, 14 clips that
// alternate between two languages lost 14 of 154 sentences instead of 60. No state here: transcription.js runs whisper.
const { parseSrtEntries } = require('./srt-cues');

const PIECE_MAX_MS = 10000; // 15 s pieces lost 23 sentences and 6 s pieces 13, with a quarter more pieces to run
const PIECE_MIN_MS = 1500; // too little speech to name a language
const SURE = 0.9; // of 161 pieces in one language none was named wrong; the 4 less sure ones keep the main language

// Speech pieces of up to PIECE_MAX_MS that start and end at pauses. One stretch without a pause can be longer.
function speechPieces(vadSegments) {
  const pieces = [];
  for (const { start, end } of vadSegments) {
    const last = pieces[pieces.length - 1];
    if (last && end - last.start <= PIECE_MAX_MS) last.end = Math.max(last.end, end);
    else pieces.push({ start, end });
  }
  return pieces;
}

// Positions of `count` pieces spread over the file: one in the middle of each equal part.
function samplePositions(length, count) {
  if (length <= count) return Array.from({ length }, (_, i) => i);
  return Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) * length) / count));
}

// heard: { language, p } or undefined when the detection gave nothing for the piece.
function otherLanguage(piece, heard, mainLanguage) {
  if (!heard || heard.p < SURE || piece.end - piece.start < PIECE_MIN_MS) return null;
  return heard.language === mainLanguage ? null : heard.language;
}

// True when at least one piece is named for sure and every such piece is in a language outside `languages` (a Set).
// Counting unsure pieces too (3 of 4) ended more, but also 5 of 158 sets in a supported language with the tiny model, 2
// with base and 2 of 18 film stretches with small. Loud noise over Greek was Russian at 0.78 to base, so SURE stays.
function onlyOtherLanguages(heard, languages) {
  const sure = heard.filter(({ p }) => p >= SURE);
  return sure.length > 0 && !sure.some(({ language }) => languages.has(language));
}

// The pieces to write again, each with its language: those in another language and the one on either side, because the
// main transcription also loses sentences where the language changes.
function piecesToRedo(pieces, heard, mainLanguage) {
  const other = pieces.map((piece, i) => otherLanguage(piece, heard[i], mainLanguage));
  return pieces
    .map((piece, i) => ({ ...piece, language: other[i] || mainLanguage }))
    .filter((_, i) => other[i - 1] || other[i] || other[i + 1]);
}

// The SRT without the cues that lie at least half inside the ranges ([{ start, end }] ms, in order, not overlapping).
function dropCuesInside(srt, ranges) {
  const inside = (cue) =>
    ranges.reduce((sum, r) => sum + Math.max(0, Math.min(cue.endMs, r.end) - Math.max(cue.startMs, r.start)), 0);
  return parseSrtEntries(srt)
    .filter((cue) => inside(cue) < 0.5 * Math.max(1, cue.endMs - cue.startMs))
    .map((cue, i) => `${i + 1}\n${cue.timestamp}\n${cue.text}\n`)
    .join('\n');
}

// whisper-cli -dl on several files: one answer per input, in order. Nothing when an input gave none, because the
// answers could not be matched to the pieces.
function detectionsFromLog(log, inputs) {
  const found = [...String(log).matchAll(/auto-detected language: ([a-z]{2,3}) \(p = ([\d.]+)\)/g)];
  return found.length === inputs ? found.map((m) => ({ language: m[1], p: Number(m[2]) })) : [];
}

module.exports = {
  detectionsFromLog,
  dropCuesInside,
  onlyOtherLanguages,
  otherLanguage,
  piecesToRedo,
  samplePositions,
  speechPieces,
};
