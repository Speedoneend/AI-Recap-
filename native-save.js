// Native-app saver. Inside the installed Android app (Capacitor WebView) a normal <a download> link does nothing,
// so here every blob download is written to the phone's Documents/AI-Recap folder with the Filesystem plugin,
// 3 MB at a time (never one huge base64 string). If that is not allowed, the Share sheet opens instead.
// In a normal browser this file changes nothing: downloads keep working exactly as before.
// Load it BEFORE script.js so that every URL.createObjectURL() call is seen.
(function () {
  'use strict';
  var CH = 3 * 1024 * 1024; // multiple of 3, so the base64 pieces can simply be appended one after another

  function isNative() {
    try { var c = window.Capacitor; return !!(c && c.isNativePlatform && c.isNativePlatform()); } catch (e) { return false; }
  }
  function plugin(n) {
    try {
      var c = window.Capacitor; if (!c) return null;
      return (c.Plugins && c.Plugins[n]) || (c.registerPlugin ? c.registerPlugin(n) : null);
    } catch (e) { return null; }
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function errText(e) {
    var m = String((e && e.message) || e);
    return /not implemented|unimplemented|not available/i.test(m) ? m + ' — APK ကို အသစ်ပြန် build လုပ်ပါ (plugin မပါသေးပါ)' : m;
  }

  // small on-screen message (the old code only wrote to its own log, which these tabs do not have)
  function toast(text, bad) {
    try {
      var d = document.getElementById('appSaveToast');
      if (!d) {
        d = document.createElement('div'); d.id = 'appSaveToast';
        d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:84px;z-index:2147483647;padding:12px 14px;border-radius:12px;font:14px/1.45 system-ui,sans-serif;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.3);pointer-events:none;white-space:pre-wrap;word-break:break-word';
        (document.body || document.documentElement).appendChild(d);
      }
      d.style.background = bad ? '#c0392b' : '#1e7d4f'; d.textContent = text; d.style.display = 'block';
      clearTimeout(d._t); d._t = setTimeout(function () { d.style.display = 'none'; }, bad ? 9000 : 6000);
    } catch (e) { /* the message is only a hint */ }
  }

  function b64(part) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { rej(r.error || new Error('ဖိုင်ဖတ်မရပါ')); };
      r.readAsDataURL(part);
    });
  }
  // a short-lived NotReadableError (lazy file-backed blob) is retried before giving up
  async function chunk(blob, off) {
    for (var t = 0; ; t++) {
      try { return await b64(blob.slice(off, Math.min(off + CH, blob.size))); }
      catch (e) { if (t >= 3 || !e || e.name !== 'NotReadableError') throw e; await sleep(500 * (t + 1) * (t + 1)); }
    }
  }
  async function writeAll(FS, blob, dir, path, label) {
    var next = 20;
    for (var off = 0; off < blob.size; off += CH) {
      var data = await chunk(blob, off);
      if (off === 0) await FS.writeFile({ path: path, data: data, directory: dir, recursive: true });
      else await FS.appendFile({ path: path, data: data, directory: dir });
      var pc = Math.min(100, Math.round((off + CH) / blob.size * 100));
      if (blob.size > 8 * 1048576 && pc >= next && pc < 100) { toast('⬇ ' + label + ' သိမ်းနေသည် ' + pc + '%'); next = pc + 20; }
    }
    return FS.getUri({ path: path, directory: dir });
  }

  async function doSave(blob, name) {
    try {
      if (!blob || !blob.size) throw new Error('သိမ်းစရာ ဖိုင် မရှိပါ');
      var FS = plugin('Filesystem');
      if (!FS) throw new Error('Filesystem plugin မရှိပါ — APK ကို အသစ်ပြန် build လုပ်ပါ');
      name = String(name || 'download').replace(/[\\/:*?"<>|]+/g, '_');
      var dot = name.lastIndexOf('.'), t = new Date(), pad = function (n) { return String(n).padStart(2, '0'); };
      var fname = (dot > 0 ? name.slice(0, dot) : name) + '-' + pad(t.getHours()) + pad(t.getMinutes()) + pad(t.getSeconds()) + (dot > 0 ? name.slice(dot) : '');
      var mb = (blob.size / 1048576).toFixed(1);
      try {
        await writeAll(FS, blob, 'DOCUMENTS', 'AI-Recap/' + fname, fname);
        toast('✓ ' + fname + ' (' + mb + ' MB)\nဖုန်း Documents/AI-Recap ထဲ သိမ်းပြီးပါပြီ');
        return { where: 'documents', name: fname };
      } catch (e1) {
        if (e1 && e1.name === 'NotReadableError') throw e1;
        toast('⚠ Documents ထဲ မသိမ်းနိုင်ပါ (' + errText(e1) + ')\nShare နဲ့ ကြိုးစားမည်', true);
      }
      var SH = plugin('Share');
      if (!SH) throw new Error('Share plugin မရှိပါ — APK ကို အသစ်ပြန် build လုပ်ပါ');
      var uri = await writeAll(FS, blob, 'CACHE', fname, fname);
      await SH.share({ title: fname, url: uri.uri });
      toast('✓ ' + fname + ' (' + mb + ' MB) — Share menu ကနေ ရွေးသိမ်းပါ');
      return { where: 'share', name: fname };
    } catch (err) {
      var m = errText(err);
      if (!/cancel/i.test(m)) toast('✗ Download မရပါ: ' + m, true);
      throw err;
    }
  }

  // one file at a time, so several downloads in a row never fight over memory or storage
  var queue = Promise.resolve();
  function save(blob, name) {
    if (!isNative()) { // normal browser: the usual blob-link download
      var u = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = u; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); URL.revokeObjectURL(u); }, 60000);
      return Promise.resolve({ where: 'browser', name: name });
    }
    var p = queue.then(function () { return doSave(blob, name); });
    queue = p.catch(function () { /* the error is already shown; keep the queue moving */ });
    return p;
  }

  window.AppSave = { isNative: isNative, save: save };

  if (!isNative()) return;

  // ---- native app only: catch every <a download href="blob:..."> click made anywhere in the app ----
  var blobs = new Map(), oCreate = URL.createObjectURL.bind(URL), oRevoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = function (o) {
    var u = oCreate(o);
    try { if (o instanceof Blob) blobs.set(u, o); } catch (e) { /* not a Blob */ }
    return u;
  };
  URL.revokeObjectURL = function (u) { blobs.delete(u); return oRevoke(u); };
  function grab(b, name) { save(b, name || 'download').catch(function () { /* shown by doSave */ }); }

  var oClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var b = this.hasAttribute('download') ? blobs.get(this.href) : null;
    if (b) { grab(b, this.getAttribute('download')); return; }
    return oClick.apply(this, arguments);
  };
  document.addEventListener('click', function (e) { // a real tap on a visible download link
    var a = e.target && e.target.closest && e.target.closest('a[download]'), b = a && blobs.get(a.href);
    if (b) { e.preventDefault(); grab(b, a.getAttribute('download')); }
  }, true);
})();
