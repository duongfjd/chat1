(function () {
  'use strict';

  var modal = document.getElementById('utilities-modal');
  var openButton = document.getElementById('btn-open-utilities');
  var closeButton = document.getElementById('btn-close-utilities');
  var note = document.getElementById('utility-note');
  var noteStatus = document.getElementById('utility-note-status');
  var clock = document.getElementById('utility-clock');
  var date = document.getElementById('utility-date');
  var timer = document.getElementById('utility-timer');
  var timerStatus = document.getElementById('utility-timer-status');
  var toggle = document.getElementById('utility-timer-toggle');
  var remaining = 25 * 60;
  var deadline = 0;
  var noteKey = 'klv_utility_scratchpad_v1';
  var weatherRequest = null;

  function updateClock() {
    var now = new Date();
    clock.textContent = now.toLocaleTimeString('vi-VN');
    date.textContent = now.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function drawTimer() {
    if (deadline) {
      remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      if (!remaining) {
        deadline = 0;
        toggle.textContent = 'Bắt đầu lại';
        timerStatus.textContent = 'Hoàn thành! Hãy dành một chút thời gian nghỉ ngơi.';
      }
    }
    timer.textContent = String(Math.floor(remaining / 60)).padStart(2, '0') + ':' + String(remaining % 60).padStart(2, '0');
  }

  try { note.value = localStorage.getItem(noteKey) || ''; } catch (e) { noteStatus.textContent = 'Không thể đọc ghi chú trên trình duyệt này.'; }
  note.addEventListener('input', function () {
    try {
      localStorage.setItem(noteKey, note.value);
      noteStatus.textContent = 'Đã lưu trên trình duyệt này, không đồng bộ.';
    } catch (e) { noteStatus.textContent = 'Không thể lưu ghi chú trên trình duyệt này.'; }
  });

  openButton.addEventListener('click', function () {
    modal.hidden = false;
    updateClock();
    drawTimer();
    closeButton.focus();
  });
  function closeModal() { modal.hidden = true; openButton.focus(); }
  closeButton.addEventListener('click', closeModal);
  modal.addEventListener('click', function (event) { if (event.target === modal) closeModal(); });
  document.addEventListener('keydown', function (event) { if (!modal.hidden && event.key === 'Escape') { event.stopPropagation(); closeModal(); } });

  toggle.addEventListener('click', function () {
    if (deadline) {
      remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      deadline = 0;
      toggle.textContent = 'Tiếp tục';
      timerStatus.textContent = 'Đã tạm dừng.';
    } else {
      if (!remaining) remaining = 25 * 60;
      deadline = Date.now() + remaining * 1000;
      toggle.textContent = 'Tạm dừng';
      timerStatus.textContent = 'Đang tập trung. Bạn có thể đóng cửa sổ này.';
    }
    drawTimer();
  });
  document.getElementById('utility-timer-reset').addEventListener('click', function () {
    deadline = 0; remaining = 25 * 60;
    toggle.textContent = 'Bắt đầu';
    timerStatus.textContent = '25 phút dành cho việc quan trọng.';
    drawTimer();
  });
  setInterval(function () { if (!modal.hidden) updateClock(); if (deadline) drawTimer(); }, 1000);

  function weatherDescription(code) {
    if (code === 0) return 'Trời quang';
    if (code <= 3) return 'Có mây';
    if (code <= 48) return 'Sương mù';
    if (code <= 67 || (code >= 80 && code <= 82)) return 'Có mưa';
    if (code <= 77 || (code >= 85 && code <= 86)) return 'Có tuyết';
    if (code >= 95) return 'Có giông';
    return 'Thời tiết hiện tại';
  }

  document.getElementById('utility-weather-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    var city = document.getElementById('utility-city').value.trim();
    var result = document.getElementById('utility-weather-result');
    if (!city) return;
    if (weatherRequest) weatherRequest.abort();
    var controller = new AbortController();
    weatherRequest = controller;
    var timeout = setTimeout(function () { controller.abort(); }, 12000);
    result.textContent = 'Đang tìm thời tiết…';
    try {
      var geoResponse = await fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(city) + '&count=1&language=vi&format=json', { signal: controller.signal });
      if (!geoResponse.ok) throw new Error('geocoding');
      var geo = await geoResponse.json();
      if (!geo.results || !geo.results.length) { result.textContent = 'Không tìm thấy thành phố. Hãy thử tên khác.'; return; }
      var place = geo.results[0];
      var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(place.latitude) + '&longitude=' + encodeURIComponent(place.longitude) + '&current=temperature_2m,weather_code&timezone=auto';
      var weatherResponse = await fetch(url, { signal: controller.signal });
      if (!weatherResponse.ok) throw new Error('weather');
      var data = await weatherResponse.json();
      if (!data.current || typeof data.current.temperature_2m !== 'number') throw new Error('invalid');
      result.textContent = place.name + (place.country ? ', ' + place.country : '') + ' · ' + Math.round(data.current.temperature_2m) + '°C · ' + weatherDescription(data.current.weather_code);
    } catch (error) {
      if (weatherRequest === controller) result.textContent = 'Không thể tải thời tiết. Vui lòng kiểm tra mạng và thử lại.';
    } finally {
      clearTimeout(timeout);
      if (weatherRequest === controller) weatherRequest = null;
    }
  });
  updateClock();
  drawTimer();
})();
