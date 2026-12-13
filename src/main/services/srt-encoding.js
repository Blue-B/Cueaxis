'use strict';

// Which legacy code page a subtitle file that is not UTF-8 was saved in. Each candidate must decode the whole file
// strictly, and then its text lines (not the ASCII numbers and timecodes) must read like text of that code page's
// language. Only a candidate clearly ahead of every other is taken: a wrong guess would save a garbled subtitle as a
// finished one, so an unclear file is refused (null) and the job stops with SRT_ENCODING.

// Letters each language of a single-byte code page uses beyond ASCII; a file's letters should fit one language. ¿ and
// ¡ open Spanish sentences and count as Spanish letters here.
const WESTERN_LETTERS = {
  de: 'äöüß',
  fr: 'àâæçéèêëîïôœùûüÿ',
  es: 'áéíñóúü¿¡',
  it: 'àèéìíîòóù',
  pt: 'áâãàçéêíóôõú',
  nl: 'áéèëïóöü',
  sv: 'åäöé',
  da: 'æøåé',
  ca: 'àçéèíïòóúü',
};
const CENTRAL_LETTERS = {
  pl: 'ąćęłńóśźż',
  cs: 'áčďéěíňóřšťúůýž',
  sk: 'áäčďéíĺľňóôŕšťúýž',
  hu: 'áéíóöőúüű',
  ro: 'ăâîşţșț',
  hr: 'čćđšž',
  de: 'äöüß',
};

const CANDIDATES = [
  { encoding: 'euc-kr', label: 'CP949', script: 'ko' },
  { encoding: 'shift_jis', label: 'Shift-JIS', script: 'ja' },
  { encoding: 'euc-jp', label: 'EUC-JP', script: 'ja' },
  { encoding: 'gb18030', label: 'GB18030', script: 'zh' },
  { encoding: 'big5', label: 'Big5', script: 'zh' },
  {
    encoding: 'windows-1252',
    label: 'Windows-1252',
    script: 'latin',
    languages: WESTERN_LETTERS,
    oneLetterWords: 'àèéò',
  },
  { encoding: 'windows-1250', label: 'Windows-1250', script: 'latin', languages: CENTRAL_LETTERS, oneLetterWords: '' },
  { encoding: 'windows-1251', label: 'Windows-1251', script: 'cyrillic', oneLetterWords: 'авикосуяії' },
];

// Frequent Hangul syllables of everyday Korean. Text read from another code page as CP949 gives syllables picked
// almost at random from the 2,350 of KS X 1001, few of them in this list.
const COMMON_HANGUL = new Set(
  '가각간갈감갑강같개거걱건걸검것게겠겨격견결경계고곡곤골공과관광괜교구국군굴권귀그근글금기긴길김까깐깨께꼬꾸꿈끄끝끼' +
    '나난날남납낫내냐너넌널넘넣네녀년녕노놀농높놓누눈느는늘능니닌님다닥단닫달담답당대댁더던덜데도독돈돌동돼되된될두둘뒤드든' +
    '들듯등디따딱때떠떤떻또똑뜻라락란람랑래랬러럭런럴럼럽렇레려력련렵렸로록론롭료루류르른를름리린릴림립마막만많말맘맙맛망맞' +
    '매맨머먹먼멀멋메며면명몇모목몰몸못무문물뭐뭔뭘므미민밀밖반받발밤밥방배백버번벌범법벽변별병보복본볼봐봤부북분불비빠빨' +
    '빼뻔뿐사산살삼상새색생서석선설성세셔셨소속손솔송수숙순술숨쉬스슨슬습시식신실싫심십싶싸써쓰씨씩아악안않알암았앞애야약' +
    '양얘어억언얼엄업없었에엔여역연열염였영예오옥온올옵와완왔왜외요욕용우운울움웃워원월웠위유으은을음응의이익인일읽잃임입' +
    '있잊자작잔잘잠잡장재저적전절점접정제져졌조족존좀종좋죄죠주죽준줄중줘즈즉즐증지직진질짐집짓짜짝째쪽쯤찌차착찬찮참창찾' +
    '채책처천철첫청체쳐초총최추축출충취치친칠침카커케코크큰키타탄태터턴테토통투트특티파판팔패퍼편평포표푸품프플피필하학한' +
    '할함합항해했행향허헤혀현형호혹혼화확환활황회후훈휴흐흔흥희히힘'
);

