const axios = require('axios');
const { setTimeout: delay } = require('timers/promises');

// MyMemory rejects a query over 500 bytes (UTF-8): about 170 CJK characters.
const MYMEMORY_MAX_QUERY_BYTES = 500;

// Connection errors that mean the service cannot be reached at all (offline, DNS, firewall). They have no HTTP
// response and retrying each subtitle line only adds minutes per line, so callers stop at once.
const OFFLINE_ERROR_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ERR_NETWORK',
]);

// The offline code of an error (axios, or deepl-node's ConnectionError that keeps the axios error in .error), or null.
function getOfflineErrorCode(error) {
  for (let current = error, depth = 0; current && typeof current === 'object' && depth < 3; depth++) {
    if (current.response) return null;
    if (OFFLINE_ERROR_CODES.has(current.code)) return current.code;
    // A reset before the TLS handshake finished: the connection was never made (a proxy or firewall dropping it).
    if (current.code === 'ECONNRESET' && /before secure TLS connection/i.test(String(current.message))) {
      return current.code;
    }
    current = current.error || current.cause;
  }
  return null;
}

// "Try again" DNS answers and a TLS reset can be a one-off blip: one more try before calling the service unreachable.
const BLIP_ERROR_CODES = new Set(['EAI_AGAIN', 'ECONNRESET']);
function isConnectionBlip(error) {
  return BLIP_ERROR_CODES.has(getOfflineErrorCode(error));
}

function networkOfflineError(error, service = 'The translation service') {
  const code = getOfflineErrorCode(error) || 'no connection';
  return new Error(`NETWORK_OFFLINE: ${service} could not be reached (${code})`, { cause: error });
}

// Free translation via MyMemory API (≈50K chars/day/IP)
class MyMemoryTranslator {
  constructor() {
    this.apiUrl = 'https://api.mymemory.translated.net/get';
    this.emailIndex = 1;
    this.maxRetries = 10;
  }

  // Generate pseudo emails; rotate on quota exceed
  generateEmail() {
    const emailTemplates = [
      `user${this.emailIndex}@example.com`,
      `translate${this.emailIndex}@gmail.com`,
      `subtitle${this.emailIndex}@yahoo.com`,
      `video${this.emailIndex}@hotmail.com`,
      `media${this.emailIndex}@outlook.com`,
    ];
    const randomTemplate = emailTemplates[Math.floor(Math.random() * emailTemplates.length)];
    return randomTemplate;
  }

