// The web pages the app may open.
const ALLOWED_EXTERNAL_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'release-assets.githubusercontent.com',
  'huggingface.co',
  'platform.openai.com',
  'openai.com',
  'ai.google.dev',
  'aistudio.google.com',
  'deepl.com',
  'www.deepl.com',
  // The Claude key help text links to the Anthropic console.
  'console.anthropic.com',
]);

function isAllowedExternalUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(url.hostname.toLowerCase())) return false;
    if (url.hostname.toLowerCase() === 'github.com') {
      const pathname = url.pathname.replace(/\/$/, '');
      if (!/^\/[\w.-]+\/[\w.-]+(\/[\w./+-]*)?$/.test(pathname) || pathname.split('/').includes('..')) return false;
    }
    return true;
  } catch (_error) {
    return false;
  }
}

module.exports = { isAllowedExternalUrl };