// Frequent Chinese characters of everyday speech, in simplified and traditional forms. Text read from another code
// page as GB18030 or Big5 gives characters picked almost at random from thousands, few of them in this list.
const COMMON_HANZI = new Set(
  '的一是不了人我在有他这中大来上国个到说们为子和你地出道也时年得就那要下以生会自着去之过家学对可她里后小么心多天而能好都' +
    '然没日于起还发成事只作当想看文无开手十用主行方又如前所本见经头面公同三已老从动两长知民样现分将外但身些与高意进把法此实' +
    '回二理美点月明其种声全工己话儿者向情部正名定女问力机给等几很业最间新什打便位因重被走电四第门相次东海口使教西再平真听' +
    '世气信北少关并内加化由却代产入先山五太水万市眼体别处总才场师书比住员九笑性通目报立马命张活难神数件安表原车白应路期叫' +
    '死常提感金何更反合放做系计或司利受光王果亲界及今京务制解各任至清物台记边共风战干接它许八特觉望直服林题建南度色字请交' +
    '爱让认算论百吃义科怎元社结六功指思非流每青管夫连远资队跟带花快条院变联言往该领传近留红决周保达办运半候七必城父强步完' +
    '深区即求品转量空众轻程告语英基满写呢识极令黄收脸钱倒未持取设始双越史千片容像找友孩站广改形早房音火际首单据导影失拿网' +
    '香似专若弟谁校读飞观争究包组造落视喜离虽坐集宝谈拉黑且随格尽讲布杀微怕母调根曾准团段终乐切级精哪官示冷吗吧啊呀哦嗯哈' +
    '喂哥姐妈爸谢错慢晚昨帮忙跑睡醒喝玩买卖朋午饭菜热累饿病医休' +
    '這們個來說會還讓給對過麼嗎沒裡時後見經頭動長現樣將實點種聲話兒問機幾業間電門東氣聽關內產軍報馬張難數車應親務記邊戰' +
    '許覺題統愛認論義結條遠資隊帶變聯權領傳紅決護達辦運區轉輕語滿寫識黃錢歷雙廣議導網專飛觀爭組視濟離雖寶談隨盡講殺調團終' +
    '樂級謝錯別幫為國從無開學發當體處總場師書員華媽歡飯買賣熱醫'
);

// Punctuation and symbols every candidate may show; they count neither for nor against it.
function isNeutral(code) {
  return (
    code === 0xa0 ||
    code === 0xab ||
    code === 0xbb ||
    code === 0xb0 ||
    (code >= 0x2010 && code <= 0x2027) ||
    (code >= 0x2669 && code <= 0x266c) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff01 && code <= 0xff60) ||
    code === 0x30fb ||
    (code >= 0x2190 && code <= 0x2193) ||
    (code >= 0x25a0 && code <= 0x25ff) ||
    code === 0x2605 ||
    code === 0x2606 ||
    code === 0x203b
  );
}

const isHangul = (code) => code >= 0xac00 && code <= 0xd7a3;
const isJamo = (code) => code >= 0x3131 && code <= 0x318e;
const isKana = (code) => code >= 0x3041 && code <= 0x30ff && code !== 0x30fb;
const isHanzi = (code) => code >= 0x4e00 && code <= 0x9fff;
const isCyrillic = (code) => code >= 0x0400 && code <= 0x045f;
const isAsciiLetter = (ch) => /^[A-Za-z]$/.test(ch);
const isLetter = (ch) => /^\p{L}$/u.test(ch);

// The text of the cues: no cue numbers, no timecode lines.
function cueTextLines(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() && !/^\s*\d+\s*$/.test(line) && !line.includes('-->'))
    .join('\n');
}

// How well the text lines read in a CJK script: the share of their characters in that script (coverage, where one
// character of another script or a stray symbol weighs as much as three good ones) times how common those characters
// are, compared with what ordinary subtitles of that language show.
function scoreCjk(chars, script) {
  let letters = 0;
  let typical = 0;
  let bad = 0;
  chars.forEach((ch, index) => {
    const code = ch.codePointAt(0);
    if (code < 0x80 || isNeutral(code)) return;
    // A character between two Latin letters is a byte pair from an accented letter, not text. One right next to a
    // Latin word happens ("TV에서", "OK吗") but says little about the language, so it does not count as typical.
    const afterLatin = isAsciiLetter(chars[index - 1] || '');
    const beforeLatin = isAsciiLetter(chars[index + 1] || '');
    // Korean chat-style jamo (ㅋㅋ, ㅠㅠ) are Korean text too, though never typical of it.
    const inScript =
      script === 'ko'
        ? isHangul(code) || isJamo(code)
        : script === 'ja'
          ? isKana(code) || isHanzi(code)
          : isHanzi(code);
    if (inScript && !(afterLatin && beforeLatin)) {
      letters++;
      if (afterLatin || beforeLatin) return;
      if (script === 'ko' ? COMMON_HANGUL.has(ch) : script === 'ja' ? isKana(code) : COMMON_HANZI.has(ch)) typical++;
    } else {
      bad++;
    }
  });
  if (!letters) return 0;
  // Full marks from this share of typical characters on: 60% common Hangul, 20% kana, 40% common hanzi. Ordinary
  // subtitles are well above these; a misread file is far below (scripts/test-srt-encodings.js).
  const expected = { ko: 0.6, ja: 0.2, zh: 0.4 }[script];
  return (letters / (letters + 3 * bad)) * Math.min(1, typical / letters / expected);
}

