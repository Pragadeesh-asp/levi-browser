'use strict'

const { app, dialog } = require('electron')

import('./main.mjs').catch(error => {
  console.error('LEVI Browser failed to load its main module:', error?.stack ?? String(error))
  dialog.showErrorBox('LEVI Browser could not start', 'The browser runtime failed during startup.')
  app.quit()
})
