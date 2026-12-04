// Daftar bahasa Juru (dipakai content script & popup).
// [kode, lokal pengenal suara]. Nama bahasa diambil dari Intl agar tampil dalam Bahasa Indonesia.
// eslint-disable-next-line no-unused-vars
const JURU_LANGS = (() => {
  const list = [
    ['af', 'af-ZA'], ['am', 'am-ET'], ['ar', 'ar-SA'], ['az', 'az-AZ'], ['bg', 'bg-BG'], ['bn', 'bn-BD'],
    ['bs', 'bs-BA'], ['ca', 'ca-ES'], ['cs', 'cs-CZ'], ['cy', 'cy-GB'], ['da', 'da-DK'], ['de', 'de-DE'],
    ['el', 'el-GR'], ['en', 'en-US'], ['es', 'es-ES'], ['et', 'et-EE'], ['eu', 'eu-ES'], ['fa', 'fa-IR'],
    ['fi', 'fi-FI'], ['fil', 'fil-PH'], ['fr', 'fr-FR'], ['ga', 'ga-IE'], ['gl', 'gl-ES'], ['gu', 'gu-IN'],
    ['he', 'he-IL'], ['hi', 'hi-IN'], ['hr', 'hr-HR'], ['hu', 'hu-HU'], ['hy', 'hy-AM'], ['id', 'id-ID'],
    ['is', 'is-IS'], ['it', 'it-IT'], ['ja', 'ja-JP'], ['jv', 'jv-ID'], ['ka', 'ka-GE'], ['kk', 'kk-KZ'],
    ['km', 'km-KH'], ['kn', 'kn-IN'], ['ko', 'ko-KR'], ['lo', 'lo-LA'], ['lt', 'lt-LT'], ['lv', 'lv-LV'],
    ['mk', 'mk-MK'], ['ml', 'ml-IN'], ['mn', 'mn-MN'], ['mr', 'mr-IN'], ['ms', 'ms-MY'], ['my', 'my-MM'],
    ['ne', 'ne-NP'], ['nl', 'nl-NL'], ['no', 'nb-NO'], ['pa', 'pa-IN'], ['pl', 'pl-PL'], ['ps', 'ps-AF'],
    ['pt', 'pt-BR'], ['ro', 'ro-RO'], ['ru', 'ru-RU'], ['si', 'si-LK'], ['sk', 'sk-SK'], ['sl', 'sl-SI'],
    ['so', 'so-SO'], ['sq', 'sq-AL'], ['sr', 'sr-RS'], ['su', 'su-ID'], ['sv', 'sv-SE'], ['sw', 'sw-KE'],
    ['ta', 'ta-IN'], ['te', 'te-IN'], ['th', 'th-TH'], ['tr', 'tr-TR'], ['uk', 'uk-UA'], ['ur', 'ur-PK'],
    ['uz', 'uz-UZ'], ['vi', 'vi-VN'], ['zh', 'zh-CN'], ['zh-TW', 'zh-TW'], ['zu', 'zu-ZA'],
  ];
  let names;
  try { names = new Intl.DisplayNames(['id'], { type: 'language' }); } catch { names = null; }
  const name = (k) => { try { return names?.of(k) || k; } catch { return k; } };
  const langs = list.map(([k, speech]) => ({ code: k, speech, name: name(k) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  return {
    list: langs,
    has: (k) => k === 'auto' || langs.some((l) => l.code === k),
    name: (k) => (k === 'auto' ? 'Deteksi otomatis' : name(k)),
    speech: (k) => langs.find((l) => l.code === k)?.speech || navigator.language || 'en-US',
  };
})();
