const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');

// The built theme, as users install it.
const themeCss = fs.readFileSync(path.join(__dirname, '..', 'moonstone.css'), 'utf8');
const xboxNavScript = fs.readFileSync(path.join(__dirname, 'moonstone-xbox-nav.js'), 'utf8');

const baseMuiStyles = `
  html, body { margin: 0; padding: 0; font-size: 16px; background: #101010; color: #fff; }
  .MuiModal-root, .MuiPopover-root { position: fixed; inset: 0; z-index: 1300; }
  .MuiBackdrop-root { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: -1; }
  .MuiPopover-paper {
    position: absolute;
    top: 64px;
    left: 64px;
    width: 250px;
    max-height: 50%;
    overflow-y: auto;
    outline: none;
  }
  .MuiAccordionSummary-root {
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 48px;
    padding: 0 16px;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
  }
  .MuiCollapse-root { overflow: hidden; }
  .MuiCollapse-hidden { height: 0; min-height: 0; visibility: hidden; }
  .MuiAccordionDetails-root { padding: 8px 16px; display: flex; flex-direction: column; gap: 6px; }
  .MuiMenuItem-root {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 40px;
    padding: 6px 16px;
    list-style: none;
  }
`;

function buildPageHtml({ layoutClass, bodyHtml }) {
  return `<!doctype html>
<html dir="ltr" class="${layoutClass}">
<head>
  <meta charset="utf-8">
  <style>${baseMuiStyles}</style>
  <style>${themeCss}</style>
</head>
<body class="${layoutClass}">
  ${bodyHtml}
</body>
</html>`;
}

