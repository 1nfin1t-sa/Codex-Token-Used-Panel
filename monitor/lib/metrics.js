'use strict';

// Local response duration includes time to first output and excludes later tool waits.
function outputTps(outputTokens, durationMs) {
  if (!Number.isFinite(outputTokens) || outputTokens < 0 || !Number.isFinite(durationMs) || durationMs <= 0) return null;
  return outputTokens / (durationMs / 1000);
}

module.exports = {outputTps};
