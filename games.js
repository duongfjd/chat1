(function () {
  'use strict';

  var ticBoard = document.getElementById('game-tic-board');
  var ticStatus = document.getElementById('game-tic-status');
  var ticCells = [];
  var ticTurn = 'X';
  var ticDone = false;
  var lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

  function resetTic() {
    ticCells = Array(9).fill(''); ticTurn = 'X'; ticDone = false;
    ticBoard.replaceChildren(); ticStatus.textContent = 'Lượt của X — chọn một ô.';
    ticCells.forEach(function (_, index) {
      var cell = document.createElement('button');
      cell.type = 'button'; cell.className = 'game-tic-cell';
      cell.setAttribute('aria-label', 'Ô ' + (index + 1) + ', trống');
      cell.addEventListener('click', function () {
        if (ticDone || ticCells[index]) return;
        ticCells[index] = ticTurn; cell.textContent = ticTurn;
        cell.setAttribute('aria-label', 'Ô ' + (index + 1) + ', ' + ticTurn);
        cell.classList.add(ticTurn === 'X' ? 'game-x' : 'game-o');
        var winningLine = lines.find(function (line) { return line.every(function (i) { return ticCells[i] === ticTurn; }); });
        if (winningLine) {
          ticDone = true; ticStatus.textContent = 'Người chơi ' + ticTurn + ' thắng! 🎉';
          winningLine.forEach(function (i) { ticBoard.children[i].classList.add('game-winning'); });
        } else if (ticCells.every(Boolean)) {
          ticDone = true; ticStatus.textContent = 'Hòa rồi! Chơi thêm ván nữa nhé.';
        } else {
          ticTurn = ticTurn === 'X' ? 'O' : 'X'; ticStatus.textContent = 'Lượt của ' + ticTurn + ' — chọn một ô.';
        }
      });
      ticBoard.appendChild(cell);
    });
  }
  document.getElementById('game-tic-reset').addEventListener('click', resetTic);
  resetTic();

  var memoryBoard = document.getElementById('game-memory-board');
  var memoryStatus = document.getElementById('game-memory-status');
  var memorySelected = [];
  var memoryMatches = 0;
  var memoryMoves = 0;
  var memoryLocked = false;
  var memoryTimeout;
  function resetMemory() {
    clearTimeout(memoryTimeout);
    memorySelected = []; memoryMatches = 0; memoryMoves = 0; memoryLocked = false;
    memoryBoard.replaceChildren(); memoryStatus.textContent = 'Tìm 6 cặp hình giống nhau.';
    var icons = ['🌻', '🍀', '🍓', '🐳', '🌙', '🦋'];
    var cards = icons.concat(icons);
    for (var i = cards.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)); var temp = cards[i]; cards[i] = cards[j]; cards[j] = temp;
    }
    cards.forEach(function (icon, index) {
      var card = document.createElement('button'); card.type = 'button'; card.className = 'game-memory-card';
      card.textContent = '?'; card.setAttribute('aria-label', 'Thẻ ' + (index + 1) + ', chưa lật');
      card.addEventListener('click', function () {
        if (memoryLocked || card.disabled || memorySelected.some(function (entry) { return entry.node === card; })) return;
        card.textContent = icon; card.classList.add('is-revealed'); card.setAttribute('aria-label', 'Thẻ ' + (index + 1) + ', ' + icon);
        memorySelected.push({ node: card, icon: icon, index: index });
        if (memorySelected.length !== 2) return;
        memoryMoves++;
        if (memorySelected[0].icon === memorySelected[1].icon) {
          memorySelected.forEach(function (entry) { entry.node.disabled = true; entry.node.classList.add('is-matched'); });
          memorySelected = []; memoryMatches++;
          memoryStatus.textContent = memoryMatches === 6 ? 'Hoàn thành trong ' + memoryMoves + ' lượt! 🎉' : 'Đã tìm ' + memoryMatches + '/6 cặp · ' + memoryMoves + ' lượt.';
        } else {
          memoryLocked = true; memoryStatus.textContent = 'Chưa khớp · ' + memoryMatches + '/6 cặp · ' + memoryMoves + ' lượt.';
          memoryTimeout = setTimeout(function () {
            memorySelected.forEach(function (entry) { entry.node.textContent = '?'; entry.node.classList.remove('is-revealed'); entry.node.setAttribute('aria-label', 'Thẻ ' + (entry.index + 1) + ', chưa lật'); });
            memorySelected = []; memoryLocked = false;
          }, 800);
        }
      });
      memoryBoard.appendChild(card);
    });
  }
  document.getElementById('game-memory-reset').addEventListener('click', resetMemory);
  resetMemory();

  var guessForm = document.getElementById('game-guess-form');
  var guessInput = document.getElementById('game-guess-input');
  var guessStatus = document.getElementById('game-guess-status');
  var target, attempts, guessed;
  function resetGuess() {
    target = Math.floor(Math.random() * 100) + 1; attempts = 0; guessed = false;
    guessForm.reset(); guessInput.disabled = false; guessForm.querySelector('button').disabled = false;
    guessStatus.textContent = 'Sẵn sàng? Hãy thử một số.';
  }
  guessForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var value = Number(guessInput.value);
    if (guessed || !Number.isInteger(value) || value < 1 || value > 100) { guessStatus.textContent = 'Hãy nhập một số nguyên từ 1 đến 100.'; return; }
    attempts++;
    if (value === target) {
      guessed = true; guessInput.disabled = true; guessForm.querySelector('button').disabled = true;
      guessStatus.textContent = 'Chính xác! Bạn tìm ra số ' + target + ' sau ' + attempts + ' lượt. 🎉';
    } else {
      guessStatus.textContent = (value < target ? 'Số bí mật lớn hơn ' : 'Số bí mật nhỏ hơn ') + value + '. Đã đoán ' + attempts + ' lượt.';
      guessInput.select();
    }
  });
  document.getElementById('game-guess-reset').addEventListener('click', resetGuess);
  resetGuess();
})();