function resolveChromiumExecutable() {
  if (process.env.MOONSTONE_CHROMIUM_PATH) return process.env.MOONSTONE_CHROMIUM_PATH;
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) return undefined;

  const cacheDir = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  if (cacheDir && fs.existsSync(cacheDir)) {
    const entries = fs.readdirSync(cacheDir).sort().reverse();
    for (const entry of entries) {
      if (entry.startsWith('chromium_headless_shell-')) {
        const candidate = path.join(cacheDir, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(candidate)) return candidate;
      }
      if (entry.startsWith('chromium-')) {
        const candidate = path.join(cacheDir, entry, 'chrome-linux64', 'chrome');
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }

  return undefined;
}

let browser;

before(async () => {
  // Chromium's socket paths break under a very long TMPDIR, so give the
  // browser a short one without changing this process's environment.
  const browserEnv = { ...process.env };
  if ((browserEnv.TMPDIR || '').length > 60 && fs.existsSync('/tmp')) browserEnv.TMPDIR = '/tmp';
  browser = await chromium.launch({
    executablePath: resolveChromiumExecutable(),
    args: ['--no-sandbox'],
    env: browserEnv
  });
});

after(async () => {
  if (browser) await browser.close();
});

test('Node safety: requiring moonstone-xbox-nav.js in Node does not throw', () => {
  assert.doesNotThrow(() => {
    require(path.join(__dirname, 'moonstone-xbox-nav.js'));
  });
});

test('1. #filter-popover in .layout-tv auto-focuses first .MuiAccordionSummary-root on open and after explicit paper.focus()', async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await page.setContent(buildPageHtml({
      layoutClass: 'layout-tv',
      bodyHtml: `<button id="filter-trigger" type="button">Filter</button>`
    }));
    await page.addScriptTag({ content: xboxNavScript });

    await page.evaluate(() => {
      document.getElementById('filter-trigger').focus();
      const popover = document.createElement('div');
      popover.id = 'filter-popover';
      popover.className = 'MuiPopover-root MuiModal-root';
      popover.innerHTML = `
        <div class="MuiBackdrop-root"></div>
        <div class="MuiPopover-paper" tabindex="-1">
          <div class="MuiAccordion-root">
            <button id="acc-1" class="MuiButtonBase-root MuiAccordionSummary-root" type="button">Filters</button>
            <div class="MuiCollapse-root MuiCollapse-hidden">
              <div class="MuiAccordionDetails-root">
                <label><input id="chk-hidden" type="checkbox"> Played</label>
              </div>
            </div>
          </div>
          <div class="MuiAccordion-root">
            <button id="acc-2" class="MuiButtonBase-root MuiAccordionSummary-root" type="button">Genres</button>
            <div class="MuiCollapse-root MuiCollapse-hidden">
              <div class="MuiAccordionDetails-root">
                <label><input id="chk-genre-hidden" type="checkbox"> Action</label>
              </div>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(popover);
      popover.querySelector('.MuiPopover-paper').focus();
    });

    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'acc-1');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'acc-1');

    // Focusing the paper again sends focus back into the first accordion.
    await page.evaluate(() => {
      document.querySelector('#filter-popover .MuiPopover-paper').focus();
    });

    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'acc-1');
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      'acc-1',
      'moonstone-xbox-nav.js must redirect focus from .MuiPopover-paper to the first visible control'
    );
  } finally {
    await page.close();
  }
});

test('2. #selectview-popover in .layout-tv upgrades <li class="MuiMenuItem-root"> and handles Enter independently from nested gear <button>', async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await page.setContent(buildPageHtml({
      layoutClass: 'layout-tv',
      bodyHtml: `<button id="view-trigger" type="button">View</button>`
    }));
    await page.addScriptTag({ content: xboxNavScript });

    await page.evaluate(() => {
      window.__clicks = { gridLi: 0, gearBtn: 0, listLi: 0, disabledLi: 0 };
      const popover = document.createElement('div');
      popover.id = 'selectview-popover';
      popover.className = 'MuiPopover-root MuiModal-root';
      popover.innerHTML = `
        <div class="MuiBackdrop-root"></div>
        <div class="MuiPopover-paper" tabindex="-1">
          <ul class="MuiList-root">
            <li id="li-grid" class="MuiButtonBase-root MuiMenuItem-root" role="menuitem" tabindex="-1">
              <span>Grid View</span>
              <button id="gear-btn" class="MuiIconButton-root" type="button">Settings</button>
            </li>
            <li id="li-list" class="MuiButtonBase-root MuiMenuItem-root" role="menuitem" tabindex="-1">
              <span>List View</span>
            </li>
            <li id="li-disabled" class="MuiButtonBase-root MuiMenuItem-root Mui-disabled" aria-disabled="true" role="menuitem" tabindex="-1">
              <span>Disabled View</span>
            </li>
          </ul>
        </div>
      `;
      document.body.appendChild(popover);

      document.getElementById('li-grid').addEventListener('click', () => {
        window.__clicks.gridLi += 1;
      });
      document.getElementById('gear-btn').addEventListener('click', e => {
        e.stopPropagation();
        window.__clicks.gearBtn += 1;
      });
      document.getElementById('li-list').addEventListener('click', () => {
        window.__clicks.listLi += 1;
      });
      document.getElementById('li-disabled').addEventListener('click', () => {
        window.__clicks.disabledLi += 1;
      });
    });

    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'li-grid');

    const attrs = await page.evaluate(() => ({
      gridFocusable: document.getElementById('li-grid').classList.contains('focusable'),
      gridTabIndex: document.getElementById('li-grid').getAttribute('tabindex'),
      listFocusable: document.getElementById('li-list').classList.contains('focusable'),
      listTabIndex: document.getElementById('li-list').getAttribute('tabindex'),
      disabledFocusable: document.getElementById('li-disabled').classList.contains('focusable')
    }));
    assert.deepEqual(attrs, {
      gridFocusable: true,
      gridTabIndex: '0',
      listFocusable: true,
      listTabIndex: '0',
      disabledFocusable: false
    });

    // Press Enter on focused <li id="li-grid">
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.__clicks), {
      gridLi: 1,
      gearBtn: 0,
      listLi: 0,
      disabledLi: 0
    });

    // Press Space on <li id="li-list">
    await page.evaluate(() => document.getElementById('li-list').focus());
    await page.keyboard.press('Space');
    assert.deepEqual(await page.evaluate(() => window.__clicks), {
      gridLi: 1,
      gearBtn: 0,
      listLi: 1,
      disabledLi: 0
    });

    // Press GamepadA (keyCode 195) on <li id="li-grid">
    await page.evaluate(() => document.getElementById('li-grid').focus());
    await page.evaluate(() => {
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'GamepadA',
        keyCode: 195,
        which: 195,
        bubbles: true,
        cancelable: true
      }));
    });
    assert.deepEqual(await page.evaluate(() => window.__clicks), {
      gridLi: 2,
      gearBtn: 0,
      listLi: 1,
      disabledLi: 0
    });

    // Focus nested gear <button> and press Enter: only gearBtn increments
    await page.evaluate(() => document.getElementById('gear-btn').focus());
    assert.equal(await page.evaluate(() => document.activeElement.id), 'gear-btn');
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.__clicks), {
      gridLi: 2,
      gearBtn: 1,
      listLi: 1,
      disabledLi: 0
    });
  } finally {
    await page.close();
  }
});

test('3. GamepadB closes open #filter-popover and blocks window keydown back spy, but passes through when closed', async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await page.setContent(buildPageHtml({
      layoutClass: 'layout-tv',
      bodyHtml: `<button id="filter-trigger" type="button">Filter</button>`
    }));

    // Register Jellyfin-style window bubble spy BEFORE moonstone-xbox-nav.js loads
    await page.evaluate(() => {
      window.__windowBackSpyHits = [];
      window.addEventListener('keydown', e => {
        if (e.key === 'GamepadB' || e.keyCode === 196 || e.key === 'Escape' || e.keyCode === 27) {
          window.__windowBackSpyHits.push({ key: e.key, keyCode: e.keyCode });
        }
      });
    });

    await page.addScriptTag({ content: xboxNavScript });

    // Open #filter-popover from #filter-trigger
    await page.evaluate(() => {
      document.getElementById('filter-trigger').focus();
      const popover = document.createElement('div');
      popover.id = 'filter-popover';
      popover.className = 'MuiPopover-root MuiModal-root';
      popover.innerHTML = `
        <div class="MuiBackdrop-root"></div>
        <div class="MuiPopover-paper" tabindex="-1">
          <button id="acc-1" class="MuiButtonBase-root MuiAccordionSummary-root" type="button">Filters</button>
        </div>
      `;
      window.__escapeReceivedInModal = 0;
      popover.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
          window.__escapeReceivedInModal += 1;
          e.stopPropagation();
          popover.remove();
        }
      });
      document.body.appendChild(popover);
    });

    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'acc-1');

    // Dispatch GamepadB (keyCode 196) while #filter-popover is open
    await page.evaluate(() => {
      const target = document.activeElement || document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'GamepadB',
        keyCode: 196,
        which: 196,
        bubbles: true,
        cancelable: true
      }));
    });

    await page.waitForFunction(() => !document.getElementById('filter-popover'));
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'filter-trigger');

    assert.equal(await page.evaluate(() => window.__escapeReceivedInModal), 1);
    assert.deepEqual(
      await page.evaluate(() => window.__windowBackSpyHits),
      [],
      'GamepadB while popover is open must NOT reach Jellyfin window back listener'
    );

    // Also test backdrop fallback when Escape listener is NOT wired on modal
    await page.evaluate(() => {
      const popover = document.createElement('div');
      popover.id = 'filter-popover';
      popover.className = 'MuiPopover-root MuiModal-root';
      popover.innerHTML = `
        <div class="MuiBackdrop-root"></div>
        <div class="MuiPopover-paper" tabindex="-1">
          <button id="acc-fallback" class="MuiButtonBase-root MuiAccordionSummary-root" type="button">Filters</button>
        </div>
      `;
      popover.querySelector('.MuiBackdrop-root').addEventListener('click', () => {
        popover.remove();
      });
      document.body.appendChild(popover);
    });

    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'acc-fallback');
    await page.evaluate(() => {
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'GamepadB',
        keyCode: 196,
        which: 196,
        bubbles: true,
        cancelable: true
      }));
    });
    await page.waitForFunction(() => !document.getElementById('filter-popover'));
    assert.deepEqual(
      await page.evaluate(() => window.__windowBackSpyHits),
      [],
      'Backdrop fallback must close popover without leaking Escape/GamepadB to window spy'
    );

    // Now with NO popover/modal open, GamepadB MUST pass through to window spy
    await page.evaluate(() => {
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'GamepadB',
        keyCode: 196,
        which: 196,
        bubbles: true,
        cancelable: true
      }));
    });

    assert.deepEqual(await page.evaluate(() => window.__windowBackSpyHits), [
      { key: 'GamepadB', keyCode: 196 }
    ]);
  } finally {
    await page.close();
  }
});

test('3b. Back/B and Escape are left to a classic Jellyfin dialog opened over an MUI popover', async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await page.setContent(buildPageHtml({
      layoutClass: 'layout-tv',
      bodyHtml: `<button id="menu-trigger" type="button">Menu</button>`
    }));
    // Jellyfin's dialog helper closes a classic dialog on Back from a window listener.
    await page.evaluate(() => {
      window.__windowBackSpyHits = [];
      window.addEventListener('keydown', (e) => {
        if (e.key === 'GamepadB' || e.keyCode === 196 || e.key === 'Escape' || e.keyCode === 27) {
          window.__windowBackSpyHits.push({ key: e.key, prevented: e.defaultPrevented });
        }
      });
    });
    await page.addScriptTag({ content: xboxNavScript });
    await page.evaluate(() => {
      const popover = document.createElement('div');
      popover.id = 'menu-popover';
      popover.className = 'MuiPopover-root MuiModal-root';
      popover.innerHTML = `<div class="MuiBackdrop-root"></div>
        <div class="MuiPopover-paper" tabindex="-1"><button id="item-1" class="MuiButtonBase-root MuiAccordionSummary-root" type="button">Item</button></div>`;
      window.__muiEscapes = 0;
      popover.addEventListener('keydown', (e) => { if (e.key === 'Escape') { window.__muiEscapes += 1; e.stopPropagation(); popover.remove(); } });
      document.body.appendChild(popover);
    });
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'item-1');
    // An action sheet opens over it, in Jellyfin's .dialogContainer (z-index 999999).
    await page.evaluate(() => {
      const container = document.createElement('div');
      container.className = 'dialogContainer';
      container.style.cssText = 'position: fixed; inset: 0; z-index: 999999;';
      container.innerHTML = `<div class="focuscontainer dialog actionsheet-not-fullscreen actionSheet opened" style="position: fixed; top: 100px; left: 100px; width: 200px; height: 120px;">
        <button id="sheet-row" class="listItem listItem-button actionSheetMenuItem" type="button">Row</button></div>`;
      document.body.appendChild(container);
      document.getElementById('sheet-row').focus();
    });
    for (const key of [{ key: 'GamepadB', keyCode: 196 }, { key: 'Escape', keyCode: 27 }]) {
      await page.evaluate((k) => {
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { ...k, which: k.keyCode, bubbles: true, cancelable: true }));
      }, key);
    }
    assert.ok(await page.evaluate(() => Boolean(document.getElementById('menu-popover'))), 'the MUI popover under the sheet stays open');
    assert.equal(await page.evaluate(() => window.__muiEscapes), 0, 'no Escape was sent to the popover');
    assert.deepEqual(await page.evaluate(() => window.__windowBackSpyHits), [
      { key: 'GamepadB', prevented: false },
      { key: 'Escape', prevented: false }
    ], 'Back and Escape reach Jellyfin, which closes the sheet');
    // With the sheet gone, Back closes the popover again.
    await page.evaluate(() => {
      document.querySelector('.dialogContainer').remove();
      document.getElementById('item-1').focus();
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'GamepadB', keyCode: 196, which: 196, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => !document.getElementById('menu-popover'));
  } finally {
    await page.close();
  }
});

test('4. ArrowDown / ArrowUp inside #filter-popover and #selectview-popover in .layout-desktop roves focus sequentially', async () => {
  const filterPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await filterPage.setContent(buildPageHtml({
      layoutClass: 'layout-desktop',
      bodyHtml: `
        <div id="filter-popover" class="MuiPopover-root MuiModal-root">
          <div class="MuiBackdrop-root"></div>
          <div class="MuiPopover-paper" tabindex="-1">
            <div class="MuiAccordion-root">
              <button id="f-acc-1" class="MuiButtonBase-root MuiAccordionSummary-root" type="button">Filters</button>
              <div class="MuiCollapse-root">
                <div class="MuiAccordionDetails-root">
                  <label><input id="f-chk-1" type="checkbox"> Played</label>
                  <label><input id="f-chk-2" type="checkbox"> Unplayed</label>
                </div>
              </div>
            </div>
            <div class="MuiAccordion-root">
              <button id="f-acc-2" class="MuiButtonBase-root MuiAccordionSummary-root" type="button">Genres</button>
              <div class="MuiCollapse-root MuiCollapse-hidden">
                <div class="MuiAccordionDetails-root">
                  <label><input id="f-chk-collapsed" type="checkbox"> Hidden Genre</label>
                </div>
              </div>
            </div>
          </div>
        </div>
      `
    }));
    await filterPage.addScriptTag({ content: xboxNavScript });

    await filterPage.evaluate(() => document.getElementById('f-acc-1').focus());
    const filterForward = [];
    for (let i = 0; i < 4; i++) {
      await filterPage.keyboard.press('ArrowDown');
      filterForward.push(await filterPage.evaluate(() => document.activeElement.id));
    }
    assert.deepEqual(filterForward, ['f-chk-1', 'f-chk-2', 'f-acc-2', 'f-acc-1']);

    await filterPage.keyboard.press('ArrowUp');
    assert.equal(await filterPage.evaluate(() => document.activeElement.id), 'f-acc-2');
  } finally {
    await filterPage.close();
  }

  // Now test #selectview-popover in a fresh .layout-desktop page
  const viewPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await viewPage.setContent(buildPageHtml({
      layoutClass: 'layout-desktop',
      bodyHtml: `
        <div id="selectview-popover" class="MuiPopover-root MuiModal-root">
          <div class="MuiBackdrop-root"></div>
          <div class="MuiPopover-paper" tabindex="-1">
            <ul class="MuiList-root">
              <li id="sv-grid" class="MuiButtonBase-root MuiMenuItem-root" role="menuitem" tabindex="-1">
                <span>Grid</span>
                <button id="sv-gear" type="button">Gear</button>
              </li>
              <li id="sv-primary" class="MuiButtonBase-root MuiMenuItem-root" role="menuitem" tabindex="-1">
                <span>Primary</span>
              </li>
              <li id="sv-list" class="MuiButtonBase-root MuiMenuItem-root" role="menuitem" tabindex="-1">
                <span>List</span>
              </li>
            </ul>
          </div>
        </div>
      `
    }));
    await viewPage.addScriptTag({ content: xboxNavScript });

    await viewPage.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(resolve));
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
      document.querySelector('#selectview-popover .MuiPopover-paper').focus();
    });
    const viewForward = [];
    for (let i = 0; i < 4; i++) {
      await viewPage.keyboard.press('ArrowDown');
      viewForward.push(await viewPage.evaluate(() => document.activeElement.id));
    }
    assert.deepEqual(viewForward, ['sv-grid', 'sv-gear', 'sv-primary', 'sv-list']);

    await viewPage.keyboard.press('ArrowUp');
    assert.equal(await viewPage.evaluate(() => document.activeElement.id), 'sv-primary');
  } finally {
    await viewPage.close();
  }
});

test('5. Legacy .dialog.filterDialog.opened in .layout-tv focuses first visible control when activeElement is body', async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await page.setContent(buildPageHtml({
      layoutClass: 'layout-tv',
      bodyHtml: `<div id="app"></div>`
    }));
    await page.addScriptTag({ content: xboxNavScript });

    await page.evaluate(() => {
      const dlg = document.createElement('div');
      dlg.className = 'dialog filterDialog opened';
      dlg.innerHTML = `
        <div class="filterDialogContent">
          <button id="legacy-collapsible" class="emby-collapsible-button" type="button">Features</button>
          <input id="legacy-chk" type="checkbox">
        </div>
      `;
      document.body.appendChild(dlg);
    });

    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'legacy-collapsible');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'legacy-collapsible');
  } finally {
    await page.close();
  }
});

test('6. Back/B waits for an animated MUI close, Escape reaches inner controls first, and #sort-popover roves with arrows', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.setContent(buildPageHtml({
      layoutClass: 'layout-desktop',
      bodyHtml: `<button id="sort-trigger" type="button">Sort</button>`
    }));
    // Jellyfin's window-level handler ignores keys that were already handled.
    await page.evaluate(() => {
      window.__backHits = [];
      window.addEventListener('keydown', e => {
        if (!e.defaultPrevented && (e.key === 'Escape' || e.key === 'GamepadB')) window.__backHits.push(e.key);
      });
    });
    await page.addScriptTag({ content: xboxNavScript });

    // A popover that behaves like MUI: Escape closes it (stopping the event),
    // the paper fades for 250ms, and only then is the popover removed.
    const openPopover = () => page.evaluate(() => {
      document.getElementById('sort-trigger').focus();
      window.__backdropClicks = 0;
      window.__innerEscapes = 0;
      const popover = document.createElement('div');
      popover.id = 'sort-popover';
      popover.className = 'MuiPopover-root MuiModal-root';
      popover.innerHTML = `
        <div class="MuiBackdrop-root"></div>
        <div class="MuiPopover-paper" tabindex="-1" style="transition: opacity 250ms">
          <button id="s-1" class="MuiButtonBase-root" type="button">Name</button>
          <button id="s-2" class="MuiButtonBase-root" type="button">Date added</button>
          <input id="s-search" type="text">
        </div>`;
      const close = () => {
        if (popover.dataset.closing) return;
        popover.dataset.closing = '1';
        popover.querySelector('.MuiPopover-paper').style.opacity = '0.5';
        setTimeout(() => popover.remove(), 250);
      };
      popover.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
      });
      popover.querySelector('.MuiBackdrop-root').addEventListener('click', () => { window.__backdropClicks += 1; close(); });
      // An inner control with its own popup closes that popup on Escape and stops the event.
      popover.querySelector('#s-search').addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.stopPropagation(); window.__innerEscapes += 1; }
      });
      document.body.appendChild(popover);
    });

    await openPopover();
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 's-1');

    // Arrow keys rove inside #sort-popover too.
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.id), 's-2');
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.evaluate(() => document.activeElement.id), 's-1');

    // Escape inside an inner control is that control's: the popover stays open.
    await page.evaluate(() => document.getElementById('s-search').focus());
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.__innerEscapes), 1);
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('sort-popover'))), true);

    // GamepadB closes it through MUI's own Escape path: no backdrop click while
    // it animates out, and focus goes back to the trigger once it is gone.
    await page.evaluate(() => {
      document.getElementById('s-1').focus();
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'GamepadB', keyCode: 196, bubbles: true, cancelable: true }));
    });
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('sort-popover'))), true, 'still animating out');
    await page.waitForFunction(() => !document.getElementById('sort-popover'));
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'sort-trigger');
    assert.equal(await page.evaluate(() => window.__backdropClicks), 0, 'no second dismissal');

    // A real Escape with focus inside goes to MUI and never reaches the back handler.
    await openPopover();
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 's-1');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('sort-popover'));
    assert.equal(await page.evaluate(() => window.__backdropClicks), 0);

    // Escape with focus lost outside the popover still closes it.
    await openPopover();
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 's-1');
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('sort-popover'));

    // A dialog that ignores Escape stays open, and the key still isn't treated as Back.
    await page.evaluate(() => {
      const dialog = document.createElement('div');
      dialog.id = 'stubborn';
      dialog.className = 'MuiModal-root MuiDialog-root';
      dialog.innerHTML = `<div class="MuiBackdrop-root"></div><div class="MuiDialog-paper" style="position:absolute;top:80px;left:80px;width:300px;height:200px"><button id="d-1" type="button">OK</button></div>`;
      document.body.appendChild(dialog);
      document.getElementById('d-1').focus();
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('stubborn'))), true);
    assert.deepEqual(await page.evaluate(() => window.__backHits), [], 'nothing leaked to the back handler');
    await page.evaluate(() => document.getElementById('stubborn').remove());

    // With nothing open, Escape and B reach Jellyfin as before.
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => window.__backHits), ['Escape']);
  } finally {
    await page.close();
  }
});

test('6b. A menu or drawer MUI keeps mounted while closed is entered when it opens and gives focus back to whichever control opened it', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    // Jellyfin's header menus and its drawer stay mounted while closed: MUI
    // hides them with .MuiModal-hidden, and only adds aria-hidden once one
    // has been open. Focus sits on another control when the page loads.
    await page.setContent(buildPageHtml({
      layoutClass: 'layout-tv',
      bodyHtml: `
        <style>.MuiModal-hidden { visibility: hidden; }</style>
        <button id="other" type="button">Search</button>
        <button id="user" type="button">User</button>
        <button id="second" type="button">Account</button>
        <button id="hamburger" type="button">Menu</button>
        <div id="user-menu" class="MuiPopover-root MuiMenu-root MuiModal-root MuiModal-hidden" role="presentation">
          <div class="MuiBackdrop-root"></div>
          <div class="MuiPopover-paper MuiMenu-paper" tabindex="-1">
            <ul role="menu"><li id="m-1" class="MuiMenuItem-root" role="menuitem" tabindex="-1">Profile</li><li id="m-2" class="MuiMenuItem-root" role="menuitem" tabindex="-1">Sign out</li></ul>
          </div>
        </div>
        <div id="drawer" class="MuiDrawer-root MuiDrawer-modal MuiModal-root MuiModal-hidden" role="presentation">
          <div class="MuiBackdrop-root"></div>
          <div class="MuiDrawer-paper" style="position: fixed; top: 0; left: 0; width: 240px; height: 100%;"><button id="d-1" type="button">Home</button></div>
        </div>`
    }));
    await page.evaluate(() => {
      document.getElementById('other').focus();
      // MUI closes on Escape and stops the event; the overlay stays mounted.
      for (const id of ['user-menu', 'drawer']) {
        const overlay = document.getElementById(id);
        overlay.addEventListener('keydown', e => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          overlay.classList.add('MuiModal-hidden');
          overlay.setAttribute('aria-hidden', 'true');
        });
      }
      window.__open = (triggerId, overlayId) => {
        document.getElementById(triggerId).focus();
        const overlay = document.getElementById(overlayId);
        overlay.classList.remove('MuiModal-hidden');
        overlay.removeAttribute('aria-hidden');
      };
      window.__back = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'GamepadB', keyCode: 196, bubbles: true, cancelable: true }));
    });
    await page.addScriptTag({ content: xboxNavScript });
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'other', 'a closed menu takes no focus at load');

    for (const trigger of ['user', 'second', 'user']) {
      await page.evaluate((id) => window.__open(id, 'user-menu'), trigger);
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'm-1', null, { timeout: 2000 })
        .catch(async () => assert.fail(`opened from #${trigger}: focus stayed on #${await page.evaluate(() => document.activeElement.id)}`));
      await page.evaluate(() => window.__back());
      await page.waitForFunction((id) => document.activeElement && document.activeElement.id === id, trigger, { timeout: 2000 })
        .catch(async () => assert.fail(`opened from #${trigger}: Back gave focus to #${await page.evaluate(() => document.activeElement.id)}`));
      assert.equal(await page.evaluate(() => document.getElementById('user-menu').classList.contains('MuiModal-hidden')), true, 'the menu closed');
    }

    await page.evaluate(() => window.__open('hamburger', 'drawer'));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.evaluate(() => document.getElementById('d-1').focus());
    await page.evaluate(() => window.__back());
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'hamburger', null, { timeout: 2000 })
      .catch(async () => assert.fail(`drawer: Back gave focus to #${await page.evaluate(() => document.activeElement.id)}`));
  } finally {
    await page.close();
  }
});