// How well the text lines read in a single-byte code page: accented letters must sit in real words (no symbol or
// digit-like sign inside a word, no capital after a small letter, no word of only accented letters, one script per
// word), and together they should fit one language of that code page.
function scoreAlphabet(chars, candidate) {
  const languages = candidate.languages ? Object.values(candidate.languages) : null;
  const inScript = (ch) => (languages ? !isCyrillic(ch.codePointAt(0)) : isCyrillic(ch.codePointAt(0)));
  const good = [];
  let bad = 0;
  let asciiLetters = 0;
  let index = 0;
  while (index < chars.length) {
    const ch = chars[index];
    const code = ch.codePointAt(0);
    if (isLetter(ch)) {
      let end = index;
      while (end < chars.length && isLetter(chars[end])) end++;
      const word = chars.slice(index, end);
      const extra = word.filter((letter) => letter.codePointAt(0) >= 0x80);
      const ascii = word.length - extra.length;
      asciiLetters += ascii;
      if (extra.length) {
        const caseBreak = word.some(
          (letter, at) =>
            at > 0 &&
            (letter.codePointAt(0) >= 0x80 || word[at - 1].codePointAt(0) >= 0x80) &&
            letter !== letter.toLowerCase() &&
            word[at - 1] !== word[at - 1].toUpperCase()
        );
        const mixedScript = languages ? false : ascii > 0;
        const onlyExtra = languages && ascii === 0 && word.length >= 3;
        // A word of one accented letter must be one the code page's languages have (French à, Italian è, Russian я).
        const lone = word.length === 1 && !candidate.oneLetterWords.includes(word[0].toLowerCase());
        if (caseBreak || mixedScript || onlyExtra || lone || !extra.every(inScript)) bad += extra.length;
        else good.push(...extra.map((letter) => letter.toLowerCase()));
      }
      index = end;
      continue;
    }
    if (code >= 0x80 && !isNeutral(code)) {
      const next = chars[index + 1] || '';
      const previous = chars[index - 1] || '';
      // ¿ and ¡ open a Spanish sentence; currency signs stand next to a number.
      const opener = (ch === '¿' || ch === '¡') && languages && !isLetter(previous) && /^[\p{L}\d"]$/u.test(next);
      const currency = /^[€£$¥]$/.test(ch) && (/^\d$/.test(next) || /^\d$/.test(previous));
      if (opener) good.push(ch);
      else if (!currency) bad++;
    }
    index++;
  }
  if (!good.length) return 0;
  const coverage = good.length / (good.length + 3 * bad);
  // Cyrillic subtitles are written in Cyrillic: a few Cyrillic letters in Latin text are accented letters misread.
  if (!languages) return coverage * Math.min(1, good.length / (good.length + asciiLetters) / 0.5);
  const fit = Math.max(...languages.map((letters) => good.filter((letter) => letters.includes(letter)).length));
  return coverage * (fit / good.length);
}

function scoreText(text, candidate) {
  const chars = [...cueTextLines(text)];
  return candidate.script === 'latin' || candidate.script === 'cyrillic'
    ? scoreAlphabet(chars, candidate)
    : scoreCjk(chars, candidate.script);
}

// The reading taken must score at least MIN_SCORE (of 1) and lead every other reading by MIN_LEAD.
const MIN_SCORE = 0.8;
const MIN_LEAD = 0.1;

// Every candidate that decodes the buffer, with its reading and score, best first. Readings that come out the same
// in two code pages (German in Windows-1252 and 1250) are one reading, under the code page that reads it best.
function rankLegacyEncodings(buffer) {
  const readings = [];
  for (const candidate of CANDIDATES) {
    let text;
    try {
      text = new TextDecoder(candidate.encoding, { fatal: true }).decode(buffer);
    } catch (_error) {
      continue;
    }
    const score = scoreText(text, candidate);
    const same = readings.find((reading) => reading.text === text);
    if (!same) readings.push({ encoding: candidate.encoding, label: candidate.label, text, score });
    else if (score > same.score) Object.assign(same, { encoding: candidate.encoding, label: candidate.label, score });
  }
  return readings.sort((a, b) => b.score - a.score);
}

// The legacy reading of a subtitle file that is not UTF-8, or null when no code page is clearly the right one.
function detectLegacyEncoding(buffer) {
  // An SRT always has "-->" timecode lines (ASCII in every candidate): without them this is not a subtitle file.
  if (!buffer.toString('latin1').includes('-->')) return null;
  const [best, second] = rankLegacyEncodings(buffer);
  if (!best || best.score < MIN_SCORE || (second && best.score - second.score < MIN_LEAD)) return null;
  return { encoding: best.encoding, label: best.label, text: best.text };
}

module.exports = { detectLegacyEncoding };
