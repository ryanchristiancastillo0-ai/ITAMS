'use strict';
const message = document.querySelector('#message');
const title = document.querySelector('h1');
const button = document.querySelector('button');
const list = document.querySelector('ol');

async function checkSetup() {
  button.disabled = true;
  title.textContent = 'Checking local files…';
  message.textContent = 'Loading the face models from this site. Keep this tab open.';
  document.body.dataset.state = 'running';
  try {
    if (location.protocol === 'file:') throw new Error('Start PHP and open this page through localhost. Double-clicking the HTML file cannot run PHP.');
    if (typeof window.Human?.Human !== 'function') throw new Error('Check that PHP is running and both .part files are next to human.php.');
    const human = new Human.Human({
      backend: 'cpu',
      modelBasePath: new URL('./models/', location.href).href,
      cacheModels: false,
      face: {
        enabled: true,
        mesh: { enabled: true },
        description: { enabled: true },
        iris: { enabled: false },
        emotion: { enabled: false },
        antispoof: { enabled: true },
        liveness: { enabled: true }
      },
      body: { enabled: false },
      hand: { enabled: false },
      object: { enabled: false },
      gesture: { enabled: false },
      segmentation: { enabled: false }
    });
    await human.load();
    const stats = human.models.stats();
    console.info('Human.js local check', human.version, stats, human.models.list());
    if (human.version !== '3.3.6' || stats.numLoadedModels !== 5 || human.models.loaded().length !== 5)
      throw new Error('Check the 5 .json and 5 .bin files in the models folder. See the Network tab for failed requests.');
    document.body.dataset.state = 'ok';
    title.textContent = 'All 5 models loaded';
    message.textContent = 'The PHP script served Human.js and the browser loaded all five models from this site.';
    list.hidden = false;
    button.hidden = true;
  } catch (error) {
    console.error(error);
    document.body.dataset.state = 'error';
    title.textContent = 'Setup needs attention';
    message.textContent = error.message || 'Check the files in the models folder, then try again.';
    button.textContent = 'Reload and retry';
    button.disabled = false;
    button.onclick = () => location.reload();
  }
}
button.onclick = checkSetup;
