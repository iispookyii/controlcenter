/* Reconstruct a batch from durable per-request records. Never infer success
   from a missing chunk, and never add repeated skip counts across chunks. */
function summarizeBloggerRuns(history) {
  const groups = new Map();
  for (const r of history || []) {
    if (r.kind !== "Blogger update chunk" || !r.batchRunId || !Number.isInteger(r.chunkIndex) || r.chunkIndex < 0) continue;
    const key = JSON.stringify([r.batchRunId, r.program, r.batch, r.actor]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].map(chunks => {
    chunks.sort((a, b) => a.chunkIndex - b.chunkIndex || String(a.startedAt).localeCompare(String(b.startedAt)));
    const first = chunks[0], last = chunks[chunks.length - 1];
    const contiguous = chunks.every((chunk, index) => chunk.chunkIndex === index);
    const pending = chunks.some(chunk => !chunk.outcome || chunk.state !== "finished");
    const complete = contiguous && !pending && last.outcome && last.outcome.remaining === 0;
    const counts = { updated: 0, created: 0, unchanged: 0, published: 0, qr: 0, qrErrors: 0, errors: 0, processed: 0 };
    const results = [];
    const uncertain = [];
    for (const chunk of chunks) {
      if (!chunk.outcome || chunk.state !== "finished") {
        for (const page of (chunk.before && chunk.before.selectedPages) || []) uncertain.push({ ...page, reason: "request outcome not recorded; check Blogger and workbook" });
      }
      const out = chunk.outcome || {};
      for (const key of Object.keys(counts)) counts[key] += Number(out[key]) || 0;
      for (const result of out.results || []) results.push(result);
    }
    return {
      batchRunId: first.batchRunId, program: first.program, batch: first.batch, actor: first.actor,
      startedAt: first.startedAt, lastActivityAt: last.finishedAt || last.startedAt,
      state: complete ? (counts.errors ? "finished with errors — review" : counts.qrErrors ? "finished with QR review — inspect" : "finished") : "incomplete or uncertain — review before retrying",
      chunks: chunks.length, missingChunks: !contiguous, remaining: last.outcome ? last.outcome.remaining : null,
      counts, results, uncertain, initialSkipped: (first.before && first.before.skipped) || [],
      initialSkippedComplete: first.chunkIndex === 0
    };
  }).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}
module.exports = { summarizeBloggerRuns };
