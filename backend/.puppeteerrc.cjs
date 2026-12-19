// Release-pass PDFs only need the lightweight headless shell, not full Chrome.
// Download it once per machine with: npm run setup:pdf
module.exports = {
  chrome: { skipDownload: true },
  'chrome-headless-shell': { skipDownload: false },
};
