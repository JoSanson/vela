document.documentElement.setAttribute('data-velair-marker', 'content-script');
chrome.runtime.sendMessage({ type: 'ping', n: 1 }, (res) => {
  if (res && res.pong) document.documentElement.setAttribute('data-velair-marker-sw', String(res.n));
});
