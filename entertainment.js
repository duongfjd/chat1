(function () {
  'use strict';

  var modal = document.getElementById('fun-modal');
  var open = document.getElementById('btn-open-fun');
  var close = document.getElementById('btn-close-fun');
  var lastQuizRequest = 0;

  var opener = open;
  [open, document.getElementById('btn-topbar-fun'), document.getElementById('btn-welcome-fun')].forEach(function (button) {
    button.addEventListener('click', function () { opener = button; modal.hidden = false; close.focus(); });
  });
  function closeModal() { modal.hidden = true; opener.focus(); }
  close.addEventListener('click', closeModal);
  modal.addEventListener('click', function (event) { if (event.target === modal) closeModal(); });
  document.addEventListener('keydown', function (event) {
    if (!modal.hidden && event.key === 'Escape') { event.stopPropagation(); closeModal(); }
  });

  async function getJson(url) {
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 12000);
    try {
      var response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return await response.json();
    } finally { clearTimeout(timeout); }
  }
  function validImage(url, host) {
    try { var parsed = new URL(url); return parsed.protocol === 'https:' && parsed.hostname === host; }
    catch (e) { return false; }
  }
  function showImage(image, status, url, host) {
    if (!validImage(url, host)) throw new Error('Invalid image');
    image.hidden = true;
    clearTimeout(image.loadTimeout);
    image.onload = function () { clearTimeout(image.loadTimeout); status.hidden = true; image.hidden = false; };
    image.onerror = function () { clearTimeout(image.loadTimeout); image.hidden = true; status.hidden = false; status.textContent = 'Không thể tải ảnh. Hãy thử lại.'; };
    image.loadTimeout = setTimeout(function () {
      image.onload = null; image.onerror = null; image.hidden = true;
      status.hidden = false; status.textContent = 'Ảnh tải quá lâu. Hãy thử lại.';
    }, 15000);
    image.src = url;
  }
  function animal(buttonId, statusId, imageId, endpoint, key, host) {
    var button = document.getElementById(buttonId);
    var status = document.getElementById(statusId);
    var image = document.getElementById(imageId);
    button.addEventListener('click', async function () {
      button.disabled = true; image.hidden = true; status.hidden = false; status.textContent = 'Đang tìm ảnh…';
      try {
        var data = await getJson(endpoint);
        showImage(image, status, data[key], host);
        button.textContent = 'Xem ảnh khác ↻';
      } catch (e) { status.textContent = 'Không thể tải ảnh. Hãy kiểm tra mạng và thử lại.'; }
      finally { button.disabled = false; }
    });
  }
  animal('fun-dog-button', 'fun-dog-status', 'fun-dog-image', 'https://dog.ceo/api/breeds/image/random', 'message', 'images.dog.ceo');
  animal('fun-fox-button', 'fun-fox-status', 'fun-fox-image', 'https://randomfox.ca/floof/', 'image', 'randomfox.ca');

  var pokemonButton = document.getElementById('fun-pokemon-button');
  pokemonButton.addEventListener('click', async function () {
    var name = document.getElementById('fun-pokemon-name');
    var status = document.getElementById('fun-pokemon-status');
    var image = document.getElementById('fun-pokemon-image');
    pokemonButton.disabled = true; image.hidden = true; name.textContent = 'Đang khám phá…'; status.textContent = '';
    try {
      var id = Math.floor(Math.random() * 151) + 1;
      var data = await getJson('https://pokeapi.co/api/v2/pokemon/' + id);
      name.textContent = '#' + String(data.id).padStart(3, '0') + ' ' + data.name;
      status.textContent = 'Hệ: ' + data.types.map(function (type) { return type.type.name; }).join(', ');
      if (data.sprites && validImage(data.sprites.front_default, 'raw.githubusercontent.com')) {
        image.src = data.sprites.front_default; image.hidden = false;
      }
      pokemonButton.textContent = 'Khám phá tiếp ↻';
    } catch (e) { name.textContent = 'Chưa tìm được Pokémon'; status.textContent = 'Hãy kiểm tra mạng và thử lại.'; }
    finally { pokemonButton.disabled = false; }
  });

  var quizButton = document.getElementById('fun-quiz-button');
  var question = document.getElementById('fun-quiz-question');
  var answers = document.getElementById('fun-quiz-answers');
  var result = document.getElementById('fun-quiz-result');
  quizButton.addEventListener('click', async function () {
    if (Date.now() - lastQuizRequest < 5500) { result.textContent = 'Hãy đợi vài giây trước khi lấy câu hỏi tiếp theo.'; return; }
    lastQuizRequest = Date.now();
    quizButton.disabled = true; question.textContent = 'Đang tải câu hỏi…'; answers.replaceChildren(); result.textContent = '';
    try {
      var data = await getJson('https://opentdb.com/api.php?amount=1&category=9&type=multiple&encode=url3986');
      if (data.response_code !== 0 || !data.results || !data.results[0]) throw new Error('No question');
      var item = data.results[0];
      var correct = decodeURIComponent(item.correct_answer);
      var options = item.incorrect_answers.map(decodeURIComponent).concat([correct]);
      for (var i = options.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1)); var temp = options[i]; options[i] = options[j]; options[j] = temp;
      }
      question.textContent = decodeURIComponent(item.question);
      options.forEach(function (option) {
        var choice = document.createElement('button'); choice.type = 'button'; choice.className = 'fun-answer'; choice.textContent = option;
        choice.addEventListener('click', function () {
          result.textContent = option === correct ? 'Chính xác! 🎉' : 'Chưa đúng. Đáp án: ' + correct;
          answers.querySelectorAll('button').forEach(function (el) { el.disabled = true; });
          choice.classList.add(option === correct ? 'correct' : 'incorrect');
        });
        answers.appendChild(choice);
      });
      quizButton.textContent = 'Câu khác ↻';
    } catch (e) { question.textContent = 'Không tải được câu hỏi. Hãy thử lại sau ít giây.'; }
    finally { quizButton.disabled = false; }
  });
})();
