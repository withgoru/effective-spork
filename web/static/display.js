// 화면 설정(#63): 첫 화면이 그려지기 전에 적용한다. CSP(#117)가 인라인 스크립트를 막으므로 파일로 둔다.
window.applyDisplay = function (theme, text) {
  var pinned = theme === 'light' || theme === 'dark';
  document.querySelector('meta[name="color-scheme"]').content = pinned ? theme : 'light dark';
  document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
    var scheme = pinned ? theme : meta.media.indexOf('dark') < 0 ? 'light' : 'dark';
    meta.content = scheme === 'dark' ? '#33383d' : '#d9dcdf';
  });
  document.documentElement.dataset.text = text === 'normal' || text === 'xlarge' ? text : 'large';
};
// 저장된 [밝기, 글자 크기]. 접두사가 없던 때의 키는 옮긴다. 옮기지 못하면 그 값을 그대로 읽는다(#71).
window.storedDisplay = function () {
  return ['display-theme', 'display-text'].map(function (old) {
    var key = 'effective-spork-' + old;
    var value = localStorage.getItem(key);
    var before = localStorage.getItem(old);
    if (before === null) return value;
    try {
      if (value === null) localStorage.setItem(key, before);
      localStorage.removeItem(old);
    } catch (e) {}
    return value === null ? before : value;
  });
};
try {
  window.applyDisplay.apply(null, window.storedDisplay());
} catch (e) {}
