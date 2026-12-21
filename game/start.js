// 开始界面：现在游戏世界已接入，点击后进入 /game/play/。
(() => {
  const startButton = document.getElementById('start-button');
  if (!startButton) return;
  let leaving = false;
  startButton.addEventListener('click', () => {
    if (leaving) return;
    leaving = true;
    startButton.disabled = true;
    startButton.textContent = '正在进入长廊…';
    window.location.href = './play/';
  });
})();