  async translate(text, sourceLang = 'auto', targetLang = 'ko', signal = undefined) {
    let attempts = 0;
    let blipRetried = false;
    // Checked before the call: MyMemory answers an over-long query with a 403 that would read as a used-up quota.
    const bytes = Buffer.byteLength(String(text ?? ''), 'utf8');
    if (bytes > MYMEMORY_MAX_QUERY_BYTES) {
      throw new Error(
        `MyMemory query is too long (${bytes} bytes, limit ${MYMEMORY_MAX_QUERY_BYTES}) (permanent, not retried)`
      );
    }

    while (attempts < this.maxRetries) {
      signal?.throwIfAborted();
      try {
        const email = this.generateEmail();
        console.log(`[MyMemory] Attempt ${attempts + 1}/${this.maxRetries}: ${email.substring(0, 10)}...`);

        // Language code mapping
        const fromLang = this.getLanguageCode(sourceLang);
        const toLang = this.getLanguageCode(targetLang);

        const params = {
          q: text,
          langpair: `${fromLang}|${toLang}`,
          de: email,
        };

        const response = await axios.get(this.apiUrl, { params, timeout: 30000, signal });
        signal?.throwIfAborted();

        if (response.data && response.data.responseData) {
          const translatedText = response.data.responseData.translatedText;
          // MyMemory는 실패해도 HTTP 200 + 에러 문구를 translatedText로 돌려준다(이슈 #42).
          // 이 문구들이 자막 파일에 그대로 기록되지 않게 검증한다.
          const status = response.data.responseStatus;
          const upper = typeof translatedText === 'string' ? translatedText.trim().toUpperCase() : '';
          // 영구 오류: 이메일을 바꿔도 성공할 수 없는 입력/설정 오류라
          // 10회 재시도+1초 sleep은 무료 할당량만 태운다. 1회차에 즉시 던진다.
          // responseStatus 403과 함께 와도 이 입력 오류 판정이 쿼터 로테이션보다 우선한다.
          const PERMANENT_ERROR_PHRASES = [
            'PLEASE SELECT TWO DISTINCT LANGUAGES',
            'NO QUERY SPECIFIED',
            'INVALID LANGUAGE PAIR',
          ];
          // The length limit can come with responseStatus 403 too: it is an input error, not the quota.
          if (PERMANENT_ERROR_PHRASES.includes(upper) || upper.startsWith('QUERY LENGTH LIMIT EXCEEDED')) {
            throw new Error(
              `MyMemory returned an error message instead of a translation (permanent, not retried): ${translatedText
                .trim()
                .substring(0, 80)}`
            );
          }
          // 그 외 403은 기존 쿼터 로테이션을 유지한다 (이메일 교체 재시도,
          // 무한 스핀 방지 sleep 포함).
          if (status === 403) {
            console.log('[MyMemory] Quota exceeded (403), trying next email...');
            this.emailIndex++;
            attempts++;
            await delay(1000, undefined, { signal });
            continue;
          }
          if (status !== 200) {
            throw new Error(`MyMemory returned status ${status}`);
          }
          if (typeof translatedText === 'string') {
            // MyMemory가 실제로 돌려주는 오류 문구(이슈 #42).
            // MED-1: 오탐 방지 — 자막 원문이 'Please select two distinct
            // languages' 같은 문구로 시작하는 정상 번역 결과를 오류로 던지던
            // startsWith 접두사 검사를, trim 후 전체 문자열 정확 일치로 바꾼다.
            // 'MYMEMORY WARNING:' 등 뒤에 사유가 붙는 서버 표식만 접두사
            // 매칭을 유지한다 (실제 응답이 접미사와 함께 온다).
            const MYMEMORY_ERROR_PHRASES = [
              'PLEASE SELECT TWO DISTINCT LANGUAGES',
              'NO QUERY SPECIFIED',
              'INVALID LANGUAGE PAIR',
            ];
            const MYMEMORY_ERROR_PREFIXES = [
              'MYMEMORY WARNING:',
              'QUERY LENGTH LIMIT EXCEEDED',
              'ANONYMOUS USERS CAN ONLY',
              'DAILY LIMIT',
            ];
            if (MYMEMORY_ERROR_PHRASES.includes(upper) || MYMEMORY_ERROR_PREFIXES.some((p) => upper.startsWith(p))) {
              throw new Error(
                `MyMemory returned an error message instead of a translation: ${translatedText.trim().substring(0, 80)}`
              );
            }
          }
          return translatedText;
        } else if (response.data && response.data.responseStatus === 403) {
          // Quota exceeded, try next email
          console.log('[MyMemory] Quota exceeded, trying next email...');
          this.emailIndex++;
          attempts++;
          // 403 로테이션도 1초 지연: 무한 스핀 방지
          await delay(1000, undefined, { signal });
          continue;
        } else {
          throw new Error('Unable to get translation result');
        }
      } catch (error) {
        signal?.throwIfAborted();
        // 영구 오류(입력/설정 문제)는 재시도해도 성공할 수 없으므로 즉시 전파한다.
        if (String(error?.message || '').includes('permanent, not retried')) {
          throw error;
        }
        if (getOfflineErrorCode(error) && !(isConnectionBlip(error) && !blipRetried)) {
          throw networkOfflineError(error, 'MyMemory');
        }
        if (getOfflineErrorCode(error)) blipRetried = true;
        console.log(`[MyMemory] Failed: ${error.message}, retrying...`);
        this.emailIndex++;
        attempts++;

        if (attempts >= this.maxRetries) {
          // 원인 구분: 403/429/쿼터 문구면 "할당량 초과", 그 외(네트워크/타임아웃
          // 등 일시 장애)면 원래 에러 메시지를 전달한다. 일시 장애를 할당량으로
          // 오판하면 직렬 번역이 즉시 하드 스톱된다(F2).
          const msg = String(error?.message || error || '');
          const lower = msg.toLowerCase();
          if (
            lower.includes('status 403') ||
            lower.includes('status 429') ||
            /quota|daily limit|too many requests/.test(lower)
          ) {
            // renderer log localization의 'MyMemory daily quota exceeded' 분기가 매칭되도록
            // 'daily quota' 문구를 유지한다 (그 외 'quota exceeded' 폴백 분기도 동작).
            throw new Error(
              `MyMemory daily quota exceeded (${msg.substring(0, 80)}). Try again tomorrow or use DeepL/OpenAI.`
            );
          }
          throw error;
        }

        // Wait briefly then retry
        await delay(1000, undefined, { signal });
      }
    }

    throw new Error('MyMemory daily quota exceeded. Try again tomorrow or use DeepL/OpenAI.');
  }

  getLanguageCode(lang) {
    const langMap = {
      auto: 'autodetect',
      ko: 'ko',
      en: 'en',
      ja: 'ja',
      zh: 'zh',
      es: 'es',
      fr: 'fr',
      de: 'de',
      it: 'it',
      pt: 'pt',
      ru: 'ru',
      hu: 'hu',
      ar: 'ar',
      pl: 'pl',
      fa: 'fa',
    };
    return langMap[lang] || lang;
  }
}

module.exports = MyMemoryTranslator;
module.exports.getOfflineErrorCode = getOfflineErrorCode;
module.exports.networkOfflineError = networkOfflineError;
module.exports.isConnectionBlip = isConnectionBlip;
