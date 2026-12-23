// SRT text as cues: parsing, times, joining the pieces of a long file and adding recovered lines.
const fs = require('fs');

const OVERLAP_DURATION = 5; // 5초 오버랩 (경계 자막 누락 방지)

function formatSrtTime(ms) {
  const hours = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${millis.toString().padStart(3, '0')}`;
}

// SRT 타임스탬프 조정 (오프셋 추가)
function adjustSrtTimestamps(srtContent, offsetSeconds) {
  if (offsetSeconds === 0) return srtContent;

  const lines = srtContent.split('\n');
  const result = [];

  // SRT 타임스탬프 형식: 00:00:00,000 --> 00:00:00,000 (시는 1~3자리 허용: 100시간+ 파일 대응)
  const timestampRegex = /(\d{1,3}):(\d{2}):(\d{2}),(\d{3}) --> (\d{1,3}):(\d{2}):(\d{2}),(\d{3})/;

  for (const line of lines) {
    const match = line.match(timestampRegex);
    if (match) {
      const startMs =
        (parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseInt(match[3])) * 1000 + parseInt(match[4]);
      const endMs =
        (parseInt(match[5]) * 3600 + parseInt(match[6]) * 60 + parseInt(match[7])) * 1000 + parseInt(match[8]);

      const newStartMs = startMs + Math.round(offsetSeconds * 1000);
      const newEndMs = endMs + Math.round(offsetSeconds * 1000);

      result.push(`${formatSrtTime(newStartMs)} --> ${formatSrtTime(newEndMs)}`);
    } else {
      result.push(line);
    }
  }

  return result.join('\n');
}

// 여러 SRT 파일 합치기 (중복 제거 포함)
// 오버랩 구간에서 같은 발화가 양쪽 세그먼트에 인식될 때, 워딩이 조금 달라도
// (예: 앞 트림 차이, 마침표 유무) 중복으로 판정한다. 근거리 창(1500ms) 안에서
// ① 완전 동일 ② substring 포함(기존) ③ bigram Dice ≥0.9 ④ 편집거리 비율 ≥0.85
// 중 하나면 중복으로 본다. 실제로 다른 대사가 묻히지 않도록 ③④ 임계값은 보수적으로.
function cueTextSimilarity(a, b, allowPartialSubstring = false) {
  if (a === b) return 1;
  const normalize = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  // substring 포함: 짧은 쪽(4자 이상)이 긴 쪽의 연속 부분 문자열이면 중복 후보.
  // allowPartialSubstring(잔재 큐 흡수)일 때만 길이 비율 게이트 없이 즉시 중복,
  // 일반 큐는 70% 이상 비율일 때만 인정해 반복 발화("Thanks" vs
  // "Thanks for watching")가 지워지지 않게 한다.
  if (Math.min(na.length, nb.length) >= 4) {
    const shorter = na.length < nb.length ? na : nb;
    const longer = na.length < nb.length ? nb : na;
    const ratio = Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
    if (longer.includes(shorter) && (allowPartialSubstring || ratio >= 0.7)) return 1;
  }
  // bigram Dice 계수
  const bigrams = (s) => {
    const set = new Set();
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
    return set;
  };
  const ga = bigrams(na);
  const gb = bigrams(nb);
  let inter = 0;
  for (const g of ga) if (gb.has(g)) inter++;
  const dice = (2 * inter) / (ga.size + gb.size || 1);
  if (dice >= 0.9) return dice;
  // Levenshtein 편집거리 비율 (문자열이 짧을수록 유의미, 64자 이하에서만 계산)
  if (na.length <= 64 && nb.length <= 64) {
    const dp = Array.from({ length: na.length + 1 }, (_, i) => [i, ...Array(nb.length).fill(0)]);
    for (let j = 0; j <= nb.length; j++) dp[0][j] = j;
    for (let i = 1; i <= na.length; i++) {
      for (let j = 1; j <= nb.length; j++) {
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (na[i - 1] === nb[j - 1] ? 0 : 1));
      }
    }
    const dist = dp[na.length][nb.length];
    const lev = 1 - dist / Math.max(na.length, nb.length);
    if (lev >= 0.85) return lev;
  }
  return 0;
}

// A cut often truncates one of the two passes over the overlap, so of two duplicates across a cut the longer wording
// is kept, with its own times. Which lines survive is decided in mergeSrtFiles and does not change here: a dropped
// duplicate only takes the place of the nearest kept cue it duplicates (another piece, start within 1.5 s; the nearest,
// not the first match, so that an earlier similar line stays), and only when that loses or repeats nothing:
//  - a kept cue that ended before the audio of the duplicate's piece began is an earlier line, which only its own
//    piece heard;
//  - when the kept cue's piece has another cue inside the duplicate's time, that piece split the same words over two
//    cues and already has them all.
//  - wording that is longer because it says the kept line more than once is a recognition loop, not the whole line.
function keepLongerWordingAcrossCut(keptEntries, droppedDuplicates, startTimes) {
  const wording = (text) => text.replace(/[^\p{L}\p{N}]+/gu, '');
  for (const dropped of droppedDuplicates) {
    let nearest = -1;
    let nearestGapMs = 1500;
    keptEntries.forEach((kept, j) => {
      const gapMs = Math.abs(kept.startMs - dropped.startMs);
      if (kept.chunk === dropped.chunk || gapMs >= nearestGapMs) return;
      if (kept.endMs <= startTimes[dropped.chunk] * 1000) return;
      if (cueTextSimilarity(dropped.text.trim(), kept.text.trim()) < 0.85) return;
      nearest = j;
      nearestGapMs = gapMs;
    });
    if (nearest < 0) continue;
    const kept = keptEntries[nearest];
    const longer = wording(dropped.text);
    const shorter = wording(kept.text);
    if (longer.length <= shorter.length || (shorter && longer.split(shorter).length > 2)) continue;
    const splitInKeptPiece = keptEntries.some(
      (other) =>
        other !== kept &&
        other.chunk === kept.chunk &&
        other.startMs >= dropped.startMs &&
        other.startMs < dropped.endMs
    );
    if (!splitInKeptPiece) keptEntries[nearest] = dropped;
  }
}

// A cue that the cut clamp in mergeSrtFiles leaves with under this many ms is dropped instead of kept as a 1 ms cue.
const MIN_CLAMPED_CUE_MS = 100;
function mergeSrtFiles(srtContents, startTimes) {
  const allEntries = [];

  // 세그먼트 경계 시각(ms): 다음 세그먼트 시작 = 이전 세그먼트 끝(오버랩 포함) 근처.
  // 고유사도(≥0.98) 중복의 창 확대는 이 경계 인접 구간에만 적용한다 — 미드-세그먼트의
  // 반복 발화('Okay.'/'Okay' 등 1.5~5초 간격)가 지워지지 않게 하려는 것이다(F1).
  const boundaryMs = startTimes.slice(1).map((t) => t * 1000);
  const nearSegmentBoundary = (ms) => boundaryMs.some((b) => Math.abs(ms - b) <= OVERLAP_DURATION * 1000);

  for (let i = 0; i < srtContents.length; i++) {
    const content = srtContents[i];
    const offsetSeconds = startTimes[i];
    const adjustedContent = adjustSrtTimestamps(content, offsetSeconds);

    // SRT 엔트리 파싱
    const entries = parseSrtEntries(adjustedContent);
    allEntries.push(...entries.map((e) => ({ ...e, chunk: i })));
  }

  // 시작 시간 기준 정렬
  allEntries.sort((a, b) => a.startMs - b.startMs);

  // 중복 제거 (오버랩 구간에서 같은 자막이 양쪽 세그먼트에 중복 인식됨)
  // 시간 + 텍스트 유사도 모두 확인하여 실제 다른 대사는 보존
  const uniqueEntries = [];
  const droppedCutDuplicates = [];
  for (const entry of allEntries) {
    const a = entry.text.trim();
    let duplicate = false;
    for (let j = 0; j < uniqueEntries.length; j++) {
      const existing = uniqueEntries[j];
      const b = existing.text.trim();
      if (!a || !b) continue;
      // 텍스트가 완전히 같거나 유사도가 매우 높은(≥0.98) 중복만 오버랩 창
      // (OVERLAP_DURATION=5초)까지 확대해 흡수한다. 경계에서 같은 자막이
      // 양쪽 세그먼트에 중복 인식되면 1.5초를 넘겨 떨어질 수 있기 때문(P1-4).
      // 단, 창 확대는 세그먼트 경계 인접 구간에만 적용한다. 유사도가 낮은 건
      // (반복 발화 "Thanks" vs "Thanks for watching")은 기존 1500ms 창을 유지해
      // 실제 다른 대사를 보존한다.
      const sim = cueTextSimilarity(a, b);
      const atBoundary = nearSegmentBoundary(existing.startMs) || nearSegmentBoundary(entry.startMs);
      const windowMs = atBoundary && sim >= 0.98 ? OVERLAP_DURATION * 1000 : 1500;
      if (Math.abs(existing.startMs - entry.startMs) >= windowMs) continue;
      // 1ms짜리 초단시간 큐가 오버랩 창 안에 겹치면 중복으로 흡수 (머지 경계 잔재 제거)
      const durMs = entry.endMs ? entry.endMs - entry.startMs : 0;
      const existingDurMs = existing.endMs ? existing.endMs - existing.startMs : 0;
      // 잔재 큐(5ms 이하)는 survivor가 될 수 없다 (MED-5):
      //  - 기존 큐가 잔재면 더 긴 entry로 교체해 잔재를 버린다.
      //  - entry가 잔재면 기존 큐에 흡수되어 버려진다.
      // 일반 큐끼리는 비율 게이트가 있는 유사도(≥0.85)만 적용해 반복 발화가
      // 지워지지 않게 한다.
      if (existingDurMs <= 5) {
        if (cueTextSimilarity(a, b, true) > 0) {
          if (durMs > existingDurMs) uniqueEntries[j] = entry;
          duplicate = true;
          break;
        }
        continue;
      }
      if (durMs <= 5) {
        if (cueTextSimilarity(a, b, true) > 0) {
          duplicate = true;
          break;
        }
        continue;
      }
      // 같은 조각 안의 비슷한 큐는 오버랩 중복이 아니라 반복 발화다. 30분 미만 파일처럼 그대로 둔다
      // (VAD 스냅이 시작을 늦춰 2.2초 간격이 1.3초가 되면서 실제 대사가 지워졌었다).
      if (sim >= 0.85 && existing.chunk !== entry.chunk) {
        duplicate = true;
        droppedCutDuplicates.push(entry);
        break;
      }
    }
    if (!duplicate) {
      uniqueEntries.push(entry);
    }
  }

  keepLongerWordingAcrossCut(uniqueEntries, droppedCutDuplicates, startTimes);

  // 조각 경계에서 앞 큐의 끝이 뒤 큐의 시작을 넘지 않게 한다. 조각의 음성은 다음 조각 시작 + 오버랩(5초)에서 끝나므로 그 뒤로도 못 간다.
  // (30:10.65에서 시작한 큐가 whisper 타임스탬프 때문에 30:15.20까지 늘어나 30:13.14의 다음 조각 큐와 겹쳤다.)
  // 같은 조각 안의 큐는 건드리지 않는다.
  // A cue left with under MIN_CLAMPED_CUE_MS is dropped, not shortened to 1 ms: it starts where a cue of the next piece
  // starts or where the audio of its own piece ends, and the next piece transcribed that part of the overlap too.
  // A cue the clamp does not shorten is never dropped, however short, and `end === next.start` is not an overlap.
  // The pair can also come the other way round: the next piece's cue starts just before the earlier piece's cue and
  // runs to its end or beyond (the earlier piece heard the line cut short). The earlier piece's cue goes then.
  const setEndMs = (entry, endMs) => {
    entry.endMs = endMs;
    entry.timestamp = `${formatSrtTime(entry.startMs)} --> ${formatSrtTime(endMs)}`;
  };
  // 잔재 큐를 다음 조각의 큐로 바꿔 넣으면 순서가 어긋날 수 있다. 자르기 전에 시작순(같으면 그대로)으로 되돌린다.
  uniqueEntries.sort((x, y) => x.startMs - y.startMs);
  // Walked from the last cue so that the cue before a dropped one is checked against the cue that follows it now.
  const mergedEntries = [];
  for (let i = uniqueEntries.length - 1; i >= 0; i--) {
    const entry = uniqueEntries[i];
    let next = mergedEntries[mergedEntries.length - 1];
    while (
      next &&
      next.chunk < entry.chunk &&
      next.startMs - entry.startMs < MIN_CLAMPED_CUE_MS &&
      entry.endMs > next.startMs &&
      entry.endMs >= next.endMs
    ) {
      mergedEntries.pop();
      next = mergedEntries[mergedEntries.length - 1];
    }
    let limitMs =
      entry.chunk + 1 < startTimes.length
        ? Math.round((startTimes[entry.chunk + 1] + OVERLAP_DURATION) * 1000)
        : Infinity;
    if (next && next.chunk !== entry.chunk) limitMs = Math.min(limitMs, next.startMs);
    if (entry.endMs > limitMs) {
      if (limitMs - entry.startMs < MIN_CLAMPED_CUE_MS) continue;
      setEndMs(entry, limitMs);
    }
    mergedEntries.push(entry);
  }
  mergedEntries.reverse();

  // SRT 형식으로 재생성
  let result = '';
  for (let i = 0; i < mergedEntries.length; i++) {
    const entry = mergedEntries[i];
    result += `${i + 1}\n`;
    result += `${entry.timestamp}\n`;
    result += `${entry.text}\n\n`;
  }

  return result.trim();
}

// 다시 받아쓴 큐(recovered: skippedSpeechChecker 결과)를 SRT에 시간순으로 끼워 번호를 다시 매긴다. 원래 큐는 바꾸지 않는다.
// 1.5초 안에서 시작하는 원래 큐와 글이 같으면(mergeSrtFiles의 중복 기준) 버리고, 앞 큐 끝과 다음 큐 시작 사이에 들어가게 자른다.
// A recovered cue left with under MIN_RECOVERED_CUE_MS (or under its own length if shorter) is dropped: it lies inside
// an existing cue and would otherwise become a 1 ms cue at that cue's end.
const MIN_RECOVERED_CUE_MS = 300;
function insertRecoveredCues(srtContent, recovered) {
  const original = parseSrtEntries(srtContent);
  const fresh = recovered.filter(
    (cue) =>
      !original.some(
        (o) => Math.abs(o.startMs - cue.startMs) < 1500 && cueTextSimilarity(o.text.trim(), cue.text.trim()) >= 0.85
      )
  );
  const cues = [...original, ...fresh].sort((a, b) => a.startMs - b.startMs);
  let prevEndMs = 0;
  const blocks = [];
  cues.forEach((cue, i) => {
    let timestamp = cue.timestamp;
    let endMs = cue.endMs;
    if (!timestamp) {
      const startMs = Math.max(cue.startMs, prevEndMs);
      const roomMs = Math.min(cue.endMs, cues[i + 1] ? cues[i + 1].startMs : Infinity) - startMs;
      if (roomMs < Math.min(MIN_RECOVERED_CUE_MS, cue.endMs - cue.startMs)) return;
      endMs = Math.max(startMs + 1, startMs + roomMs);
      timestamp = `${formatSrtTime(startMs)} --> ${formatSrtTime(endMs)}`;
    }
    prevEndMs = endMs;
    blocks.push(`${blocks.length + 1}\n${timestamp}\n${cue.text}\n`);
  });
  return blocks.join('\n');
}

// SRT 엔트리 파싱 헬퍼
function parseSrtEntries(srtContent) {
  const entries = [];
  const normalized = srtContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.trim().split(/\n\n+/);

  for (const block of blocks) {
    const lines = block.split('\n');
    if (lines.length >= 3) {
      const timestampLine = lines[1];
      const timestampRegex = /(\d{1,3}):(\d{2}):(\d{2}),(\d{3}) --> (\d{1,3}):(\d{2}):(\d{2}),(\d{3})/;
      const match = timestampLine.match(timestampRegex);

      if (match) {
        const startMs =
          (parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseInt(match[3])) * 1000 + parseInt(match[4]);
        const endMs =
          (parseInt(match[5]) * 3600 + parseInt(match[6]) * 60 + parseInt(match[7])) * 1000 + parseInt(match[8]);
        const text = lines.slice(2).join('\n');

        entries.push({
          startMs,
          endMs,
          timestamp: timestampLine,
          text,
        });
      }
    }
  }

  return entries;
}

// 부분/손상 SRT를 성공으로 오인하지 않도록: 파싱 가능한 큐 1개 이상 + 끝 개행.
function isCompleteSrt(p) {
  try {
    const c = fs.readFileSync(p, 'utf-8');
    if (!c.trim() || !c.endsWith('\n')) return false;
    return parseSrtEntries(c).length > 0;
  } catch (_) {
    return false;
  }
}

module.exports = {
  adjustSrtTimestamps,
  formatSrtTime,
  insertRecoveredCues,
  isCompleteSrt,
  mergeSrtFiles,
  OVERLAP_DURATION,
  parseSrtEntries,
};