const helperTag = '<script defer="defer" src="moonstone-xbox-nav.js"></script>';
const helperHtml = '<!doctype html><html><head><title>Jellyfin</title></head><body dir="ltr"><div id="reactRoot"><div class="splashLogo"></div></div></body></html>';

// Folders and files the helper is meant to trust: owned by this user and not
// writable by group or others, whatever the umask.
function makeDir(dir, mode = 0o755) {
  fs.mkdirSync(dir, { recursive: true });
  fs.chmodSync(dir, mode);
  return dir;
}

function makeFile(file, content, mode = 0o644) {
  fs.writeFileSync(file, content, 'utf8');
  fs.chmodSync(file, mode);
  return file;
}

// What a path is right now, without following a final link: null, a link
// target, a folder, or a file's mode and text.
function snapshot(file) {
  let st;
  try {
    st = fs.lstatSync(file);
  } catch {
    return null;
  }
  if (st.isSymbolicLink()) return { link: fs.readlinkSync(file) };
  if (st.isDirectory()) return { dir: true };
  return { mode: st.mode & 0o7777, text: fs.readFileSync(file, 'utf8') };
}

function runHelper(args, env, { cwd, umask } = {}) {
  const helper = path.join(__dirname, 'ensure-moonstone-jellyfin-web.sh');
  // A umask is set by a bash that then runs the helper in its place.
  const [file, argv] = umask === undefined ? [helper, args] : ['bash', ['-c', `umask ${umask} && exec "$0" "$@"`, helper, ...args]];
  try {
    const stdout = execFileSync(file, argv, {
      env,
      cwd,
      encoding: 'utf8',
      stdio: 'pipe'
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err) {
    return { status: err.status, stdout: String(err.stdout || ''), stderr: String(err.stderr || '') };
  }
}

// A PATH holding only the tools the helper uses, so each index.html editor
// (perl, then python3, then node) can be tested on its own.
function makeToolDir(root, name, exclude) {
  const dir = makeDir(path.join(root, name));
  const tools = ['bash', 'id', 'stat', 'dirname', 'basename', 'install', 'mkdir', 'date', 'cp',
    'mktemp', 'chmod', 'chown', 'mv', 'rm', 'grep', 'cmp', 'cat', 'perl', 'python3'];
  for (const tool of tools) {
    if (exclude.includes(tool)) continue;
    let found = '';
    try {
      found = execFileSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim();
    } catch {
      found = '';
    }
    if (found) fs.symlinkSync(found, path.join(dir, tool));
  }
  if (!exclude.includes('node')) fs.symlinkSync(process.execPath, path.join(dir, 'node'));
  return dir;
}

test('7. ensure-moonstone-jellyfin-web.sh idempotently installs, self-heals after simulated upgrade, removes cleanly, and contains no private paths', () => {
  const helperPath = path.join(__dirname, 'ensure-moonstone-jellyfin-web.sh');
  const helperContent = fs.readFileSync(helperPath, 'utf8');

  assert.equal(new RegExp('/ho' + 'me/', 'i').test(helperContent), false);
  assert.equal(/\/Users\//i.test(helperContent), false);
  assert.equal(/\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(helperContent), false);
  assert.equal(/(?:ghp_|github_pat_)/.test(helperContent), false);
  assert.equal(/\/etc\/jellyfin/.test(helperContent), false, 'the helper must not read from /etc/jellyfin');

  const helpOut = execFileSync(helperPath, ['--help'], { encoding: 'utf8' });
  assert.match(helpOut, /--remove/);
  assert.match(helpOut, /JELLYFIN_WEB_DIR/);

  assert.throws(
    () => execFileSync(helperPath, ['--invalid-flag'], { encoding: 'utf8', stdio: 'pipe' }),
    err => err && err.status === 2
  );

  const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moonstone-xbox-helper-')));
  try {
    fs.chmodSync(tmpRoot, 0o700);
    const webDir = makeDir(path.join(tmpRoot, 'web'));
    const backupDir = path.join(tmpRoot, 'backups');
    const srcDirTmp = makeDir(path.join(tmpRoot, 'src'));
    const srcJsPath = makeFile(path.join(srcDirTmp, 'moonstone-xbox-nav.js'), xboxNavScript);
    const indexHtmlPath = path.join(webDir, 'index.html');
    const deployedJsPath = path.join(webDir, 'moonstone-xbox-nav.js');

    const baseEnv = {
      ...process.env,
      JELLYFIN_WEB_DIR: webDir,
      JELLYFIN_BACKUP_DIR: backupDir,
      MOONSTONE_XBOX_JS: srcJsPath
    };

    // Absent index.html: graceful exit 0 with no writes
    execFileSync(helperPath, [], { env: baseEnv, encoding: 'utf8' });
    assert.equal(fs.existsSync(deployedJsPath), false);
    assert.equal(fs.existsSync(backupDir), false);

    // Absent source JS: graceful exit 0 leaving index.html untouched
    const originalHtml = helperHtml;
    makeFile(indexHtmlPath, originalHtml);
    execFileSync(helperPath, [], {
      env: { ...baseEnv, MOONSTONE_XBOX_JS: path.join(tmpRoot, 'missing-moonstone-xbox-nav.js') },
      encoding: 'utf8'
    });
    assert.equal(fs.readFileSync(indexHtmlPath, 'utf8'), originalHtml);
    assert.equal(fs.existsSync(deployedJsPath), false);
    assert.equal(fs.existsSync(backupDir), false);

    // Run 1: install JS, write 1 backup, inject <script> directly before </body>
    execFileSync(helperPath, [], { env: baseEnv, encoding: 'utf8' });
    assert.equal(fs.readFileSync(deployedJsPath, 'utf8'), xboxNavScript);
    assert.equal(fs.statSync(deployedJsPath).mode & 0o777, 0o644);

    const expectedInjectedHtml = originalHtml.replace('</body>', `${helperTag}</body>`);
    assert.equal(fs.readFileSync(indexHtmlPath, 'utf8'), expectedInjectedHtml);
    assert.equal(fs.readFileSync(indexHtmlPath, 'utf8').endsWith('</html>'), true);

    const backupsAfterRun1 = fs.readdirSync(backupDir);
    assert.equal(backupsAfterRun1.length, 1);
    assert.match(backupsAfterRun1[0], /^index\.html\.pre-moonstone-\d{14}$/);
    assert.equal(fs.readFileSync(path.join(backupDir, backupsAfterRun1[0]), 'utf8'), originalHtml);

    // Run 2: backdate mtimes slightly and assert idempotency (no file rewrites or new backups)
    const backdatedSec = Math.floor(Date.now() / 1000) - 10;
    fs.utimesSync(indexHtmlPath, backdatedSec, backdatedSec);
    fs.utimesSync(deployedJsPath, backdatedSec, backdatedSec);
    const beforeHtmlMtime = fs.statSync(indexHtmlPath).mtimeMs;
    const beforeJsMtime = fs.statSync(deployedJsPath).mtimeMs;

    execFileSync(helperPath, [], { env: baseEnv, encoding: 'utf8' });
    assert.equal(fs.statSync(indexHtmlPath).mtimeMs, beforeHtmlMtime);
    assert.equal(fs.statSync(deployedJsPath).mtimeMs, beforeJsMtime);
    assert.equal(fs.readFileSync(indexHtmlPath, 'utf8').split('moonstone-xbox-nav.js').length - 1, 1);
    assert.equal(fs.readdirSync(backupDir).length, 1);

    // Run 3: simulate apt upgrade overwriting index.html + updating source JS
    makeFile(indexHtmlPath, originalHtml);
    const updatedJs = xboxNavScript + '\n/* updated */\n';
    makeFile(srcJsPath, updatedJs);

    execFileSync(helperPath, [], { env: baseEnv, encoding: 'utf8' });
    assert.equal(fs.readFileSync(indexHtmlPath, 'utf8'), expectedInjectedHtml);
    assert.equal(fs.readFileSync(deployedJsPath, 'utf8'), updatedJs);

    // Remove: restores exact original upstream bytes and deletes deployed JS
    execFileSync(helperPath, ['--remove'], { env: baseEnv, encoding: 'utf8' });
    assert.equal(Buffer.compare(fs.readFileSync(indexHtmlPath), Buffer.from(originalHtml, 'utf8')), 0);
    assert.equal(fs.existsSync(deployedJsPath), false);

    // Case-insensitive </BODY> handling check
    const upperWebDir = makeDir(path.join(tmpRoot, 'web-upper'));
    const upperBackupDir = path.join(tmpRoot, 'backups-upper');
    const upperHtml = '<HTML><BODY><DIV>Test</DIV></BODY></HTML>';
    makeFile(path.join(upperWebDir, 'index.html'), upperHtml);
    const upperEnv = {
      ...baseEnv,
      JELLYFIN_WEB_DIR: upperWebDir,
      JELLYFIN_BACKUP_DIR: upperBackupDir
    };
    execFileSync(helperPath, [], { env: upperEnv, encoding: 'utf8' });
    assert.equal(
      fs.readFileSync(path.join(upperWebDir, 'index.html'), 'utf8'),
      `<HTML><BODY><DIV>Test</DIV>${helperTag}</BODY></HTML>`
    );
    execFileSync(helperPath, ['--remove'], { env: upperEnv, encoding: 'utf8' });
    assert.equal(fs.readFileSync(path.join(upperWebDir, 'index.html'), 'utf8'), upperHtml);
    assert.equal(fs.existsSync(path.join(upperWebDir, 'moonstone-xbox-nav.js')), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('8. ensure-moonstone-jellyfin-web.sh refuses sources and folders that anyone else can change, and writes nothing', () => {
  const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moonstone-xbox-hostile-')));
  try {
    fs.chmodSync(tmpRoot, 0o700);
    const goodSrcDir = makeDir(path.join(tmpRoot, 'src'));
    const goodSrc = makeFile(path.join(goodSrcDir, 'moonstone-xbox-nav.js'), xboxNavScript);
    const secret = makeFile(path.join(goodSrcDir, 'secret.txt'), 'root:$6$not-a-real-hash:19000:0:99999:7:::\n', 0o600);
    let caseNo = 0;

    // Each case gets a fresh web folder, and must exit 1 without writing anything.
    function expectRefusal(label, setup, modes = [[], ['--remove']]) {
      caseNo += 1;
      const caseDir = makeDir(path.join(tmpRoot, `case-${caseNo}`));
      const webDir = makeDir(path.join(caseDir, 'web'));
      const backupDir = path.join(caseDir, 'backups');
      makeFile(path.join(webDir, 'index.html'), helperHtml);
      const env = { ...process.env, JELLYFIN_WEB_DIR: webDir, JELLYFIN_BACKUP_DIR: backupDir, MOONSTONE_XBOX_JS: goodSrc };
      setup({ caseDir, webDir, backupDir, env });
      const before = fs.readdirSync(webDir).sort();
      const indexBefore = snapshot(path.join(webDir, 'index.html'));
      const jsBefore = snapshot(path.join(webDir, 'moonstone-xbox-nav.js'));
      for (const args of modes) {
        const result = runHelper(args, env);
        assert.equal(result.status, 1, `${label} ${args.join(' ')}: expected exit 1, got ${result.status}`);
        assert.match(result.stderr, /Refusing to continue/, `${label}: explains the refusal`);
        assert.deepEqual(fs.readdirSync(webDir).sort(), before, `${label}: web folder unchanged`);
        assert.deepEqual(snapshot(path.join(webDir, 'index.html')), indexBefore, `${label}: index.html unchanged`);
        assert.deepEqual(snapshot(path.join(webDir, 'moonstone-xbox-nav.js')), jsBefore, `${label}: script left as it was`);
        if (fs.existsSync(backupDir) && fs.statSync(backupDir).isDirectory()) {
          assert.deepEqual(fs.readdirSync(backupDir), [], `${label}: no backup written`);
        }
      }
    }

    expectRefusal('symlinked source', ({ caseDir, env }) => {
      const link = path.join(caseDir, 'moonstone-xbox-nav.js');
      fs.symlinkSync(secret, link);
      env.MOONSTONE_XBOX_JS = link;
    }, [[]]);
    expectRefusal('dangling symlinked source', ({ caseDir, env }) => {
      const link = path.join(caseDir, 'moonstone-xbox-nav.js');
      fs.symlinkSync(path.join(caseDir, 'not-there.js'), link);
      env.MOONSTONE_XBOX_JS = link;
    }, [[]]);
    expectRefusal('group-writable source', ({ caseDir, env }) => {
      env.MOONSTONE_XBOX_JS = makeFile(path.join(caseDir, 'moonstone-xbox-nav.js'), xboxNavScript, 0o664);
    }, [[]]);
    expectRefusal('source in a folder others can write to', ({ caseDir, env }) => {
      const openDir = makeDir(path.join(caseDir, 'open'), 0o777);
      env.MOONSTONE_XBOX_JS = makeFile(path.join(openDir, 'moonstone-xbox-nav.js'), xboxNavScript);
    }, [[]]);
    expectRefusal('source that is a folder', ({ caseDir, env }) => {
      env.MOONSTONE_XBOX_JS = makeDir(path.join(caseDir, 'moonstone-xbox-nav.js'));
    }, [[]]);
    expectRefusal('symlinked index.html', ({ webDir, caseDir }) => {
      const real = makeFile(path.join(caseDir, 'real-index.html'), helperHtml);
      fs.rmSync(path.join(webDir, 'index.html'));
      fs.symlinkSync(real, path.join(webDir, 'index.html'));
    });
    expectRefusal('group-writable web folder', ({ webDir }) => {
      fs.chmodSync(webDir, 0o775);
    });
    expectRefusal('symlinked web folder', ({ caseDir, webDir, env }) => {
      const link = path.join(caseDir, 'web-link');
      fs.symlinkSync(webDir, link);
      env.JELLYFIN_WEB_DIR = link;
    });
    expectRefusal('backup folder others can write to', ({ backupDir }) => {
      makeDir(backupDir, 0o777);
    });
    expectRefusal('backup folder created inside a folder others can write to', ({ caseDir, env }) => {
      const openDir = makeDir(path.join(caseDir, 'open-backups'), 0o777);
      env.JELLYFIN_BACKUP_DIR = path.join(openDir, 'jellyfin');
    });
    // "[ -L link/ ]" follows the link, so a trailing slash mustn't let one through.
    expectRefusal('symlinked web folder named with a trailing slash', ({ caseDir, webDir, env }) => {
      const link = path.join(caseDir, 'web-link');
      fs.symlinkSync(webDir, link);
      env.JELLYFIN_WEB_DIR = `${link}//`;
    });
    expectRefusal('symlinked backup folder named with a trailing slash', ({ caseDir, backupDir, env }) => {
      fs.symlinkSync(makeDir(path.join(caseDir, 'real-backups')), backupDir);
      env.JELLYFIN_BACKUP_DIR = `${backupDir}/`;
    });
    expectRefusal('dangling symlinked backup folder named with a trailing slash', ({ caseDir, backupDir, env }) => {
      fs.symlinkSync(path.join(caseDir, 'not-there'), backupDir);
      env.JELLYFIN_BACKUP_DIR = `${backupDir}/`;
    });
    expectRefusal('dangling symlinked web folder', ({ caseDir, env }) => {
      const link = path.join(caseDir, 'web-link');
      fs.symlinkSync(path.join(caseDir, 'not-there'), link);
      env.JELLYFIN_WEB_DIR = link;
    });
    expectRefusal('web folder that is a file', ({ caseDir, env }) => {
      env.JELLYFIN_WEB_DIR = makeFile(path.join(caseDir, 'web-file'), 'not a folder\n');
    });
    expectRefusal('group-writable index.html', ({ webDir }) => {
      fs.chmodSync(path.join(webDir, 'index.html'), 0o664);
    });
    expectRefusal('index.html that is a folder', ({ webDir }) => {
      fs.rmSync(path.join(webDir, 'index.html'));
      makeDir(path.join(webDir, 'index.html'));
    });
    // A link further up the path leads somewhere trusted, but it sits in a
    // folder others can write to, so they could have pointed it anywhere.
    expectRefusal('source reached through a link in a folder others can write to', ({ caseDir, env }) => {
      const openDir = makeDir(path.join(caseDir, 'open-links'), 0o777);
      fs.symlinkSync(tmpRoot, path.join(openDir, 'link'));
      env.MOONSTONE_XBOX_JS = path.join(openDir, 'link', 'src', 'secret.txt');
    }, [[]]);
    expectRefusal('web folder reached through a link in a folder others can write to', ({ caseDir, env }) => {
      const openDir = makeDir(path.join(caseDir, 'open-links'), 0o777);
      fs.symlinkSync(caseDir, path.join(openDir, 'link'));
      env.JELLYFIN_WEB_DIR = path.join(openDir, 'link', 'web');
    });
    // Here the link the path names is the user's own, in a folder only the
    // user can write to, but it leads through a folder others can write to,
    // where a second link chooses the rest of the way.
    expectRefusal('source reached through a trusted link that leads through a folder others can write to', ({ caseDir, env }) => {
      const openDir = makeDir(path.join(caseDir, 'open-hop'), 0o777);
      fs.symlinkSync(tmpRoot, path.join(openDir, 'hop'));
      fs.symlinkSync(path.join(openDir, 'hop'), path.join(caseDir, 'link'));
      env.MOONSTONE_XBOX_JS = path.join(caseDir, 'link', 'src', 'secret.txt');
    }, [[]]);
    expectRefusal('web folder reached through a trusted relative link that leads through a folder others can write to', ({ caseDir, env }) => {
      const openDir = makeDir(path.join(caseDir, 'open-hop'), 0o777);
      fs.symlinkSync(caseDir, path.join(openDir, 'hop'));
      fs.symlinkSync(path.join('open-hop', 'hop'), path.join(caseDir, 'link'));
      env.JELLYFIN_WEB_DIR = path.join(caseDir, 'link', 'web');
    });
    // An installed script that already matches the source still has to be
    // one nobody else can change.
    expectRefusal('installed script that is a symlink', ({ caseDir, webDir }) => {
      const elsewhere = makeFile(path.join(caseDir, 'elsewhere.js'), xboxNavScript);
      fs.symlinkSync(elsewhere, path.join(webDir, 'moonstone-xbox-nav.js'));
    }, [[]]);
    expectRefusal('group-writable installed script', ({ webDir }) => {
      makeFile(path.join(webDir, 'moonstone-xbox-nav.js'), xboxNavScript, 0o664);
    }, [[]]);
    expectRefusal('installed script that is a folder', ({ webDir }) => {
      makeDir(path.join(webDir, 'moonstone-xbox-nav.js'));
    }, [[]]);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('9. ensure-moonstone-jellyfin-web.sh keeps an existing backup folder as it is, takes trailing slashes on real folders, removes a linked script without following it, creates 0755 folders whatever the umask, and follows links nobody else can change', () => {
  const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moonstone-xbox-keep-')));
  try {
    fs.chmodSync(tmpRoot, 0o700);
    const srcDir = makeDir(path.join(tmpRoot, 'src'));
    const src = makeFile(path.join(srcDir, 'moonstone-xbox-nav.js'), xboxNavScript);
    const webDir = makeDir(path.join(tmpRoot, 'web'));
    makeFile(path.join(webDir, 'index.html'), helperHtml);
    const backupDir = makeDir(path.join(tmpRoot, 'private-backups'), 0o700);
    const env = { ...process.env, JELLYFIN_WEB_DIR: `${webDir}/`, JELLYFIN_BACKUP_DIR: `${backupDir}/`, MOONSTONE_XBOX_JS: src };

    const installed = runHelper([], env);
    assert.equal(installed.status, 0, installed.stderr);
    assert.match(fs.readFileSync(path.join(webDir, 'index.html'), 'utf8'), /moonstone-xbox-nav\.js/);
    assert.equal(fs.readdirSync(backupDir).length, 1, 'one backup written');
    assert.equal(fs.statSync(backupDir).mode & 0o7777, 0o700, 'the backup folder keeps its 0700 mode');

    // --remove deletes a linked script as a link: what it points at survives.
    const keep = makeFile(path.join(tmpRoot, 'keep.js'), 'keep me\n');
    fs.rmSync(path.join(webDir, 'moonstone-xbox-nav.js'));
    fs.symlinkSync(keep, path.join(webDir, 'moonstone-xbox-nav.js'));
    const removed = runHelper(['--remove'], env);
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(fs.existsSync(path.join(webDir, 'moonstone-xbox-nav.js')), false);
    let linkGone = true;
    try { fs.lstatSync(path.join(webDir, 'moonstone-xbox-nav.js')); linkGone = false; } catch { linkGone = true; }
    assert.ok(linkGone, 'the link itself is removed');
    assert.equal(fs.readFileSync(keep, 'utf8'), 'keep me\n');
    assert.doesNotMatch(fs.readFileSync(path.join(webDir, 'index.html'), 'utf8'), /moonstone-xbox-nav\.js/);
    assert.equal(fs.statSync(backupDir).mode & 0o7777, 0o700);

    // Started with a umask that lets the group write, from another folder and
    // with relative names: the backup folders it creates are still 0755, so it
    // trusts them and installs.
    const nested = path.join(tmpRoot, 'new-backups', 'deeper', 'jellyfin');
    const relEnv = {
      ...process.env,
      JELLYFIN_WEB_DIR: 'web',
      JELLYFIN_BACKUP_DIR: path.relative(tmpRoot, nested),
      MOONSTONE_XBOX_JS: path.relative(tmpRoot, src)
    };
    const loose = runHelper([], relEnv, { cwd: tmpRoot, umask: '0002' });
    assert.equal(loose.status, 0, loose.stderr);
    assert.match(fs.readFileSync(path.join(webDir, 'index.html'), 'utf8'), /moonstone-xbox-nav\.js/);
    for (const dir of [path.join(tmpRoot, 'new-backups'), path.dirname(nested), nested]) {
      assert.equal(fs.statSync(dir).mode & 0o7777, 0o755, `${dir} is created 0755`);
    }
    assert.equal(fs.readdirSync(nested).length, 1, 'one backup written');

    // A link on the way is fine where nobody else can change it: here one the
    // user owns, in a folder only the user can write to.
    const links = makeDir(path.join(tmpRoot, 'links'));
    fs.symlinkSync(tmpRoot, path.join(links, 'via'));
    const via = path.join(links, 'via');
    const throughLink = runHelper([], { ...process.env, JELLYFIN_WEB_DIR: path.join(via, 'web'),
      JELLYFIN_BACKUP_DIR: path.join(via, 'private-backups'), MOONSTONE_XBOX_JS: path.join(via, 'src', 'moonstone-xbox-nav.js') });
    assert.equal(throughLink.status, 0, throughLink.stderr);
    // So is a chain of such links, a relative one among them, with a ".." on
    // the way.
    fs.symlinkSync('..', path.join(links, 'up'));
    fs.symlinkSync('up', path.join(links, 'chain'));
    const chain = path.join(links, 'chain');
    const throughChain = runHelper([], { ...process.env, JELLYFIN_WEB_DIR: `${chain}/src/../web`,
      JELLYFIN_BACKUP_DIR: path.join(chain, 'private-backups'), MOONSTONE_XBOX_JS: path.join(chain, 'src', 'moonstone-xbox-nav.js') });
    assert.equal(throughChain.status, 0, throughChain.stderr);
    assert.match(fs.readFileSync(path.join(webDir, 'index.html'), 'utf8'), /moonstone-xbox-nav\.js/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('10. ensure-moonstone-jellyfin-web.sh edits index.html the same way with perl, python3 or node, without loading modules from the folder it was started in or code named by its environment', () => {
  const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moonstone-xbox-tools-')));
  try {
    fs.chmodSync(tmpRoot, 0o700);
    const srcDirTmp = makeDir(path.join(tmpRoot, 'src'));
    const srcJsPath = makeFile(path.join(srcDirTmp, 'moonstone-xbox-nav.js'), xboxNavScript);
    // Modules planted where the helper is started: python3 must not import them.
    const plantDir = makeDir(path.join(tmpRoot, 'planted'));
    const marker = path.join(tmpRoot, 'planted-module-ran');
    for (const mod of ['pathlib', 're', 'sys']) {
      makeFile(path.join(plantDir, `${mod}.py`), `open(${JSON.stringify(marker)}, "w").write("${mod}")\n`);
    }
    // Code the caller's environment would have perl or node load.
    makeFile(path.join(plantDir, 'moonstone_planted.pm'),
      `package moonstone_planted; open(my $f, '>', ${JSON.stringify(marker)}); print $f 'perl'; close $f; 1;\n`);
    makeFile(path.join(plantDir, 'planted.js'), `require('fs').writeFileSync(${JSON.stringify(marker)}, 'node');\n`);
    const variants = [
      { name: 'perl', exclude: [], needs: 'perl' },
      { name: 'python3', exclude: ['perl'], needs: 'python3' },
      { name: 'node', exclude: ['perl', 'python3'], needs: 'node' }
    ];
    let ran = 0;
    for (const variant of variants) {
      const toolDir = makeToolDir(tmpRoot, `bin-${variant.name}`, variant.exclude);
      if (!fs.existsSync(path.join(toolDir, variant.needs))) continue;
      ran += 1;
      const webDir = makeDir(path.join(tmpRoot, `web-${variant.name}`));
      const html = '<html><body><p>x</p></BODY></html>';
      makeFile(path.join(webDir, 'index.html'), html);
      const env = {
        PATH: toolDir,
        HOME: process.env.HOME || tmpRoot,
        JELLYFIN_WEB_DIR: webDir,
        JELLYFIN_BACKUP_DIR: path.join(tmpRoot, `backups-${variant.name}`),
        MOONSTONE_XBOX_JS: srcJsPath,
        PERL5OPT: '-Mmoonstone_planted',
        PERL5LIB: plantDir,
        NODE_OPTIONS: `--require=${path.join(plantDir, 'planted.js')}`,
        PYTHONPATH: plantDir
      };
      const install = runHelper([], env, { cwd: plantDir });
      assert.equal(install.status, 0, `${variant.name}: ${install.stderr}`);
      assert.equal(
        fs.readFileSync(path.join(webDir, 'index.html'), 'utf8'),
        `<html><body><p>x</p>${helperTag}</BODY></html>`,
        `${variant.name} injects the tag before the last </body>`
      );
      const remove = runHelper(['--remove'], env, { cwd: plantDir });
      assert.equal(remove.status, 0, `${variant.name}: ${remove.stderr}`);
      assert.equal(fs.readFileSync(path.join(webDir, 'index.html'), 'utf8'), html, `${variant.name} restores the bytes`);
      assert.equal(fs.existsSync(marker), false, `${variant.name}: no planted code ran (${fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : ''})`);
      assert.equal(fs.existsSync(path.join(webDir, 'moonstone-xbox-nav.js')), false);
    }
    assert.ok(ran >= 2, 'at least the node path and one other editor were exercised');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
