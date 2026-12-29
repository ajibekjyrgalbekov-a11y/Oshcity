/** Таймер Google Apps Script: каждые 10 минут с 8:00 до 21:00 по Бишкеку запускает на GitHub «Обновить квартиры».
 *  Ключ GitHub (fine-grained, только репозиторий Oshcity, право Actions: Read and write) хранится
 *  в Настройки проекта → Свойства скрипта → GITHUB_TOKEN. В код его не вписывать: репозиторий открытый.
 *  Один раз запустить install(). */
var RUN_URL = 'https://api.github.com/repos/ajibekjyrgalbekov-a11y/Oshcity/actions/workflows/update-apartments.yml/dispatches';

function install() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'tick') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(10).create();
  run_();
}

function tick() {
  var hour = Number(Utilities.formatDate(new Date(), 'Asia/Bishkek', 'H'));
  if (hour >= 8 && hour < 21) run_();
}

function run_() {
  var key = (PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN') || '').trim();
  if (!key) throw new Error('Добавьте свойство скрипта GITHUB_TOKEN');
  var r = UrlFetchApp.fetch(RUN_URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + key, Accept: 'application/vnd.github+json' },
    payload: JSON.stringify({ ref: 'main', inputs: { auto: 'true' } })
  });
  if (r.getResponseCode() >= 300) throw new Error('GitHub не запустил проверку: ' + r.getResponseCode());
}
